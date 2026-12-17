from datetime import datetime, timezone

from fastapi import APIRouter

from app.core.config import get_settings
from app.db.database import check_database_connection
from app.schemas.health import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Return service health and PostgreSQL/TimescaleDB connectivity status."""
    settings = get_settings()
    db_connected, timescaledb_enabled, _ = check_database_connection()

    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        database="connected" if db_connected else "disconnected",
        timescaledb_enabled=timescaledb_enabled,
        timestamp=datetime.now(timezone.utc),
    )
