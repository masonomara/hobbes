import asyncio

_browser_sem: asyncio.Semaphore | None = None


def init_semaphore(max_concurrent: int) -> None:
    global _browser_sem
    _browser_sem = asyncio.Semaphore(max_concurrent)


def get_browser_semaphore() -> asyncio.Semaphore:
    assert _browser_sem is not None, "Semaphore not initialized — lifespan not running"
    return _browser_sem
