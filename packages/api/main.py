"""AdLab OSS — FastAPI backend for A/B testing ad creatives."""

from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import connect, disconnect
from .routers import campaigns, creatives, variants, metrics, jobs, scraper, simulate, platform, analyze


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Manage Prisma client lifecycle."""
    await connect()
    yield
    await disconnect()


app = FastAPI(
    title="AdLab OSS",
    description="A/B testing platform for ad creatives",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS — allow all origins in dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount routers under /api/v1
app.include_router(campaigns.router, prefix="/api/v1")
app.include_router(creatives.router, prefix="/api/v1")
app.include_router(variants.router, prefix="/api/v1")
app.include_router(metrics.router, prefix="/api/v1")
app.include_router(jobs.router, prefix="/api/v1")
app.include_router(scraper.router, prefix="/api/v1")
app.include_router(simulate.router, prefix="/api/v1")
app.include_router(platform.router, prefix="/api/v1")
app.include_router(analyze.router, prefix="/api/v1")


@app.get("/health")
async def health_check() -> dict:
    """Health check endpoint."""
    return {"status": "ok", "service": "adlab-api"}


@app.post("/api/v1/migrate")
async def run_migrations() -> dict:
    """Run pending schema migrations via psycopg2 or provide SQL for manual execution."""
    import os
    import psycopg2

    migrations = [
        'ALTER TABLE "Creative" ADD COLUMN IF NOT EXISTS "visualDescription" TEXT;',
        'ALTER TABLE "Creative" ADD COLUMN IF NOT EXISTS "transcript" TEXT;',
    ]

    # Try all available connection strings
    urls_to_try = []
    for env_var in ("DIRECT_URL", "DATABASE_URL"):
        url = os.getenv(env_var, "")
        if url:
            urls_to_try.append((env_var, url))
            # Also try session mode on port 5432
            if ":6543/" in url:
                urls_to_try.append((f"{env_var}_session", url.replace(":6543/", ":5432/")))

    for label, url in urls_to_try:
        try:
            conn = psycopg2.connect(url, connect_timeout=5)
            conn.autocommit = True
            cur = conn.cursor()
            for sql in migrations:
                cur.execute(sql)
            cur.close()
            conn.close()
            return {"status": "ok", "connection": label, "migrations_run": len(migrations)}
        except Exception:
            continue

    return {
        "status": "manual_required",
        "message": "Could not connect to database directly. Run this SQL in Supabase Dashboard → SQL Editor:",
        "sql": "\n".join(migrations),
    }
