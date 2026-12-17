from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

settings = get_settings()

engine = create_engine(
    settings.sqlalchemy_database_url,
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base class for SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_database_connection() -> tuple[bool, bool, str | None]:
    """Check PostgreSQL connectivity and whether the TimescaleDB extension is installed.

    Returns:
        Tuple of (db_connected, timescaledb_enabled, error_message).
    """
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
            ext_row = connection.execute(
                text("SELECT 1 FROM pg_extension WHERE extname = 'timescaledb'")
            ).first()
            return True, ext_row is not None, None
    except Exception as exc:  # pragma: no cover - environment dependent
        return False, False, str(exc)
