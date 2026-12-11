import json
from pathlib import Path

import jsonschema
from fastapi.testclient import TestClient

from app.main import create_app

SCHEMAS_DIR = Path(__file__).resolve().parents[2] / "schemas"
IOC_SCHEMA = json.loads((SCHEMAS_DIR / "ioc.schema.json").read_text())
CAMPAIGN_SCHEMA = json.loads((SCHEMAS_DIR / "campaign.schema.json").read_text())
WARNING_SCHEMA = json.loads((SCHEMAS_DIR / "warning.schema.json").read_text())


class TestAiEngineApi:
    def test_health_correlate_campaigns_and_warnings_endpoints(self, tmp_path: Path) -> None:
        app = create_app(cache_dir=tmp_path, load_remote_feeds=False)
        client = TestClient(app)

        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        first = client.post(
            "/correlate",
            json={
                "rawValue": "hxxps://lanka-pay-verify[.]com/auth",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "banking",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T02:00:00Z",
                "ip": "203.0.113.10",
                "asn": "AS64599",
            },
        )
        assert first.status_code == 200
        first_body = first.json()
        jsonschema.validate(instance=first_body["ioc"], schema=IOC_SCHEMA)
        jsonschema.validate(instance=first_body["campaign"], schema=CAMPAIGN_SCHEMA)

        second = client.post(
            "/correlate",
            json={
                "rawValue": "lanka-pay-portal.net",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "banking",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T02:05:00Z",
                "ip": "203.0.113.10",
                "asn": "AS64599",
            },
        )
        assert second.status_code == 200
        second_body = second.json()
        assert second_body["campaign"]["campaignId"] == first_body["campaign"]["campaignId"]
        assert second_body["confidenceState"] == "corroborated"
        assert second_body["warning"] is not None
        jsonschema.validate(instance=second_body["warning"], schema=WARNING_SCHEMA)

        campaigns = client.get("/campaigns")
        assert campaigns.status_code == 200
        assert len(campaigns.json()) == 1
        jsonschema.validate(instance=campaigns.json()[0], schema=CAMPAIGN_SCHEMA)

        warnings = client.get("/warnings", params={"targetSector": "banking"})
        assert warnings.status_code == 200
        assert len(warnings.json()) >= 1
        jsonschema.validate(instance=warnings.json()[0], schema=WARNING_SCHEMA)

    def test_correlate_rejects_invalid_ip_with_422(self, tmp_path: Path) -> None:
        app = create_app(cache_dir=tmp_path, load_remote_feeds=False)
        client = TestClient(app)

        resp = client.post(
            "/correlate",
            json={
                "rawValue": "999.999.999.999",
                "iocType": "ip",
                "category": "c2",
                "timestamp": "2026-12-11T02:00:00Z",
            },
        )
        assert resp.status_code == 422
