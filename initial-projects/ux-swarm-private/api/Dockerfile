FROM python:3.11-slim-bookworm

WORKDIR /app

COPY pyproject.toml .
COPY README.md .
COPY src/ src/

RUN pip install --no-cache-dir -e ".[api]"

EXPOSE 8000

CMD uvicorn api.app.main:app --host 0.0.0.0 --port ${PORT:-8000}
