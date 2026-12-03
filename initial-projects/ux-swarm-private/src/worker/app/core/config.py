from pydantic_settings import BaseSettings, SettingsConfigDict


class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file="worker/.env", env_file_encoding="utf-8")

    supabase_url: str
    supabase_secret_key: str
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    max_concurrent_browsers: int = 3


settings = WorkerSettings()  # type: ignore[call-arg]
