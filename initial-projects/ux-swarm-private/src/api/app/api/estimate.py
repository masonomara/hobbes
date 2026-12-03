from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from api.app.services.credits import calculate_cost_tokens

router = APIRouter()


class EstimateRequest(BaseModel):
    mode: Literal["browser", "screenshot"]
    users: int
    max_steps: int = 8


class EstimateResponse(BaseModel):
    cost_tokens: int
    cost_display: str


@router.post("/estimate")
async def estimate(body: EstimateRequest) -> EstimateResponse:
    tokens = calculate_cost_tokens(body.mode, body.users, body.max_steps)
    return EstimateResponse(cost_tokens=tokens, cost_display=f"{tokens:,} tokens")
