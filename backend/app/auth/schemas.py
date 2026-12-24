from typing import Literal

from pydantic import BaseModel, Field

DietType = Literal["veg", "jain", "eggetarian", "nonveg"]


class SignupRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=1, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)
    diet: DietType = "nonveg"
    allergens: list[str] = Field(default_factory=list)
    city: str = Field(default="Bengaluru", min_length=1, max_length=80)
    budget_inr: int | None = Field(default=None, ge=0)
    default_address: str | None = Field(default=None, max_length=255)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class EvalTokenRequest(BaseModel):
    """Mandatory POST /api/eval/token request contract."""

    diet: DietType
    allergens: list[str] = Field(default_factory=list)
    city: str = Field(..., min_length=1, max_length=80)
    budget: int | None = Field(default=None, ge=0)


class EvalTokenResponse(BaseModel):
    """Mandatory POST /api/eval/token response contract."""

    token: str


class UserSummary(BaseModel):
    id: str
    email: str
    full_name: str
    is_eval_user: bool
    diet: DietType
    allergens: list[str]
    city: str
    budget_inr: int | None = None
    default_address: str | None = None


class AuthResponse(BaseModel):
    token: str
    user: UserSummary
