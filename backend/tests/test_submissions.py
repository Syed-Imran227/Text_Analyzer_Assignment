from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from sqlalchemy import func, inspect, select
from sqlalchemy.orm import Session

from config import DEFAULT_DEV_DATABASE_URL, Settings, normalize_database_url
from database import create_app_engine
from models import Analysis, RateLimitEvent, Submission, SubmissionItem, User
from services.ai_service import (
    AITimeoutError,
    AIUpstreamError,
    AnalysisResult,
    analyze_passages,
)
from services.word_count import count_words
from tests.conftest import make_valid_passages, make_words


def _signup_user(client: TestClient, email: str) -> tuple[str, str]:
    resp = client.post(
        "/auth/signup",
        json={"email": email, "password": "Password123!"},
    )
    assert resp.status_code == 201
    data = resp.json()
    return data["user"]["id"], data["access_token"]


def test_submissions_require_authentication(client: TestClient) -> None:
    assert client.post("/submissions", json={"texts": make_valid_passages()}).status_code == 401
    assert client.get("/submissions").status_code == 401
    assert client.get(f"/submissions/{uuid.uuid4()}").status_code == 401


def test_submission_validation_rejects_wrong_count_and_invalid_items(
    client: TestClient,
) -> None:
    _, token = _signup_user(client, "validator@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    resp_short_list = client.post(
        "/submissions",
        json={"texts": make_valid_passages()[:9]},
        headers=headers,
    )
    assert resp_short_list.status_code == 422

    resp_long_list = client.post(
        "/submissions",
        json={"texts": make_valid_passages() + [make_words(160)]},
        headers=headers,
    )
    assert resp_long_list.status_code == 422

    bad_texts = make_valid_passages(160)
    bad_texts[1] = make_words(149)
    bad_texts[4] = make_words(251)
    bad_texts[7] = "x" * 5001

    resp_items = client.post(
        "/submissions",
        json={"texts": bad_texts},
        headers=headers,
    )
    assert resp_items.status_code == 422
    detail = resp_items.json()["detail"]
    error_locs = [err["loc"] for err in detail]
    assert ["body", "texts", 1] in error_locs
    assert ["body", "texts", 4] in error_locs
    assert ["body", "texts", 7] in error_locs


