from supabase import AsyncClient, acreate_client

from api.app.core.config import settings

_client: AsyncClient | None = None


async def get_client() -> AsyncClient:
    global _client
    if _client is None:
        _client = await acreate_client(
            settings.supabase_url,
            settings.supabase_secret_key,
        )
    return _client
