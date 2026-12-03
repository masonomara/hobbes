from pydantic_settings import BaseSettings, SettingsConfigDict


class ApiSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file="api/.env",
        env_file_encoding="utf-8",
    )

    supabase_url: str
    supabase_secret_key: str

    worker_url: str

    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""

    allowed_origins: list[str] = [
        "https://ux-swarm.com",
        "https://www.ux-swarm.com",
        "http://localhost:3000",
        "http://localhost:3001",
    ]


settings = ApiSettings()  # type: ignore[call-arg]
