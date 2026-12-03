import stripe
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.app.api import estimate, health, jobs, webhooks
from api.app.core.config import settings
from api.app.core.logging import setup_logging
from api.app.services.supabase import get_client


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    setup_logging()
    if settings.stripe_secret_key:
        stripe.api_key = settings.stripe_secret_key
    await get_client()
    yield


app = FastAPI(title="ux-swarm-api", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(health.router)
app.include_router(estimate.router)
app.include_router(jobs.router)
app.include_router(webhooks.router)
