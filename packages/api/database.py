"""Supabase client singleton with lifecycle management."""

from supabase import create_client, Client
import os
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL", "https://czkygftsebymmjbiivpz.supabase.co")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")  # Use service role for backend

_client: Client | None = None


def get_db() -> Client:
    """Return the Supabase client singleton."""
    global _client
    if _client is None:
        _client = create_client(SUPABASE_URL, SUPABASE_KEY)
    return _client


class _DBProxy:
    """Backward-compatible proxy so `from ..database import db; db` still works."""

    def __getattr__(self, name: str):
        return getattr(get_db(), name)

    def table(self, *args, **kwargs):
        return get_db().table(*args, **kwargs)


db = _DBProxy()


async def connect() -> None:
    """Initialise the Supabase client."""
    get_db()


async def disconnect() -> None:
    """No-op — Supabase Python client manages its own connections."""
    pass
