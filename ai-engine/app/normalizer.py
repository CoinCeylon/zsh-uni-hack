"""Strict IOC canonicalization and public threat-feed baseline ingestion."""

from __future__ import annotations

import csv
import hashlib
import io
import ipaddress
import json
import logging
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

URLHAUS_RECENT_URL = "https://urlhaus.abuse.ch/downloads/csv_recent/"
PHISHTANK_ONLINE_URL = "https://data.phishtank.com/data/online-valid.json"
OPENPHISH_FEED_URL = "https://openphish.com/feed.txt"

_VALID_HEX_HASH_LENGTHS = {32, 40, 64, 128}


def _refang(value: str) -> str:
    """Restore defanged indicators (hxxp, [.], (:)) to standard form before normalization."""
    cleaned = value.strip()
    cleaned = re.sub(r"^hxxps://", "https://", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"^hxxp://", "http://", cleaned, flags=re.IGNORECASE)
    cleaned = cleaned.replace("[.]", ".").replace("(.)", ".").replace("[:]", ":")
    return cleaned


def _parse_url_parts(refanged: str) -> tuple[str, str, str]:
    """Extract normalized (host, path, query) from a domain or URL string."""
    candidate = refanged if "://" in refanged else f"http://{refanged}"
    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower().rstrip(".")
    if host.startswith("www.") and len(host) > 4:
        host = host[4:]
    if not host or "." not in host:
        raise ValueError(f"Invalid domain or URL host: {refanged!r}")
    path = parsed.path or ""
    if path == "/":
        path = ""
    return host, path, parsed.query or ""


def canonicalize_ioc(raw_value: str, ioc_type: str) -> str:
    """Canonicalize an IOC string consistently before hashing and matching."""
    if not raw_value or not raw_value.strip():
        raise ValueError("IOC value must not be empty")

    refanged = _refang(raw_value)

    if ioc_type == "domain":
        host, _, _ = _parse_url_parts(refanged)
        return host

    if ioc_type == "url":
        host, path, query = _parse_url_parts(refanged)
        if not path and not query:
            return host
        base = f"{host}{path}"
        return f"{base}?{query}" if query else base

    if ioc_type == "ip":
        addr = ipaddress.ip_address(refanged.strip())
        return str(addr)

    if ioc_type == "file_hash":
        digest = refanged.strip().lower()
        if len(digest) not in _VALID_HEX_HASH_LENGTHS or not re.fullmatch(r"[0-9a-f]+", digest):
            raise ValueError(f"Invalid file hash format: {raw_value!r}")
        return digest

    if ioc_type == "asn":
        asn = refanged.strip().upper()
        if not re.fullmatch(r"AS[0-9]+", asn):
            raise ValueError(f"Invalid ASN format: {raw_value!r}")
        return asn

    return refanged.strip().lower()


def defang_ioc(canonical_value: str, ioc_type: str) -> str:
    """Defang a canonical observable so it is safe to display in reports and UI."""
    if ioc_type in {"domain", "ip", "email_pattern"}:
        return canonical_value.replace(".", "[.]")
    if ioc_type == "url":
        host, sep, rest = canonical_value.partition("/")
        return f"{host.replace('.', '[.]')}{sep}{rest}"
    return canonical_value


def compute_ioc_hash(canonical_value: str) -> str:
    """Compute the canonical SHA-256 hex digest for an IOC."""
    return hashlib.sha256(canonical_value.encode("utf-8")).hexdigest()


def normalize_ioc_payload(
    *,
    raw_value: str,
    ioc_type: str,
    category: str,
    timestamp: str,
    target_sector: str | None = None,
    mitre_techniques: list[str] | None = None,
    confidence_state: str = "unverified",
    corroboration_count: int = 1,
) -> dict[str, Any]:
    """Produce an IOC dictionary conforming to schemas/ioc.schema.json."""
    canonical = canonicalize_ioc(raw_value, ioc_type)
    payload: dict[str, Any] = {
        "iocHash": compute_ioc_hash(canonical),
        "iocType": ioc_type,
        "canonicalValue": defang_ioc(canonical, ioc_type),
        "category": category,
        "confidenceState": confidence_state,
        "corroborationCount": corroboration_count,
        "timestamp": timestamp,
    }
    if target_sector:
        payload["targetSector"] = target_sector
    if mitre_techniques:
        payload["mitreTechniques"] = sorted(set(mitre_techniques))
    return payload


