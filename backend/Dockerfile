FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY backend/pyproject.toml /app/backend/pyproject.toml
COPY backend/app /app/backend/app
COPY backend/alembic.ini /app/backend/alembic.ini
COPY backend/alembic /app/backend/alembic
COPY backend/start.sh /app/backend/start.sh
COPY data /app/data

WORKDIR /app/backend
RUN pip install --upgrade pip && pip install .
RUN chmod +x /app/backend/start.sh

ENV DATASET_DIR=/app/data/twiggy_genie_v1
ENV PORT=8000

EXPOSE 8000

CMD ["./start.sh"]
