from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_endpoint() -> None:
    response = client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert data["message"] == "CandleMind API is running"
    assert "version" in data


def test_health_endpoint_with_connected_db() -> None:
    with patch(
        "app.api.v1.health.check_database_connection",
        return_value=(True, True, None),
    ):
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"] == "connected"
    assert data["timescaledb_enabled"] is True
    assert "timestamp" in data


def test_health_endpoint_with_disconnected_db() -> None:
    with patch(
        "app.api.v1.health.check_database_connection",
        return_value=(False, False, "connection refused"),
    ):
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"] == "disconnected"
    assert data["timescaledb_enabled"] is False
