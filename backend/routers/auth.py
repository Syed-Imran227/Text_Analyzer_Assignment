from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import get_db
from models import User
from schemas import AuthResponse, MessageResponse, UserCreateRequest, UserLoginRequest, UserOut
from services.rate_limit import AUTH_RATE_LIMIT_RULES, enforce_rate_limit, get_client_ip
from services.security import (
    clear_auth_cookie,
    create_access_token,
    get_current_user,
    hash_password,
    set_auth_cookie,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/signup",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user",
    responses={
        409: {"description": "Email is already registered."},
        422: {"description": "Validation error in email or password."},
        429: {"description": "Rate limit exceeded."},
    },
)
def signup(
    payload: UserCreateRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    client_ip = get_client_ip(request)
    enforce_rate_limit(db, f"auth:{client_ip}", AUTH_RATE_LIMIT_RULES)

    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from exc

    db.refresh(user)
    token = create_access_token(user.id, user.email)
    set_auth_cookie(response, token)

    return AuthResponse(
        user=UserOut.model_validate(user),
        access_token=token,
        token_type="bearer",
    )


@router.post(
    "/login",
    response_model=AuthResponse,
    status_code=status.HTTP_200_OK,
    summary="Sign in",
    responses={
        401: {"description": "Invalid email or password."},
        429: {"description": "Rate limit exceeded."},
    },
)
def login(
    payload: UserLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    client_ip = get_client_ip(request)
    enforce_rate_limit(db, f"auth:{client_ip}", AUTH_RATE_LIMIT_RULES)

    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    token = create_access_token(user.id, user.email)
    set_auth_cookie(response, token)

    return AuthResponse(
        user=UserOut.model_validate(user),
        access_token=token,
        token_type="bearer",
    )


@router.post(
    "/logout",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
    summary="Sign out",
)
def logout(response: Response) -> MessageResponse:
    clear_auth_cookie(response)
    return MessageResponse(message="Logged out successfully.")


@router.get(
    "/me",
    response_model=UserOut,
    status_code=status.HTTP_200_OK,
    summary="Current user profile",
    responses={
        401: {"description": "Authentication required."},
    },
)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)
