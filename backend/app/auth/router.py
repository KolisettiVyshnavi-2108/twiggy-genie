from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.auth.dependencies import extract_bearer_token, get_current_user
from app.auth.schemas import (
    AuthResponse,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    SignupRequest,
    UserSummary,
)
from app.auth.service import (
    build_user_summary,
    create_eval_user_and_token,
    login_user,
    revoke_token,
    signup_user,
)
from app.core.db import get_db
from app.models.user import User

router = APIRouter(tags=["auth"])


@router.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)) -> AuthResponse:
    user, token = signup_user(db, payload)
    return AuthResponse(token=token, user=build_user_summary(user))


@router.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    user, token = login_user(db, payload)
    return AuthResponse(token=token, user=build_user_summary(user))


@router.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    token: str = Depends(extract_bearer_token),
    db: Session = Depends(get_db),
) -> None:
    revoke_token(db, token)


@router.get("/api/auth/me", response_model=UserSummary)
def me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return build_user_summary(current_user)


@router.post("/api/eval/token", response_model=EvalTokenResponse, status_code=status.HTTP_201_CREATED)
def eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)) -> EvalTokenResponse:
    """Create a fresh isolated user and return its MCP-compatible bearer token."""
    _user, token = create_eval_user_and_token(db, payload)
    return EvalTokenResponse(token=token)