class FeedIngestor:
    """Loads, caches, and indexes Abuse.ch URLhaus and PhishTank feeds."""

    def __init__(self, cache_dir: Path | None = None) -> None:
        self.cache_dir = cache_dir or (Path(__file__).resolve().parents[1] / "data")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._index: dict[str, list[dict[str, Any]]] = {}
        self.stats: dict[str, int] = {
            "urlhaus": 0,
            "phishtank": 0,
            "openphish": 0,
            "phishing_db": 0,
            "feodo": 0,
        }

    def _add_record(self, keys: list[str], record: dict[str, Any]) -> None:
        for key in keys:
            if key:
                self._index.setdefault(key, []).append(record)

    def ingest_urlhaus_csv(self, csv_text: str) -> int:
        """Parse URLhaus CSV text and index normalized hosts and URLs."""
        lines = [line for line in csv_text.splitlines() if line and not line.startswith("#")]
        reader = csv.reader(io.StringIO("\n".join(lines)))
        added = 0
        for row in reader:
            if len(row) < 6:
                continue
            raw_url = row[2].strip()
            threat = row[4].strip() or "malware"
            tags = row[6].strip() if len(row) > 6 else ""
            reference = row[7].strip() if len(row) > 7 else ""
            try:
                canonical_url = canonicalize_ioc(raw_url, "url")
                canonical_domain = canonicalize_ioc(raw_url, "domain")
            except ValueError:
                continue
            record = {
                "source": "urlhaus",
                "threat": threat,
                "tags": [t.strip() for t in tags.split(",") if t.strip()],
                "reference": reference,
            }
            keys = [canonical_domain, canonical_url, compute_ioc_hash(canonical_domain), compute_ioc_hash(canonical_url)]
            self._add_record(keys, record)
            added += 1
        self.stats["urlhaus"] += added
        return added

    def ingest_phishtank_json(self, json_text: str) -> int:
        """Parse PhishTank JSON feed and index normalized phishing URLs and domains."""
        entries = json.loads(json_text)
        if not isinstance(entries, list):
            return 0
        added = 0
        for item in entries:
            raw_url = str(item.get("url", "")).strip()
            if not raw_url:
                continue
            try:
                canonical_url = canonicalize_ioc(raw_url, "url")
                canonical_domain = canonicalize_ioc(raw_url, "domain")
            except ValueError:
                continue
            record = {
                "source": "phishtank",
                "threat": "phishing",
                "target": item.get("target", "unknown"),
                "reference": f"phishtank:{item.get('phish_id', '')}",
            }
            keys = [canonical_domain, canonical_url, compute_ioc_hash(canonical_domain), compute_ioc_hash(canonical_url)]
            self._add_record(keys, record)
            added += 1
        self.stats["phishtank"] += added
        return added

    def ingest_openphish_txt(self, txt_text: str) -> int:
        """Parse OpenPhish community feed.txt (one URL per line) and index normalized observables."""
        added = 0
        for line in txt_text.splitlines():
            raw_url = line.strip()
            if not raw_url or raw_url.startswith("#"):
                continue
            try:
                canonical_url = canonicalize_ioc(raw_url, "url")
                canonical_domain = canonicalize_ioc(raw_url, "domain")
            except ValueError:
                continue
            record = {
                "source": "openphish",
                "threat": "phishing",
                "reference": "openphish:community",
            }
            keys = [canonical_domain, canonical_url, compute_ioc_hash(canonical_domain), compute_ioc_hash(canonical_url)]
            self._add_record(keys, record)
            added += 1
        self.stats["openphish"] += added
        return added

    def ingest_domain_blocklist_txt(self, txt_text: str, source: str = "phishing_db", limit: int | None = None) -> int:
        """Parse a newline-delimited domain blocklist (e.g. Phishing.Database) into the index."""
        added = 0
        for line in txt_text.splitlines():
            raw = line.strip()
            if not raw or raw.startswith("#"):
                continue
            try:
                canonical_domain = canonicalize_ioc(raw, "domain")
            except ValueError:
                continue
            record = {
                "source": source,
                "threat": "phishing",
                "reference": f"{source}:active",
            }
            self._add_record([canonical_domain, compute_ioc_hash(canonical_domain)], record)
            added += 1
            if limit and added >= limit:
                break
        self.stats[source] = self.stats.get(source, 0) + added
        return added

    def ingest_ip_blocklist_txt(self, txt_text: str, source: str = "feodo") -> int:
        """Parse a newline-delimited C2 IP blocklist (e.g. Feodo Tracker) into the index."""
        added = 0
        for line in txt_text.splitlines():
            raw = line.strip()
            if not raw or raw.startswith("#"):
                continue
            try:
                canonical_ip = canonicalize_ioc(raw, "ip")
            except ValueError:
                continue
            record = {
                "source": source,
                "threat": "c2",
                "reference": f"{source}:blocklist",
            }
            self._add_record([canonical_ip, compute_ioc_hash(canonical_ip)], record)
            added += 1
        self.stats[source] = self.stats.get(source, 0) + added
        return added

    def load_tranco_benign_domains(self, limit: int = 5000) -> list[str]:
        """Load up to `limit` benign ranked domains from cached tranco_top1m.csv."""
        tranco_file = self.cache_dir / "tranco_top1m.csv"
        if not tranco_file.exists():
            return []
        domains: list[str] = []
        with tranco_file.open(encoding="utf-8", errors="replace") as handle:
            for row in csv.reader(handle):
                if len(row) < 2:
                    continue
                try:
                    domains.append(canonicalize_ioc(row[1], "domain"))
                except ValueError:
                    continue
                if len(domains) >= limit:
                    break
        return domains

    def load_cached_feeds(self) -> None:
        """Load previously cached feed files from disk if available."""
        urlhaus_file = self.cache_dir / "urlhaus_recent.csv"
        if urlhaus_file.exists():
            self.ingest_urlhaus_csv(urlhaus_file.read_text(encoding="utf-8", errors="replace"))

        phishtank_file = self.cache_dir / "phishtank_online.json"
        if phishtank_file.exists():
            self.ingest_phishtank_json(phishtank_file.read_text(encoding="utf-8", errors="replace"))

        openphish_file = self.cache_dir / "openphish_feed.txt"
        if openphish_file.exists():
            self.ingest_openphish_txt(openphish_file.read_text(encoding="utf-8", errors="replace"))

        phishing_db_file = self.cache_dir / "phishing_domains_active.txt"
        if phishing_db_file.exists():
            self.ingest_domain_blocklist_txt(
                phishing_db_file.read_text(encoding="utf-8", errors="replace"),
                source="phishing_db",
                limit=50000,
            )

        feodo_file = self.cache_dir / "feodo_ipblocklist.txt"
        if feodo_file.exists():
            self.ingest_ip_blocklist_txt(
                feodo_file.read_text(encoding="utf-8", errors="replace"),
                source="feodo",
            )

    def refresh_remote_feeds(self, timeout_seconds: float = 8.0) -> dict[str, int]:
        """Fetch live OpenPhish, URLhaus, and PhishTank feeds, caching locally with resilient error handling."""
        with httpx.Client(timeout=timeout_seconds, follow_redirects=True) as client:
            for name, url, filename, parser in [
                ("openphish", OPENPHISH_FEED_URL, "openphish_feed.txt", self.ingest_openphish_txt),
                ("urlhaus", URLHAUS_RECENT_URL, "urlhaus_recent.csv", self.ingest_urlhaus_csv),
                ("phishtank", PHISHTANK_ONLINE_URL, "phishtank_online.json", self.ingest_phishtank_json),
            ]:
                try:
                    resp = client.get(url)
                    resp.raise_for_status()
                    (self.cache_dir / filename).write_text(resp.text, encoding="utf-8")
                    parser(resp.text)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Could not refresh %s feed (%s); using cached data if available.", name, exc)
        return dict(self.stats)

    def lookup(self, canonical_or_hash: str) -> list[dict[str, Any]]:
        """Look up external feed matches by canonical observable or SHA-256 hash."""
        return list(self._index.get(canonical_or_hash.lower(), []))
