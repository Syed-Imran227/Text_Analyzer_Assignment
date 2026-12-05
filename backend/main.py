from __future__ import annotations

from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env", override=False)

from config import Settings, settings  # noqa: E402
from database import get_db  # noqa: E402
from routers import auth, submissions  # noqa: E402
from schemas import HealthResponse  # noqa: E402

OPENAPI_TAGS = [
    {
        "name": "Authentication",
        "description": "Signup, login, logout, and current-user endpoints.",
    },
    {
        "name": "Submissions",
        "description": "Analyze 10 passages with Gemini and read user submission history.",
    },
    {
        "name": "System",
        "description": "Service and database health check.",
    },
]

def create_app(app_settings: Settings = settings) -> FastAPI:
    application = FastAPI(
        title="Text Analyzer API",
        description=(
            "FastAPI backend for submitting 10 text passages (150-250 words each) "
            "and generating a <=100-word Gemini analysis.\n\n"
            "For Swagger testing, call `POST /auth/signup` or `POST /auth/login` "
            "and pass `access_token` via **Authorize**."
        ),
        version="1.0.0",
        openapi_tags=OPENAPI_TAGS,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins_list,
        allow_origin_regex=app_settings.cors_origin_regex or None,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    application.include_router(auth.router)
    application.include_router(submissions.router)

    @application.get(
        "/health",
        response_model=HealthResponse,
        tags=["System"],
        summary="Health check",
        responses={
            200: {"description": "API and database are reachable."},
            503: {"description": "Database check failed."},
        },
    )
    def health_check(db: Session = Depends(get_db)) -> HealthResponse | JSONResponse:
        try:
            db.execute(text("SELECT 1"))
            return HealthResponse(status="ok", database="connected")
        except Exception:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"status": "error", "database": "unavailable"},
            )

    return application


app = create_app()
