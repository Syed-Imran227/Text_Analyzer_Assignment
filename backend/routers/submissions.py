from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from database import get_db
from models import Analysis, Submission, SubmissionItem, User
from schemas import (
    AnalysisOut,
    SubmissionDetailOut,
    SubmissionItemOut,
    SubmissionListOut,
    SubmissionSummaryOut,
    SubmitTextsRequest,
)
from services.ai_service import AIServiceError, analyze_passages
from services.rate_limit import SUBMIT_RATE_LIMIT_RULES, enforce_rate_limit
from services.security import get_current_user
from services.word_count import count_words

router = APIRouter(prefix="/submissions", tags=["Submissions"])

REQUIRED_PASSAGES = 10
MIN_WORDS_PER_PASSAGE = 150
MAX_WORDS_PER_PASSAGE = 250
MAX_CHARS_PER_PASSAGE = 5000


def _validate_submission_texts(texts: list[str]) -> list[tuple[str, int]]:
    if len(texts) != REQUIRED_PASSAGES:
        raise HTTPException(
            status_code=422,
            detail=[
                {
                    "loc": ["body", "texts"],
                    "msg": (
                        f"Exactly {REQUIRED_PASSAGES} text passages are required "
                        f"(received {len(texts)})."
                    ),
                    "type": "value_error",
                }
            ],
        )

    errors: list[dict[str, Any]] = []
    validated: list[tuple[str, int]] = []

    for idx, raw_text in enumerate(texts):
        passage_num = idx + 1
        if len(raw_text) > MAX_CHARS_PER_PASSAGE:
            errors.append(
                {
                    "loc": ["body", "texts", idx],
                    "msg": (
                        f"Passage {passage_num} exceeds maximum length of "
                        f"{MAX_CHARS_PER_PASSAGE} characters ({len(raw_text)} characters)."
                    ),
                    "type": "value_error",
                }
            )
            continue

        cleaned = raw_text.strip()
        wc = count_words(cleaned)
        if wc < MIN_WORDS_PER_PASSAGE or wc > MAX_WORDS_PER_PASSAGE:
            errors.append(
                {
                    "loc": ["body", "texts", idx],
                    "msg": (
                        f"Passage {passage_num} has {wc} words; must be between "
                        f"{MIN_WORDS_PER_PASSAGE} and {MAX_WORDS_PER_PASSAGE} words."
                    ),
                    "type": "value_error",
                }
            )
            continue

        validated.append((cleaned, wc))

    if errors:
        raise HTTPException(
            status_code=422,
            detail=errors,
        )

    return validated


def _make_excerpt(text: str, max_chars: int = 160) -> str:
    collapsed = " ".join(text.split())
    if len(collapsed) <= max_chars:
        return collapsed
    return collapsed[:max_chars].rstrip() + "..."


def _to_detail_out(submission: Submission) -> SubmissionDetailOut:
    sorted_items = sorted(submission.items, key=lambda item: item.position)
    if submission.analysis is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Submission analysis record is missing.",
        )
    return SubmissionDetailOut(
        id=submission.id,
        created_at=submission.created_at,
        items=[SubmissionItemOut.model_validate(item) for item in sorted_items],
        analysis=AnalysisOut.model_validate(submission.analysis),
    )


@router.post(
    "",
    response_model=SubmissionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Analyze 10 passages",
    description="Validates 10 passages (150-250 words each), calls Gemini, and saves the <=100-word result.",
    responses={
        401: {"description": "Authentication required."},
        422: {"description": "Item-level validation failure."},
        429: {"description": "Rate limit exceeded."},
        502: {"description": "Gemini upstream error."},
        504: {"description": "Gemini request timed out."},
    },
)
def create_submission(
    payload: SubmitTextsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionDetailOut:
    validated_items = _validate_submission_texts(payload.texts)

    enforce_rate_limit(db, f"submit:{current_user.id}", SUBMIT_RATE_LIMIT_RULES)

    try:
        ai_result = analyze_passages([text for text, _ in validated_items])
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    try:
        submission = Submission(user_id=current_user.id)
        db.add(submission)
        db.flush()

        items = [
            SubmissionItem(
                submission_id=submission.id,
                position=position,
                content=content,
                word_count=wc,
            )
            for position, (content, wc) in enumerate(validated_items, start=1)
        ]
        db.add_all(items)

        analysis = Analysis(
            submission_id=submission.id,
            analysis_text=ai_result.analysis_text,
            word_count=ai_result.word_count,
            model_used=ai_result.model_used,
        )
        db.add(analysis)

        db.commit()
    except Exception:
        db.rollback()
        raise

    saved = db.scalar(
        select(Submission)
        .options(
            selectinload(Submission.items),
            selectinload(Submission.analysis),
        )
        .where(Submission.id == submission.id)
    )
    if saved is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve saved submission.",
        )

    return _to_detail_out(saved)


@router.get(
    "",
    response_model=SubmissionListOut,
    status_code=status.HTTP_200_OK,
    summary="List user submissions",
    responses={
        401: {"description": "Authentication required."},
    },
)
def list_submissions(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionListOut:
    total = (
        db.scalar(
            select(func.count(Submission.id)).where(Submission.user_id == current_user.id)
        )
        or 0
    )

    submissions = list(
        db.scalars(
            select(Submission)
            .options(
                selectinload(Submission.items),
                selectinload(Submission.analysis),
            )
            .where(Submission.user_id == current_user.id)
            .order_by(Submission.created_at.desc(), Submission.id.desc())
            .offset(offset)
            .limit(limit)
        )
    )

    summaries: list[SubmissionSummaryOut] = []
    for sub in submissions:
        if sub.analysis is None:
            continue
        sorted_items = sorted(sub.items, key=lambda item: item.position)
        first_text = sorted_items[0].content if sorted_items else ""
        summaries.append(
            SubmissionSummaryOut(
                id=sub.id,
                created_at=sub.created_at,
                item_count=len(sorted_items),
                total_input_words=sum(item.word_count for item in sorted_items),
                first_excerpt=_make_excerpt(first_text),
                analysis=AnalysisOut.model_validate(sub.analysis),
            )
        )

    return SubmissionListOut(
        items=summaries,
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{submission_id}",
    response_model=SubmissionDetailOut,
    status_code=status.HTTP_200_OK,
    summary="Get submission by ID",
    responses={
        401: {"description": "Authentication required."},
        404: {"description": "Submission not found."},
    },
)
def get_submission(
    submission_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionDetailOut:
    submission = db.scalar(
        select(Submission)
        .options(
            selectinload(Submission.items),
            selectinload(Submission.analysis),
        )
        .where(
            Submission.id == submission_id,
            Submission.user_id == current_user.id,
        )
    )
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submission not found.",
        )

    return _to_detail_out(submission)
