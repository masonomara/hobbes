import logging

from fastapi import APIRouter, HTTPException
from ux_swarm.models import UserType
from ux_swarm.users import DEFAULT_USERS

from worker.app.models.job import JobPayload

from api.app.models.job import CreateJobRequest, CreateJobResponse, JobStatusResponse
from api.app.services.auth import CurrentUser
from api.app.services.credits import calculate_cost_tokens, deduct_balance, refund_balance
from api.app.services.supabase import get_client
from api.app.services.worker import forward_to_worker

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/jobs", status_code=201)
async def create_job(
    body: CreateJobRequest,
    user_id: CurrentUser,
) -> CreateJobResponse:
    cost_tokens = calculate_cost_tokens(body.mode, body.config.users, body.config.max_steps)

    sufficient = await deduct_balance(user_id, cost_tokens)
    if not sufficient:
        raise HTTPException(status_code=402, detail="Insufficient balance")

    client = await get_client()

    personas_result = await client.table("personas").select(
        "label, weight, description, accessibility"
    ).eq("user_id", user_id).eq("is_active", True).execute()
    personas = (
        [UserType.model_validate(p) for p in personas_result.data]
        if personas_result.data
        else list(DEFAULT_USERS)
    )

    try:
        insert_result = await client.table("jobs").insert({
            "user_id": user_id,
            "status": "queued",
            "mode": body.mode,
            "target": body.target,
            "task": body.task,
            "config": body.config.model_dump(),
            "billed_cents": cost_tokens,
        }).execute()
    except Exception as exc:
        logger.error("Job insert failed for user %s: %s", user_id, exc)
        await refund_balance(user_id, cost_tokens)
        raise HTTPException(status_code=500, detail="Failed to create job")

    job_id: str = insert_result.data[0]["id"]  # type: ignore[index]

    try:
        await forward_to_worker(JobPayload(
            job_id=job_id,
            mode=body.mode,
            target=body.target,
            task=body.task,
            config=body.config,
            personas=personas,
        ).model_dump())
    except Exception:
        await _mark_failed(job_id, "Worker unreachable at job creation")
        await refund_balance(user_id, cost_tokens)
        raise HTTPException(status_code=503, detail="Worker unavailable, please try again")

    return CreateJobResponse(job_id=job_id)


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, user_id: CurrentUser) -> JobStatusResponse:
    client = await get_client()
    result = await client.table("jobs").select(
        "id, status, progress, total, result, created_at, completed_at"
    ).eq("id", job_id).eq("user_id", user_id).execute()

    if not result.data:
        raise HTTPException(status_code=404, detail="Job not found")

    return JobStatusResponse(**result.data[0])  # type: ignore[arg-type]


async def _mark_failed(job_id: str, reason: str) -> None:
    try:
        client = await get_client()
        await client.table("jobs").update(
            {"status": "failed", "result": {"error": reason}}
        ).eq("id", job_id).execute()
    except Exception as exc:
        logger.error("Failed to mark job %s as failed: %s", job_id, exc)
