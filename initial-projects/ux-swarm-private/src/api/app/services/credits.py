import math

from api.app.services.supabase import get_client

# Claude Sonnet 4.5 pricing (USD per 1M tokens)
_INPUT_PRICE_PER_M = 3.0
_OUTPUT_PRICE_PER_M = 15.0


_MARKUP = 3.0
_TOKENS_PER_DOLLAR = 75_000  # $10 = 750K tokens


def calculate_cost_tokens(mode: str, users: int, max_steps: int) -> int:
    if mode == "screenshot":
        # 1 LLM call per agent: ~1800 input + ~300 output tokens
        input_tokens = users * 1800
        output_tokens = users * 300
    else:
        # Multi-step browser loop: ~1500 input + ~200 output per step
        input_tokens = users * max_steps * 1500
        output_tokens = users * max_steps * 200

    # 20% overhead for the friction-consolidation pass
    total_input = input_tokens * 1.2
    total_output = output_tokens * 1.2

    cost_usd = (total_input / 1_000_000 * _INPUT_PRICE_PER_M) + (total_output / 1_000_000 * _OUTPUT_PRICE_PER_M)
    return max(1, math.ceil(cost_usd * _MARKUP * _TOKENS_PER_DOLLAR))


async def deduct_balance(user_id: str, amount_cents: int) -> bool:
    client = await get_client()
    result = await client.rpc(
        "deduct_balance", {"p_user_id": user_id, "p_amount_cents": amount_cents}
    ).execute()
    return bool(result.data)


async def add_balance(stripe_customer_id: str, amount_cents: int) -> None:
    if amount_cents <= 0:
        return
    client = await get_client()
    await client.rpc(
        "add_balance",
        {"p_customer_id": stripe_customer_id, "p_amount_cents": amount_cents},
    ).execute()


async def refund_balance(user_id: str, amount_cents: int) -> None:
    if amount_cents <= 0:
        return
    client = await get_client()
    await client.rpc(
        "refund_balance", {"p_user_id": user_id, "p_amount_cents": amount_cents}
    ).execute()
