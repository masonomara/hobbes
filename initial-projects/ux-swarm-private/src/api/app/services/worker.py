import logging

import httpx

from api.app.core.config import settings

logger = logging.getLogger(__name__)


async def forward_to_worker(payload: dict) -> None:
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{settings.worker_url}/run",
                json=payload,
                timeout=5.0,
            )
            resp.raise_for_status()
    except Exception as exc:
        logger.error("Worker unreachable: %s", exc)
        raise