def test_create_submission_success_and_enforces_boundary_word_counts(
    client: TestClient, db_session: Session
) -> None:
    _, token = _signup_user(client, "creator@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    passages = make_valid_passages(180)
    passages[0] = make_words(150, prefix="min_")
    passages[9] = make_words(250, prefix="max_")

    mock_result = AnalysisResult(
        analysis_text=" ".join(f"summary{i}" for i in range(1, 86)) + ".",
        word_count=85,
        model_used="gemini-3.5-flash-lite",
    )

    with patch("routers.submissions.analyze_passages", return_value=mock_result):
        resp = client.post(
            "/submissions",
            json={"texts": passages},
            headers=headers,
        )

    assert resp.status_code == 201
    body = resp.json()
    assert len(body["items"]) == 10
    assert body["items"][0]["position"] == 1
    assert body["items"][0]["word_count"] == 150
    assert body["items"][9]["position"] == 10
    assert body["items"][9]["word_count"] == 250
    assert body["analysis"]["word_count"] == 85
    assert body["analysis"]["model_used"] == "gemini-3.5-flash-lite"

    assert db_session.scalar(select(func.count(Submission.id))) == 1
    assert db_session.scalar(select(func.count(SubmissionItem.id))) == 10
    assert db_session.scalar(select(func.count(Analysis.id))) == 1


def test_create_submission_rolls_back_on_ai_timeout_and_upstream_error(
    client: TestClient, db_session: Session
) -> None:
    _, token = _signup_user(client, "rollback@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    with patch(
        "routers.submissions.analyze_passages",
        side_effect=AITimeoutError("Timed out"),
    ):
        resp_timeout = client.post(
            "/submissions",
            json={"texts": make_valid_passages()},
            headers=headers,
        )
    assert resp_timeout.status_code == 504
    assert db_session.scalar(select(func.count(Submission.id))) == 0
    assert db_session.scalar(select(func.count(SubmissionItem.id))) == 0
    assert db_session.scalar(select(func.count(Analysis.id))) == 0

    with patch(
        "routers.submissions.analyze_passages",
        side_effect=AIUpstreamError("Upstream error"),
    ):
        resp_upstream = client.post(
            "/submissions",
            json={"texts": make_valid_passages()},
            headers=headers,
        )
    assert resp_upstream.status_code == 502
    assert db_session.scalar(select(func.count(Submission.id))) == 0
    assert db_session.scalar(select(func.count(SubmissionItem.id))) == 0
    assert db_session.scalar(select(func.count(Analysis.id))) == 0


def test_create_submission_rolls_back_when_db_commit_fails(
    client: TestClient, db_session: Session
) -> None:
    _, token = _signup_user(client, "dberr@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Trigger ck_analyses_word_count_range after submission flush to verify rollback
    bad_ai_result = AnalysisResult(
        analysis_text="too long",
        word_count=150,
        model_used="gemini-3.5-flash-lite",
    )
    with patch("routers.submissions.analyze_passages", return_value=bad_ai_result):
        with pytest.raises(Exception):
            client.post(
                "/submissions",
                json={"texts": make_valid_passages()},
                headers=headers,
            )

    assert db_session.scalar(select(func.count(Submission.id))) == 0
    assert db_session.scalar(select(func.count(SubmissionItem.id))) == 0
    assert db_session.scalar(select(func.count(Analysis.id))) == 0


def test_history_pagination_and_strict_user_isolation(client: TestClient) -> None:
    _, token_a = _signup_user(client, "usera@example.com")
    _, token_b = _signup_user(client, "userb@example.com")

    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    mock_a1 = AnalysisResult(analysis_text="First analysis for A.", word_count=4, model_used="gemini-3.5-flash-lite")
    mock_a2 = AnalysisResult(analysis_text="Second analysis for A.", word_count=4, model_used="gemini-3.5-flash-lite")
    mock_b1 = AnalysisResult(analysis_text="Analysis for B.", word_count=3, model_used="gemini-3.5-flash-lite")

    with patch("routers.submissions.analyze_passages", side_effect=[mock_a1, mock_a2, mock_b1]):
        r1 = client.post("/submissions", json={"texts": make_valid_passages(155)}, headers=headers_a)
        r2 = client.post("/submissions", json={"texts": make_valid_passages(165)}, headers=headers_a)
        r3 = client.post("/submissions", json={"texts": make_valid_passages(175)}, headers=headers_b)

    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r3.status_code == 201

    sub_a1_id = r1.json()["id"]
    sub_a2_id = r2.json()["id"]
    sub_b1_id = r3.json()["id"]

    list_a = client.get("/submissions", headers=headers_a)
    assert list_a.status_code == 200
    body_a = list_a.json()
    assert body_a["total"] == 2
    assert [item["id"] for item in body_a["items"]] == [sub_a2_id, sub_a1_id]
    assert body_a["items"][0]["item_count"] == 10
    assert body_a["items"][0]["total_input_words"] == 1650
    assert body_a["items"][0]["first_excerpt"]

    paged = client.get("/submissions?limit=1&offset=1", headers=headers_a).json()
    assert paged["total"] == 2
    assert len(paged["items"]) == 1
    assert paged["items"][0]["id"] == sub_a1_id

    assert client.get(f"/submissions/{sub_a1_id}", headers=headers_b).status_code == 404
    detail_b = client.get(f"/submissions/{sub_b1_id}", headers=headers_b)
    assert detail_b.status_code == 200
    assert len(detail_b.json()["items"]) == 10


def test_submission_rate_limit_minute_and_hour(
    client: TestClient, db_session: Session
) -> None:
    user_id, token = _signup_user(client, "ratelimit@example.com")
    headers = {"Authorization": f"Bearer {token}"}
    mock_res = AnalysisResult(analysis_text="Ok summary.", word_count=2, model_used="gemini-3.5-flash-lite")

    with patch("routers.submissions.analyze_passages", return_value=mock_res):
        for _ in range(5):
            resp = client.post("/submissions", json={"texts": make_valid_passages()}, headers=headers)
            assert resp.status_code == 201

        sixth = client.post("/submissions", json={"texts": make_valid_passages()}, headers=headers)
        assert sixth.status_code == 429
        assert "Retry-After" in sixth.headers

    # Seed 30 events older than 60s to exercise the 30/hr sliding window
    user_uuid = uuid.UUID(user_id)
    assert db_session.get(User, user_uuid) is not None
    bucket = f"submit:{user_id}"
    db_session.query(RateLimitEvent).filter(RateLimitEvent.bucket_key == bucket).delete()
    older_time = datetime.now(timezone.utc) - timedelta(minutes=10)
    db_session.add_all(
        [RateLimitEvent(bucket_key=bucket, created_at=older_time) for _ in range(30)]
    )
    db_session.commit()

    with patch("routers.submissions.analyze_passages", return_value=mock_res):
        hourly_limited = client.post(
            "/submissions",
            json={"texts": make_valid_passages()},
            headers=headers,
        )
    assert hourly_limited.status_code == 429
    assert int(hourly_limited.headers["Retry-After"]) >= 1


def test_ai_service_retries_and_enforces_100_word_limit() -> None:
    long_output = " ".join(f"insight{i}" for i in range(1, 130))
    passages = make_valid_passages()

    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch(
            "services.ai_service._invoke_gemini_once",
            side_effect=[TimeoutError("slow"), long_output],
        ),
    ):
        res = analyze_passages(
            passages,
            api_key="test-key",
            model="gemini-3.5-flash-lite",
            timeout_seconds=5.0,
            max_retries=2,
        )

    assert mock_sleep.call_count == 1
    assert res.word_count <= 100
    assert count_words(res.analysis_text) == res.word_count

    with (
        patch("services.ai_service.time.sleep"),
        patch(
            "services.ai_service._invoke_gemini_once",
            side_effect=TimeoutError("still slow"),
        ),
    ):
        with pytest.raises(AITimeoutError) as timeout_exc:
            analyze_passages(
                passages,
                api_key="test-key",
                timeout_seconds=5.0,
                max_retries=1,
            )
        assert timeout_exc.value.status_code == 504

    transient_err = genai_errors.APIError(429, {"error": {"message": "rate limited"}}, None)
    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch(
            "services.ai_service._invoke_gemini_once",
            side_effect=[transient_err, "Synthesized concise summary."],
        ),
    ):
        res_retry = analyze_passages(
            passages,
            api_key="test-key",
            timeout_seconds=5.0,
            max_retries=2,
        )
    assert mock_sleep.call_count == 1
    assert res_retry.analysis_text == "Synthesized concise summary."
    assert res_retry.word_count == 3

    api_err = genai_errors.APIError(400, {"error": {"message": "bad request"}}, None)
    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch("services.ai_service._invoke_gemini_once", side_effect=api_err) as mock_invoke,
    ):
        with pytest.raises(AIUpstreamError) as exc_info:
            analyze_passages(
                passages,
                api_key="test-key",
                timeout_seconds=5.0,
                max_retries=2,
            )
        assert exc_info.value.status_code == 502
        assert "status 400" in str(exc_info.value)
        assert mock_sleep.call_count == 0
        assert mock_invoke.call_count == 1


