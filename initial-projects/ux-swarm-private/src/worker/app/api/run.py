from fastapi import APIRouter, BackgroundTasks

from worker.app.models.job import JobPayload
from worker.app.services.executor import execute_swarm

router = APIRouter()


@router.post("/run", status_code=202)
async def run_job(payload: JobPayload, background_tasks: BackgroundTasks) -> dict[str, str]:
    background_tasks.add_task(execute_swarm, payload)
    return {"accepted": "true", "job_id": payload.job_id}
