import json
from pathlib import Path

import jsonschema

from app.correlator import ThreatCorrelator
from app.normalizer import FeedIngestor

SCHEMAS_DIR = Path(__file__).resolve().parents[2] / "schemas"
IOC_SCHEMA = json.loads((SCHEMAS_DIR / "ioc.schema.json").read_text())
CAMPAIGN_SCHEMA = json.loads((SCHEMAS_DIR / "campaign.schema.json").read_text())
WARNING_SCHEMA = json.loads((SCHEMAS_DIR / "warning.schema.json").read_text())


class TestThreatCorrelator:
    def test_single_ioc_creates_unverified_campaign_valid_against_schema(self, tmp_path: Path) -> None:
        correlator = ThreatCorrelator(feed_ingestor=FeedIngestor(cache_dir=tmp_path))
        result = correlator.correlate(
            {
                "rawValue": "hxxps://ceylon-secure-portal[.]com/login",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "banking",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T02:00:00Z",
                "ip": "203.0.113.50",
                "asn": "AS64500",
            }
        )

        jsonschema.validate(instance=result["ioc"], schema=IOC_SCHEMA)
        jsonschema.validate(instance=result["campaign"], schema=CAMPAIGN_SCHEMA)
        assert result["confidenceState"] == "unverified"
        assert len(result["campaign"]["evidence"]) >= 1
        assert 0 <= result["campaign"]["gnnExperimentalScore"] <= 100

    def test_related_iocs_correlate_with_explainable_evidence_and_emit_warning(self, tmp_path: Path) -> None:
        correlator = ThreatCorrelator(feed_ingestor=FeedIngestor(cache_dir=tmp_path))

        r1 = correlator.correlate(
            {
                "rawValue": "ceylon-bank-verify.com",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "banking",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T02:00:00Z",
                "ip": "198.51.100.77",
                "asn": "AS64512",
                "tlsCertFingerprint": "cert-fp-abc123",
            }
        )
        r2 = correlator.correlate(
            {
                "rawValue": "ceylon-bank-login.net",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "telecom",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T02:10:00Z",
                "ip": "198.51.100.77",
                "asn": "AS64512",
                "tlsCertFingerprint": "cert-fp-abc123",
            }
        )

        assert r2["campaign"]["campaignId"] == r1["campaign"]["campaignId"]
        assert r2["confidenceState"] == "corroborated"
        assert len(r2["campaign"]["iocHashes"]) == 2

        relations = {ev["relation"] for ev in r2["campaign"]["evidence"]}
        assert {"shared_ip", "shared_asn", "shared_certificate", "similar_domain"}.issubset(relations)

        jsonschema.validate(instance=r2["campaign"], schema=CAMPAIGN_SCHEMA)
        assert r2["warning"] is not None
        jsonschema.validate(instance=r2["warning"], schema=WARNING_SCHEMA)
        assert r2["warning"]["confidenceState"] == "corroborated"

    def test_external_feed_match_upgrades_to_corroborated(self, tmp_path: Path) -> None:
        ingestor = FeedIngestor(cache_dir=tmp_path)
        ingestor.ingest_phishtank_json(
            json.dumps([{"phish_id": "1", "url": "https://known-phish-lure.com/auth", "verified": "yes"}])
        )
        correlator = ThreatCorrelator(feed_ingestor=ingestor)

        result = correlator.correlate(
            {
                "rawValue": "http://known-phish-lure.com/",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "healthcare",
                "timestamp": "2026-12-11T02:15:00Z",
            }
        )

        assert result["confidenceState"] == "corroborated"
        relations = {ev["relation"] for ev in result["campaign"]["evidence"]}
        assert "external_feed_match" in relations
        jsonschema.validate(instance=result["campaign"], schema=CAMPAIGN_SCHEMA)

    def test_duplicate_canonical_ioc_increments_corroboration_count(self, tmp_path: Path) -> None:
        correlator = ThreatCorrelator(feed_ingestor=FeedIngestor(cache_dir=tmp_path))
        first = correlator.correlate(
            {
                "rawValue": "http://Example-Repeat.com/",
                "iocType": "domain",
                "category": "phishing",
                "timestamp": "2026-12-11T02:00:00Z",
            }
        )
        assert first["confidenceState"] == "unverified"
        assert first["ioc"]["corroborationCount"] == 1

        second = correlator.correlate(
            {
                "rawValue": "https://example-repeat.com",
                "iocType": "domain",
                "category": "phishing",
                "timestamp": "2026-12-11T02:05:00Z",
            }
        )
        assert second["ioc"]["iocHash"] == first["ioc"]["iocHash"]
        assert second["ioc"]["corroborationCount"] == 2
        assert second["confidenceState"] == "corroborated"
