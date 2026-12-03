import json
import logging

import stripe
from fastapi import APIRouter, HTTPException, Request

from api.app.core.config import settings
from api.app.services.credits import add_balance

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/webhooks/stripe", status_code=200)
async def stripe_webhook(request: Request) -> dict[str, bool]:
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    try:
        event = stripe.Webhook.construct_event(
            payload, sig_header, settings.stripe_webhook_secret
        )
    except stripe.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid payload")

    if event["type"] == "checkout.session.completed":
        session = json.loads(payload)["data"]["object"]
        await _handle_checkout_completed(session)

    return {"received": True}


async def _handle_checkout_completed(session: dict) -> None:
    customer_id: str | None = session.get("customer")
    metadata: dict = session.get("metadata") or {}

    try:
        amount_tokens = int(metadata.get("amount_tokens", "0"))
    except (ValueError, TypeError):
        logger.warning("Stripe session missing valid amount_tokens metadata: %s", session.get("id"))
        return

    if not customer_id or amount_tokens <= 0:
        logger.warning("Stripe session has no customer or zero amount: %s", session.get("id"))
        return

    await add_balance(customer_id, amount_tokens)
    logger.info("Added %d tokens for Stripe customer %s", amount_tokens, customer_id)
