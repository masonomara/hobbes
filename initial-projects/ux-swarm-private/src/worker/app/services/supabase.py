from datetime import datetime, timezone

from postgrest.types import JSON
from supabase import AsyncClient, acreate_client

from worker.app.core.config import settings

_client: AsyncClient | None = None


async def get_client() -> AsyncClient:
    global _client
    if _client is None:
        _client = await acreate_client(
            settings.supabase_url,
            settings.supabase_secret_key,
        )
    return _client


async def write_running(job_id: str, total: int, initial_states: dict | None = None) -> None:
    client = await get_client()
    update_data: dict = {"status": "running", "total": total}
    if initial_states is not None:
        update_data["agent_states"] = initial_states
    await client.table("jobs").update(update_data).eq("id", job_id).execute()


async def write_progress(job_id: str, progress: int, partial_results: list[JSON]) -> None:
    client = await get_client()
    await client.table("jobs").update({
        "progress": progress,
        "result": {"partial": True, "individual_results": partial_results},
    }).eq("id", job_id).execute()


async def write_result(job_id: str, result_dict: JSON) -> None:
    client = await get_client()
    await client.table("jobs").update({
        "status": "complete",
        "result": result_dict,
        "completed_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", job_id).execute()


async def write_failure(job_id: str, error: str) -> None:
    client = await get_client()
    await client.table("jobs").update(
        {"status": "failed", "result": {"error": error}}
    ).eq("id", job_id).execute()


async def write_agent_step(job_id: str, agent_states: dict) -> None:
    client = await get_client()
    await client.table("jobs").update(
        {"agent_states": agent_states}
    ).eq("id", job_id).execute()


async def upload_step_screenshot(job_id: str, agent_index: int, step: int, png_bytes: bytes) -> str:
    client = await get_client()
    path = f"steps/{job_id}/{agent_index}/{step}.png"
    await client.storage.from_("screenshots").upload(
        path=path,
        file=png_bytes,
        file_options={"content-type": "image/png"},
    )
    return f"{settings.supabase_url}/storage/v1/object/public/screenshots/{path}"
