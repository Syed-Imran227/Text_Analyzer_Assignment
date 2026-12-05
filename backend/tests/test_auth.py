from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from models import User


def test_health_and_openapi_security_scheme(client: TestClient) -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "database": "connected"}

    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    spec = openapi.json()
    schemes = spec["components"]["securitySchemes"]
    assert "HTTPBearer" in schemes


def test_signup_login_me_and_logout_flow(
    client: TestClient, db_session: Session
) -> None:
    signup_resp = client.post(
        "/auth/signup",
        json={"email": "  Alice@Example.com ", "password": "StrongPassword123!"},
    )
    assert signup_resp.status_code == 201
    data = signup_resp.json()
    assert data["user"]["email"] == "alice@example.com"
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    assert "access_token" in signup_resp.cookies

    stored_user = db_session.scalar(
        select(User).where(User.email == "alice@example.com")
    )
    assert stored_user is not None
    assert stored_user.password_hash.startswith("$argon2")

    me_cookie = client.get("/auth/me")
    assert me_cookie.status_code == 200
    assert me_cookie.json()["email"] == "alice@example.com"

    logout_resp = client.post("/auth/logout")
    assert logout_resp.status_code == 200
    assert client.get("/auth/me").status_code == 401

    login_resp = client.post(
        "/auth/login",
        json={"email": "alice@example.com", "password": "StrongPassword123!"},
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["access_token"]
    assert "access_token" in login_resp.cookies

    client.cookies.clear()
    me_bearer = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_bearer.status_code == 200
    assert me_bearer.json()["email"] == "alice@example.com"


def test_signup_duplicate_email_returns_409(client: TestClient) -> None:
    payload = {"email": "dup@example.com", "password": "Password123!"}
    assert client.post("/auth/signup", json=payload).status_code == 201
    dup = client.post("/auth/signup", json=payload)
    assert dup.status_code == 409


def test_login_invalid_credentials_returns_401(client: TestClient) -> None:
    client.post(
        "/auth/signup",
        json={"email": "bob@example.com", "password": "CorrectPassword1!"},
    )
    client.cookies.clear()

    bad_pw = client.post(
        "/auth/login",
        json={"email": "bob@example.com", "password": "WrongPassword1!"},
    )
    assert bad_pw.status_code == 401

    unknown = client.post(
        "/auth/login",
        json={"email": "nobody@example.com", "password": "CorrectPassword1!"},
    )
    assert unknown.status_code == 401


def test_me_rejects_invalid_or_missing_token(client: TestClient) -> None:
    assert client.get("/auth/me").status_code == 401
    bad = client.get("/auth/me", headers={"Authorization": "Bearer not-a-jwt"})
    assert bad.status_code == 401


def test_auth_rate_limit_enforces_10_per_5_min(client: TestClient) -> None:
    for idx in range(10):
        resp = client.post(
            "/auth/login",
            json={"email": f"user{idx}@example.com", "password": "Password123!"},
        )
        assert resp.status_code == 401

    limited = client.post(
        "/auth/login",
        json={"email": "user10@example.com", "password": "Password123!"},
    )
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers
    assert int(limited.headers["Retry-After"]) >= 1
