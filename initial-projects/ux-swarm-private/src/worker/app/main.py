import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from worker.app.api import health, run
from worker.app.core.config import settings
from worker.app.core.logging import setup_logging
from worker.app.core.state import init_semaphore

_API_KEY_ENV_VARS = [
    (settings.anthropic_api_key, "ANTHROPIC_API_KEY"),
    (settings.openai_api_key, "OPENAI_API_KEY"),
    (settings.gemini_api_key, "GEMINI_API_KEY"),
]


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    setup_logging()
    for value, name in _API_KEY_ENV_VARS:
        if value:
            os.environ[name] = value
    init_semaphore(settings.max_concurrent_browsers)
    yield


app = FastAPI(title="ux-swarm-worker", lifespan=lifespan)
app.include_router(health.router)
app.include_router(run.router)
