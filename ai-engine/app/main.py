"""FastAPI service for CyberShield AI & Evidence-First Correlation Engine."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

from app.correlator import ThreatCorrelator
from app.normalizer import FeedIngestor


class CorrelateRequest(BaseModel):
    """Input payload for POST /correlate."""

    rawValue: str = Field(..., min_length=1, max_length=512)
    iocType: Literal["domain", "ip", "url", "file_hash", "email_pattern", "asn", "other"] = "domain"
    category: Literal[
        "phishing", "malware", "c2", "ransomware", "credential_stuffing", "ddos", "other"
    ]
    timestamp: str
    targetSector: Literal[
        "banking", "telecom", "healthcare", "government", "energy", "enterprise", "other"
    ] | None = None
    mitreTechniques: list[str] = Field(default_factory=list)
    ip: str | None = None
    asn: str | None = None
    tlsCertFingerprint: str | None = None


def create_app(cache_dir: Path | None = None, load_remote_feeds: bool = True) -> FastAPI:
    """Create and configure the FastAPI application."""
    ingestor = FeedIngestor(cache_dir=cache_dir)
    ingestor.load_cached_feeds()
    correlator = ThreatCorrelator(feed_ingestor=ingestor)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if load_remote_feeds:
            ingestor.refresh_remote_feeds()
        yield

    application = FastAPI(
        title="CyberShield AI & Correlation Engine",
        version="1.0.0",
        lifespan=lifespan,
    )

    @application.get("/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "gnnBackend": correlator.gnn.backend_name,
            "gnnWeightsLoaded": correlator.gnn.weights_loaded,
            "feedStats": dict(ingestor.stats),
            "campaignCount": len(correlator.list_campaigns()),
            "warningCount": len(correlator.list_warnings()),
        }

    @application.post("/correlate")
    def correlate_ioc(request: CorrelateRequest) -> dict[str, Any]:
        try:
            return correlator.correlate(request.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @application.get("/campaigns")
    def get_campaigns() -> list[dict[str, Any]]:
        return correlator.list_campaigns()

    @application.get("/warnings")
    def get_warnings(
        targetSector: str | None = Query(default=None),
        severity: str | None = Query(default=None),
    ) -> list[dict[str, Any]]:
        return correlator.list_warnings(target_sector=targetSector, severity=severity)

    return application


app = create_app(load_remote_feeds=True)
