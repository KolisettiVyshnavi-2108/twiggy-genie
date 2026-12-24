from sqlalchemy import JSON, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class EvalIntent(Base):
    """Evaluation scenario imported verbatim from intents.json."""

    __tablename__ = "eval_intents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    profile: Mapped[dict] = mapped_column(JSON, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    expect: Mapped[dict] = mapped_column(JSON, nullable=False)
    raw_data: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