def test_config_database_url_normalization() -> None:
    assert normalize_database_url("") == DEFAULT_DEV_DATABASE_URL
    assert normalize_database_url(None) == DEFAULT_DEV_DATABASE_URL
    assert (
        normalize_database_url("postgres://user:pw@host:5432/db?sslmode=require")
        == "postgresql+psycopg://user:pw@host:5432/db?sslmode=require"
    )
    assert (
        normalize_database_url("postgresql://user:pw@host:5432/db")
        == "postgresql+psycopg://user:pw@host:5432/db"
    )
    assert (
        normalize_database_url("postgresql+psycopg://user:pw@host:5432/db")
        == "postgresql+psycopg://user:pw@host:5432/db"
    )


def test_alembic_initial_migration_upgrade_and_downgrade(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parent.parent
    db_path = tmp_path / "alembic_test.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    alembic_cfg = AlembicConfig(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    with patch("config.settings.database_url", db_url):
        alembic_command.upgrade(alembic_cfg, "head")
        check_engine = create_app_engine(db_url)
        table_names = set(inspect(check_engine).get_table_names())
        assert {
            "users",
            "submissions",
            "submission_items",
            "analyses",
            "rate_limit_events",
            "alembic_version",
        }.issubset(table_names)
        check_engine.dispose()

        alembic_command.downgrade(alembic_cfg, "base")
        check_engine_after = create_app_engine(db_url)
        remaining_tables = set(inspect(check_engine_after).get_table_names())
        assert "users" not in remaining_tables
        assert "submissions" not in remaining_tables
        check_engine_after.dispose()


def test_invoke_gemini_once_reserves_thinking_token_headroom() -> None:
    fake_response = MagicMock()
    fake_response.text = "Concise synthesized summary across ten passages."
    fake_client = MagicMock()
    fake_client.models.generate_content.return_value = fake_response

    with patch("services.ai_service.genai.Client", return_value=fake_client):
        result = analyze_passages(
            make_valid_passages(),
            api_key="test-key",
            model="gemini-3.5-flash-lite",
            timeout_seconds=10.0,
            max_retries=0,
        )

    assert result.word_count == 6
    call_kwargs = fake_client.models.generate_content.call_args.kwargs
    assert call_kwargs["config"].max_output_tokens == 2048


def test_config_gemini_defaults_and_quote_stripping() -> None:
    defaults = Settings(gemini_model="", gemini_api_key="")
    assert defaults.gemini_model == "gemini-3.5-flash-lite"
    assert defaults.gemini_api_key == ""

    stripped = Settings(
        gemini_model=' "gemini-3.6-flash" ',
        gemini_api_key=" 'AIzaTestKey' ",
    )
    assert stripped.gemini_model == "gemini-3.6-flash"
    assert stripped.gemini_api_key == "AIzaTestKey"


def test_ai_service_model_fallback_on_unavailability() -> None:
    passages = make_valid_passages()
    not_found_err = genai_errors.APIError(
        404, {"error": {"message": "models/gemini-2.5-flash is not found"}}, None
    )

    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch(
            "services.ai_service._invoke_gemini_once",
            side_effect=[not_found_err, "Fallback synthesis succeeded."],
        ) as mock_invoke,
    ):
        result = analyze_passages(
            passages,
            api_key="test-key",
            model="gemini-2.5-flash",
            timeout_seconds=5.0,
            max_retries=1,
        )

    assert mock_sleep.call_count == 0
    assert result.model_used == "gemini-3.5-flash-lite"
    assert result.analysis_text == "Fallback synthesis succeeded."
    called_models = [c.kwargs["model"] for c in mock_invoke.call_args_list]
    assert called_models == ["gemini-2.5-flash", "gemini-3.5-flash-lite"]

    deprecated_err = genai_errors.APIError(
        400, {"error": {"message": "This model is deprecated and no longer available"}}, None
    )
    with patch(
        "services.ai_service._invoke_gemini_once",
        side_effect=[deprecated_err, "Next fallback model output."],
    ) as mock_invoke_dep:
        dep_result = analyze_passages(
            passages,
            api_key="test-key",
            model="gemini-3.5-flash-lite",
            timeout_seconds=5.0,
            max_retries=0,
        )
    assert dep_result.model_used == "gemini-3.6-flash"
    assert [c.kwargs["model"] for c in mock_invoke_dep.call_args_list] == [
        "gemini-3.5-flash-lite",
        "gemini-3.6-flash",
    ]

    with patch("services.ai_service._invoke_gemini_once", side_effect=not_found_err):
        with pytest.raises(AIUpstreamError) as exc_info:
            analyze_passages(
                passages,
                api_key="test-key",
                model="gemini-3.5-flash-lite",
                timeout_seconds=5.0,
                max_retries=0,
            )
        assert str(exc_info.value) == "Configured Gemini model was not found."


