from datetime import datetime

from pydantic import BaseModel


class RootResponse(BaseModel):
    message: str
    version: str


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    database: str
    timescaledb_enabled: bool
    timestamp: datetime
