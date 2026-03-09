"""Application configuration loaded from environment variables."""

import os
from dotenv import load_dotenv

load_dotenv()


class Settings:
    """Central settings object — reads from env vars with dev defaults."""

    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/adlab",
    )
    SUPABASE_URL: str = os.getenv(
        "SUPABASE_URL",
        "http://localhost:54321",
    )
    SUPABASE_ANON_KEY: str = os.getenv(
        "SUPABASE_ANON_KEY",
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.placeholder",
    )
    ANTHROPIC_API_KEY: str = os.getenv(
        "ANTHROPIC_API_KEY",
        "",
    )
    # Meta Ads
    META_ACCESS_TOKEN: str = os.getenv("META_ACCESS_TOKEN", "")
    META_AD_ACCOUNT_ID: str = os.getenv("META_AD_ACCOUNT_ID", "")
    # Google Ads
    GOOGLE_ADS_CUSTOMER_ID: str = os.getenv("GOOGLE_ADS_CUSTOMER_ID", "")

    STORAGE_BASE: str = os.getenv(
        "STORAGE_BASE",
        "uploads",
    )
    DEFAULT_WORKSPACE_ID: str = os.getenv(
        "DEFAULT_WORKSPACE_ID",
        "default-workspace",
    )


settings = Settings()
