from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class UserCreateRequest(BaseModel):
    email: EmailStr = Field(
        ...,
        max_length=320,
        description="User email address.",
        json_schema_extra={"example": "analyst@example.com"},
    )
    password: str = Field(
        ...,
        min_length=8,
        max_length=128,
        description="Password (8-128 characters).",
        json_schema_extra={"example": "StrongPass123!"},
    )

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> str:
        return str(value).strip().lower()


class UserLoginRequest(BaseModel):
    email: EmailStr = Field(
        ...,
        max_length=320,
        description="Registered email address.",
        json_schema_extra={"example": "analyst@example.com"},
    )
    password: str = Field(
        ...,
        min_length=1,
        max_length=128,
        description="Account password.",
        json_schema_extra={"example": "StrongPass123!"},
    )

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> str:
        return str(value).strip().lower()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    created_at: datetime


class AuthResponse(BaseModel):
    user: UserOut
    access_token: str = Field(
        ...,
        description="HS256 JWT token (also set as an HttpOnly cookie).",
    )
    token_type: str = Field(
        default="bearer",
        json_schema_extra={"example": "bearer"},
    )


class MessageResponse(BaseModel):
    message: str = Field(..., json_schema_extra={"example": "Logged out successfully."})


class SubmitTextsRequest(BaseModel):
    texts: list[str] = Field(
        ...,
        description="10 passages, each 150-250 words and <= 5,000 characters.",
        json_schema_extra={
            "example": [" ".join(["analysis"] * 180) for _ in range(10)]
        },
    )


class SubmissionItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    position: int = Field(..., ge=1, le=10)
    content: str
    word_count: int = Field(..., ge=150, le=250)


class AnalysisOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    analysis_text: str
    word_count: int = Field(..., ge=1, le=100)
    model_used: str
    created_at: datetime


class SubmissionDetailOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    created_at: datetime
    items: list[SubmissionItemOut]
    analysis: AnalysisOut


class SubmissionSummaryOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    item_count: int
    total_input_words: int
    first_excerpt: str
    analysis: AnalysisOut


class SubmissionListOut(BaseModel):
    items: list[SubmissionSummaryOut]
    total: int = Field(..., ge=0)
    limit: int = Field(..., ge=1, le=100)
    offset: int = Field(..., ge=0)


class HealthResponse(BaseModel):
    status: str = Field(..., json_schema_extra={"example": "ok"})
    database: str = Field(..., json_schema_extra={"example": "connected"})
