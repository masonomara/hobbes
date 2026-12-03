import asyncio
import os
import tempfile
from collections.abc import Callable
from pathlib import Path

import httpx
from ux_swarm.cli import CliError
from ux_swarm.models import AgentResult, UserType
from ux_swarm.users import distribute_users, DEFAULT_USERS
from ux_swarm.swarm import run_browser_swarm, run_screenshot_swarm

from worker.app.core.state import get_browser_semaphore
from worker.app.models.job import JobPayload
from worker.app.services.supabase import upload_step_screenshot, write_agent_step, write_failure, write_progress, write_result, write_running


async def _fetch_screenshot(url: str) -> Path:
    async with httpx.AsyncClient() as client:
        resp = await client.get(url, timeout=30.0)
        resp.raise_for_status()
    suffix = Path(url.split("?")[0]).suffix or ".png"
    fd, tmp_name = tempfile.mkstemp(suffix=suffix)
    try:
        os.write(fd, resp.content)
    finally:
        os.close(fd)
    return Path(tmp_name)


async def execute_swarm(payload: JobPayload) -> None:
    job_id = payload.job_id
    cfg = payload.config
    num_agents = cfg.users
    users: list[UserType] = payload.personas or list(DEFAULT_USERS)

    assigned = distribute_users(users, num_agents)
    current_agent_states: dict[str, dict] = {
        str(i): {"status": "waiting", "step": 0, "detail": "", "user_type": u.label}
        for i, u in enumerate(assigned)
    }

    await write_running(job_id, num_agents, current_agent_states)

    completed_results: list[dict] = []

    def on_agent_done(done: int, _total: int, result: AgentResult | None) -> None:
        if result is not None:
            completed_results.append(result.model_dump())
        asyncio.get_running_loop().create_task(
            write_progress(job_id, done, list(completed_results))
        )

    def on_agent_step(agent_idx: int, status: str, detail: str, step: int) -> None:
        key = str(agent_idx)
        current_agent_states[key] = {
            **current_agent_states.get(key, {}),
            "status": status,
            "step": step,
            "detail": detail,
        }
        asyncio.get_running_loop().create_task(
            write_agent_step(job_id, dict(current_agent_states))
        )

    try:
        if payload.mode == "browser":
            def make_upload(agent_idx: int) -> Callable:
                async def fn(step: int, png: bytes) -> str:
                    return await upload_step_screenshot(job_id, agent_idx, step, png)
                return fn

            async with get_browser_semaphore():
                swarm_result = await run_browser_swarm(
                    url=payload.target,
                    task=payload.task,
                    users=users,
                    num_agents=num_agents,
                    model=cfg.model,
                    max_concurrent=cfg.max_concurrent,
                    max_steps=cfg.max_steps,
                    viewport=cfg.viewport,
                    headed=False,
                    on_agent_done=on_agent_done,
                    on_agent_step=on_agent_step,
                    upload_screenshot_factory=make_upload,
                )
        else:
            tmp_path = await _fetch_screenshot(payload.target)
            try:
                swarm_result = await run_screenshot_swarm(
                    target=str(tmp_path),
                    task=payload.task,
                    users=users,
                    num_agents=num_agents,
                    model=cfg.model,
                    max_concurrent=cfg.max_concurrent,
                    on_agent_done=on_agent_done,
                )
            finally:
                tmp_path.unlink(missing_ok=True)

    except CliError as e:
        await write_failure(job_id, e.format_message())
        return
    except Exception as e:
        await write_failure(job_id, str(e))
        return

    await write_result(job_id, swarm_result.model_dump())