def test_ai_service_safe_error_diagnostics() -> None:
    passages = make_valid_passages()

    auth_err = genai_errors.APIError(
        401, {"error": {"message": "API key not valid"}}, None
    )
    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch("services.ai_service._invoke_gemini_once", side_effect=auth_err) as mock_invoke,
    ):
        with pytest.raises(AIUpstreamError) as exc_info:
            analyze_passages(
                passages,
                api_key="secret-should-not-leak",
                model="gemini-3.5-flash-lite",
                timeout_seconds=5.0,
                max_retries=2,
            )
        assert (
            str(exc_info.value)
            == "Gemini API key rejected (check GEMINI_API_KEY configuration)."
        )
        assert "secret-should-not-leak" not in str(exc_info.value)
        assert mock_sleep.call_count == 0
        assert mock_invoke.call_count == 1

    quota_err = genai_errors.APIError(
        429, {"error": {"message": "Quota exceeded"}}, None
    )
    with (
        patch("services.ai_service.time.sleep") as mock_sleep,
        patch("services.ai_service._invoke_gemini_once", side_effect=quota_err) as mock_invoke,
    ):
        with pytest.raises(AIUpstreamError) as quota_exc:
            analyze_passages(
                passages,
                api_key="test-key",
                model="gemini-3.5-flash-lite",
                timeout_seconds=5.0,
                max_retries=1,
            )
        assert (
            str(quota_exc.value)
            == "Gemini free-tier quota or rate limit reached. Please try again shortly."
        )
        assert mock_sleep.call_count == 1
        assert mock_invoke.call_count == 2
