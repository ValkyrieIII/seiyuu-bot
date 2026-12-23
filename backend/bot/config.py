"""Application settings shared by development, test, and production."""

from typing import Literal

from pydantic import ConfigDict, model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Load runtime settings from environment variables and an optional .env file."""

    app_env: Literal["development", "test", "production"] = "development"
    bot_platform: Literal["onebot", "qq_official"] = "onebot"
    qq_app_id: str = ""
    qq_app_secret: str = ""

    db_host: str = "localhost"
    db_port: int = 3306
    db_name: str = "qqbot"
    db_user: str = "qqbot"
    db_password: str = ""

    napcat_host: str = "localhost"
    napcat_port: int = 3001
    napcat_ws_path: str = "/onebot/v11/ws"

    log_level: str = "INFO"
    log_folder: str = "logs"

    cooldown_duration: int = 1
    image_folder: str = "images"
    storage_backend: Literal["local", "s3"] = "local"
    r2_endpoint: str = ""
    r2_bucket: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_public_base_url: str = ""
    r2_region: str = "auto"
    bot_qq: str = ""
    group_id: str = ""
    onebot_access_token: str = ""

    observability_queue_capacity: int = 2048
    observability_batch_size: int = 50
    observability_flush_interval_seconds: float = 0.5
    observability_shutdown_timeout_seconds: float = 10.0
    observability_retention_days: int = 30
    observability_retention_interval_hours: int = 24
    observability_system_sample_seconds: float = 5.0

    model_config = ConfigDict(
        env_file=".env",
        case_sensitive=False,
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_production_secrets(self):
        """Fail fast when production is started with missing or sample credentials."""
        if self.app_env != "production":
            return self

        insecure_db_passwords = {
            "",
            "change_me",
            "qqbot123",
            "dev-app-password",
            "test-app-password",
        }
        insecure_tokens = {
            "",
            "change_me",
            "dev-only-onebot-token",
            "test-only-onebot-token",
        }
        errors = []

        if self.db_password.strip().lower() in insecure_db_passwords:
            errors.append("DB_PASSWORD must be set to a production secret")
        if self.bot_platform == "onebot":
            if self.onebot_access_token.strip().lower() in insecure_tokens:
                errors.append("ONEBOT_ACCESS_TOKEN must be set to a production secret")
            if self.bot_qq.strip().lower() in {"", "change_me"}:
                errors.append("BOT_QQ must be set in production")
        else:
            if self.qq_app_id.strip().lower() in {"", "change_me"}:
                errors.append("QQ_APP_ID must be set in production")
            if self.qq_app_secret.strip().lower() in insecure_tokens:
                errors.append("QQ_APP_SECRET must be set to a production secret")

        if self.storage_backend == "s3":
            if not self.r2_endpoint.strip():
                errors.append("R2_ENDPOINT must be set when STORAGE_BACKEND=s3")
            if not self.r2_bucket.strip():
                errors.append("R2_BUCKET must be set when STORAGE_BACKEND=s3")
            if self.r2_access_key_id.strip().lower() in {"", "change_me"}:
                errors.append("R2_ACCESS_KEY_ID must be set when STORAGE_BACKEND=s3")
            if self.r2_secret_access_key.strip().lower() in insecure_tokens:
                errors.append("R2_SECRET_ACCESS_KEY must be set when STORAGE_BACKEND=s3")
            if not self.r2_public_base_url.strip():
                errors.append("R2_PUBLIC_BASE_URL must be set when STORAGE_BACKEND=s3")

        if errors:
            raise ValueError("; ".join(errors))

        return self

    @model_validator(mode="after")
    def validate_observability_limits(self):
        positive_values = {
            "OBSERVABILITY_QUEUE_CAPACITY": self.observability_queue_capacity,
            "OBSERVABILITY_BATCH_SIZE": self.observability_batch_size,
            "OBSERVABILITY_FLUSH_INTERVAL_SECONDS": self.observability_flush_interval_seconds,
            "OBSERVABILITY_SHUTDOWN_TIMEOUT_SECONDS": self.observability_shutdown_timeout_seconds,
            "OBSERVABILITY_RETENTION_DAYS": self.observability_retention_days,
            "OBSERVABILITY_RETENTION_INTERVAL_HOURS": self.observability_retention_interval_hours,
            "OBSERVABILITY_SYSTEM_SAMPLE_SECONDS": self.observability_system_sample_seconds,
        }
        invalid = [name for name, value in positive_values.items() if value <= 0]
        if invalid:
            raise ValueError(f"must be positive: {', '.join(invalid)}")
        if self.observability_batch_size > self.observability_queue_capacity:
            raise ValueError(
                "OBSERVABILITY_BATCH_SIZE cannot exceed OBSERVABILITY_QUEUE_CAPACITY"
            )
        return self

    @property
    def db_url(self) -> str:
        """Build the SQLAlchemy MySQL connection URL."""
        return (
            f"mysql+pymysql://{self.db_user}:{self.db_password}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}?charset=utf8mb4"
        )

    @property
    def napcat_ws_url(self) -> str:
        """Build the internal NapCat WebSocket URL."""
        return f"ws://{self.napcat_host}:{self.napcat_port}{self.napcat_ws_path}"


settings = Settings()
