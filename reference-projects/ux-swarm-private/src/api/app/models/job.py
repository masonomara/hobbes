from typing import Literal

from pydantic import BaseModel

from worker.app.models.job import JobConfig


class CreateJobRequest(BaseModel):
    mode: Literal["browser", "screenshot"]
    target: str
    task: str
    config: JobConfig


class CreateJobResponse(BaseModel):
    job_id: str


class JobStatusResponse(BaseModel):
    id: str
    status: str
    progress: int
    total: int
    result: dict | None = None
    created_at: str
    completed_at: str | None = None
