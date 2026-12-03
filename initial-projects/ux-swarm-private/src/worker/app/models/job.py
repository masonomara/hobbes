from typing import Literal

from pydantic import BaseModel

from ux_swarm.models import UserType


class JobConfig(BaseModel):
    users: int = 20
    model: str
    max_steps: int = 8
    viewport: int = 1280
    max_concurrent: int = 5


class JobPayload(BaseModel):
    job_id: str
    mode: Literal["browser", "screenshot"]
    target: str
    task: str
    config: JobConfig
    personas: list[UserType] = []
