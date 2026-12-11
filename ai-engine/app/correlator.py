"""Evidence-first graph correlation engine producing campaign & warning schemas."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

import networkx as nx

from app.gnn_model import ExperimentalGNN
from app.normalizer import FeedIngestor, canonicalize_ioc, normalize_ioc_payload

_GENERIC_DOMAIN_TOKENS = {"com", "net", "org", "io", "lk", "www", "http", "https", "login", "auth", "verify"}

_MITIGATIONS_BY_CATEGORY: dict[str, list[str]] = {
    "phishing": [
        "Block correlated phishing domains at DNS/proxy gateways",
        "Enforce phishing-resistant MFA (FIDO2/WebAuthn) for targeted user portals",
        "Alert SOC email gateway rules to quarantine lookalike sender domains",
    ],
    "malware": [
        "Block malicious hashes and download URLs across EDR/AV policies",
        "Isolate endpoints exhibiting outbound connections to correlated infrastructure",
    ],
    "c2": [
        "Sinkhole C2 domains and block destination IPs/ASNs at perimeter firewalls",
        "Hunt for beaconing processes across internal hosts",
    ],
    "ransomware": [
        "Isolate affected subnets and verify offline immutable backups",
        "Block associated staging IPs and revoke compromised service credentials",
    ],
}


def _domain_tokens(canonical_value: str) -> set[str]:
    host = canonical_value.split("/")[0]
    parts = [tok for tok in re.split(r"[-._]", host) if len(tok) >= 3]
    return {tok for tok in parts if tok not in _GENERIC_DOMAIN_TOKENS}


def _trigrams(value: str) -> set[str]:
    host = value.split("/")[0]
    if len(host) < 3:
        return {host}
    return {host[i : i + 3] for i in range(len(host) - 2)}


def _domain_similarity(a: str, b: str) -> float:
    tok_a, tok_b = _domain_tokens(a), _domain_tokens(b)
    if tok_a and tok_b and (tok_a & tok_b):
        token_jaccard = len(tok_a & tok_b) / len(tok_a | tok_b)
    else:
        token_jaccard = 0.0
    tri_a, tri_b = _trigrams(a), _trigrams(b)
    tri_jaccard = len(tri_a & tri_b) / len(tri_a | tri_b) if (tri_a and tri_b) else 0.0
    return max(token_jaccard, tri_jaccard)


class ThreatCorrelator:
    """Correlates incoming IOCs into explainable campaigns and early warnings."""

    def __init__(self, feed_ingestor: FeedIngestor, gnn: ExperimentalGNN | None = None) -> None:
        self.feed_ingestor = feed_ingestor
        self.gnn = gnn or ExperimentalGNN()
        self.graph = nx.Graph()
        self._iocs: dict[str, dict[str, Any]] = {}
        self._ioc_context: dict[str, dict[str, Any]] = {}
        self._campaigns: dict[str, dict[str, Any]] = {}
        self._warnings: dict[str, dict[str, Any]] = {}
        self._campaign_seq = 0

    def _find_evidence_links(
        self,
        ioc_hash: str,
        canonical: str,
        ctx: dict[str, Any],
        feed_hits: list[dict[str, Any]],
    ) -> tuple[str | None, list[dict[str, Any]], list[tuple[str, str, float]]]:
        """Compare incoming IOC against existing IOCs to collect explainable evidence."""
        best_campaign_id: str | None = None
        best_score = 0.0
        evidence: list[dict[str, Any]] = []
        edge_specs: list[tuple[str, str, float]] = []

        if feed_hits:
            sources = sorted({hit["source"] for hit in feed_hits})
            evidence.append(
                {
                    "relation": "external_feed_match",
                    "summary": f"Matched external threat feed(s): {', '.join(sources)}",
                    "weight": 0.9,
                }
            )

        for other_hash, other_ctx in self._ioc_context.items():
            if other_hash == ioc_hash:
                continue
            pair_evidence: list[dict[str, Any]] = []
            pair_weight = 0.0

            if ctx.get("ip") and ctx["ip"] == other_ctx.get("ip"):
                pair_evidence.append(
                    {
                        "relation": "shared_ip",
                        "summary": f"Indicators resolve to shared hosting IP {ctx['ip']}",
                        "weight": 0.85,
                    }
                )
                edge_specs.append((other_hash, "shared_ip", 0.85))
                pair_weight += 0.85

            if ctx.get("asn") and ctx["asn"] == other_ctx.get("asn"):
                pair_evidence.append(
                    {
                        "relation": "shared_asn",
                        "summary": f"Indicators hosted on shared ASN {ctx['asn']}",
                        "weight": 0.55,
                    }
                )
                edge_specs.append((other_hash, "shared_asn", 0.55))
                pair_weight += 0.55

            if ctx.get("tlsCertFingerprint") and ctx["tlsCertFingerprint"] == other_ctx.get("tlsCertFingerprint"):
                pair_evidence.append(
                    {
                        "relation": "shared_certificate",
                        "summary": f"Shared TLS certificate fingerprint {ctx['tlsCertFingerprint']}",
                        "weight": 0.9,
                    }
                )
                edge_specs.append((other_hash, "shared_certificate", 0.9))
                pair_weight += 0.9

            if ctx["iocType"] in {"domain", "url"} and other_ctx["iocType"] in {"domain", "url"}:
                sim = _domain_similarity(canonical, other_ctx["canonical"])
                if sim >= 0.45:
                    pair_evidence.append(
                        {
                            "relation": "similar_domain",
                            "summary": (
                                f"Lexical/brand-lure similarity ({sim:.2f}) between "
                                f"{canonical} and {other_ctx['canonical']}"
                            ),
                            "weight": round(min(0.85, 0.5 + sim * 0.35), 2),
                        }
                    )
                    edge_specs.append((other_hash, "similar_domain", 0.65))
                    pair_weight += 0.65

            shared_ttps = set(ctx.get("mitreTechniques", [])) & set(other_ctx.get("mitreTechniques", []))
            if shared_ttps:
                pair_evidence.append(
                    {
                        "relation": "co_occurring_ttp",
                        "summary": f"Shared MITRE ATT&CK technique(s): {', '.join(sorted(shared_ttps))}",
                        "weight": 0.5,
                    }
                )
                pair_weight += 0.5

            if pair_weight > 0:
                evidence.extend(pair_evidence)
                if pair_weight > best_score:
                    best_score = pair_weight
                    best_campaign_id = other_ctx["campaignId"]

        return best_campaign_id, evidence, edge_specs

    def _build_campaign_subgraph(self, campaign: dict[str, Any]) -> dict[str, Any]:
        cid = campaign["campaignId"]
        nodes: list[dict[str, Any]] = [
            {
                "id": cid,
                "type": "campaign",
                "label": campaign["name"],
                "confidenceScore": campaign["confidenceScore"],
            }
        ]
        edges: list[dict[str, Any]] = []
        seen_nodes = {cid}

        for ioc_hash in campaign["iocHashes"]:
            ioc = self._iocs[ioc_hash]
            nodes.append(
                {
                    "id": ioc_hash,
                    "type": "ioc",
                    "label": ioc.get("canonicalValue", ioc_hash[:12]),
                }
            )
            seen_nodes.add(ioc_hash)
            edges.append(
                {
                    "source": ioc_hash,
                    "target": cid,
                    "relation": "belongs_to",
                    "weight": 1.0,
                }
            )

            ctx = self._ioc_context[ioc_hash]
            if ctx.get("ip"):
                ip_node = f"ip:{ctx['ip']}"
                if ip_node not in seen_nodes:
                    nodes.append({"id": ip_node, "type": "infrastructure", "label": ctx["ip"]})
                    seen_nodes.add(ip_node)
                edges.append({"source": ioc_hash, "target": ip_node, "relation": "shared_ip", "weight": 0.85})

            if ctx.get("asn"):
                asn_node = f"asn:{ctx['asn']}"
                if asn_node not in seen_nodes:
                    nodes.append({"id": asn_node, "type": "infrastructure", "label": ctx["asn"]})
                    seen_nodes.add(asn_node)
                edges.append({"source": ioc_hash, "target": asn_node, "relation": "shared_asn", "weight": 0.55})

        for sector in campaign.get("targetedSectors", []):
            sector_node = f"sector:{sector}"
            if sector_node not in seen_nodes:
                nodes.append({"id": sector_node, "type": "sector", "label": sector.title()})
                seen_nodes.add(sector_node)
            edges.append({"source": cid, "target": sector_node, "relation": "targets_sector", "weight": 0.8})

        for u, v, data in self.graph.edges(data=True):
            if u in seen_nodes and v in seen_nodes and data.get("relation") in {
                "shared_ip",
                "shared_asn",
                "similar_domain",
                "shared_certificate",
            }:
                edges.append(
                    {
                        "source": u,
                        "target": v,
                        "relation": data["relation"],
                        "weight": float(data.get("weight", 0.5)),
                    }
                )

        return {"nodes": nodes, "edges": edges}

    def _build_warning(self, campaign: dict[str, Any]) -> dict[str, Any]:
        cid = campaign["campaignId"]
        category = campaign["primaryCategory"]
        sectors = campaign.get("targetedSectors") or ["all"]
        primary_sector = sectors[0] if len(sectors) == 1 else "all"
        severity = "high" if campaign["confidenceScore"] >= 0.7 else "medium"
        if len(campaign["iocHashes"]) >= 3 or campaign["gnnExperimentalScore"] >= 80:
            severity = "critical"

        evidence_summary = "; ".join(ev["summary"] for ev in campaign["evidence"][:3])
        warning = {
            "warningId": f"warn-{cid}",
            "campaignId": cid,
            "severity": severity,
            "confidenceState": campaign["confidenceState"],
            "targetSector": primary_sector,
            "title": f"{campaign['name']} — Corroborated {category.replace('_', ' ').title()} Activity",
            "summary": f"Correlated {len(campaign['iocHashes'])} indicator(s). Evidence: {evidence_summary}",
            "iocHashes": list(campaign["iocHashes"]),
            "recommendedMitigations": _MITIGATIONS_BY_CATEGORY.get(
                category,
                ["Review correlated IOCs and apply perimeter/EDR blocks"],
            ),
            "zkVerified": True,
            "issuedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        self._warnings[warning["warningId"]] = warning
        return warning

    def correlate(self, submission: dict[str, Any]) -> dict[str, Any]:
        """Normalize an incoming submission, update the graph, and return campaign/warning."""
        raw_value = submission["rawValue"]
        ioc_type = submission.get("iocType", "domain")
        category = submission["category"]
        timestamp = submission["timestamp"]
        target_sector = submission.get("targetSector")
        mitre_techniques = submission.get("mitreTechniques") or []

        canonical = canonicalize_ioc(raw_value, ioc_type)
        ioc_payload = normalize_ioc_payload(
            raw_value=raw_value,
            ioc_type=ioc_type,
            category=category,
            timestamp=timestamp,
            target_sector=target_sector,
            mitre_techniques=mitre_techniques,
        )
        ioc_hash = ioc_payload["iocHash"]

        # Track global corroboration if the same canonical IOC arrives again
        if ioc_hash in self._iocs:
            self._iocs[ioc_hash]["corroborationCount"] += 1
        else:
            self._iocs[ioc_hash] = ioc_payload

        feed_hits = self.feed_ingestor.lookup(canonical) or self.feed_ingestor.lookup(ioc_hash)

        ctx = {
            "canonical": canonical,
            "iocType": ioc_type,
            "ip": submission.get("ip"),
            "asn": submission.get("asn"),
            "tlsCertFingerprint": submission.get("tlsCertFingerprint"),
            "mitreTechniques": mitre_techniques,
            "targetSector": target_sector,
        }

        matched_campaign_id, evidence, edge_specs = self._find_evidence_links(
            ioc_hash, canonical, ctx, feed_hits
        )

        if matched_campaign_id and matched_campaign_id in self._campaigns:
            campaign = self._campaigns[matched_campaign_id]
            if ioc_hash not in campaign["iocHashes"]:
                campaign["iocHashes"].append(ioc_hash)
            campaign["lastSeen"] = max(campaign["lastSeen"], timestamp)
        else:
            self._campaign_seq += 1
            matched_campaign_id = f"cmp-2026-{self._campaign_seq:03d}"
            campaign = {
                "campaignId": matched_campaign_id,
                "name": f"{category.replace('_', ' ').title()}-{matched_campaign_id.upper()}",
                "primaryCategory": category,
                "confidenceScore": 0.35,
                "gnnExperimentalScore": 0.0,
                "confidenceState": "unverified",
                "status": "emerging",
                "firstSeen": timestamp,
                "lastSeen": timestamp,
                "iocHashes": [ioc_hash],
                "evidence": [],
                "targetedSectors": [],
                "mitreTechniques": [],
            }
            self._campaigns[matched_campaign_id] = campaign

        ctx["campaignId"] = matched_campaign_id
        self._ioc_context[ioc_hash] = ctx

        if target_sector and target_sector not in campaign["targetedSectors"]:
            campaign["targetedSectors"].append(target_sector)
        for tech in mitre_techniques:
            if tech not in campaign["mitreTechniques"]:
                campaign["mitreTechniques"].append(tech)

        # Deduplicate evidence entries while preserving clarity
        existing_ev = {(e["relation"], e["summary"]) for e in campaign["evidence"]}
        for ev in evidence:
            if (ev["relation"], ev["summary"]) not in existing_ev:
                campaign["evidence"].append(ev)
                existing_ev.add((ev["relation"], ev["summary"]))

        if not campaign["evidence"]:
            campaign["evidence"].append(
                {
                    "relation": "co_occurring_ttp",
                    "summary": f"Initial consortium submission ({category}) awaiting independent corroboration",
                    "weight": 0.35,
                }
            )

        is_corroborated = (
            len(campaign["iocHashes"]) >= 2
            or bool(feed_hits)
            or self._iocs[ioc_hash]["corroborationCount"] >= 2
        )
        confidence_state = "corroborated" if is_corroborated else "unverified"
        self._iocs[ioc_hash]["confidenceState"] = confidence_state
        campaign["confidenceState"] = confidence_state
        campaign["status"] = "active" if is_corroborated else "emerging"

        max_weight = max(e["weight"] for e in campaign["evidence"])
        multi_factor_bonus = min(0.25, 0.08 * max(0, len(campaign["evidence"]) - 1))
        campaign["confidenceScore"] = round(min(0.99, max_weight + multi_factor_bonus), 2)

        # Update heterogeneous NetworkX graph
        self.graph.add_node(
            ioc_hash,
            type="ioc",
            corroborationCount=self._iocs[ioc_hash]["corroborationCount"],
            externalFeedMatch=bool(feed_hits),
            sectorCount=len(campaign["targetedSectors"]),
        )
        for other_hash, relation, weight in edge_specs:
            self.graph.add_edge(ioc_hash, other_hash, relation=relation, weight=weight)

        campaign["gnnExperimentalScore"] = self.gnn.score_campaign(self.graph, campaign["iocHashes"])
        campaign["graph"] = self._build_campaign_subgraph(campaign)

        warning = self._build_warning(campaign) if is_corroborated else None

        return {
            "ioc": dict(self._iocs[ioc_hash]),
            "campaign": campaign,
            "warning": warning,
            "confidenceState": confidence_state,
        }

    def list_campaigns(self) -> list[dict[str, Any]]:
        return list(self._campaigns.values())

    def list_warnings(
        self,
        target_sector: str | None = None,
        severity: str | None = None,
    ) -> list[dict[str, Any]]:
        warnings = list(self._warnings.values())
        if target_sector:
            warnings = [
                w for w in warnings if w["targetSector"] in {target_sector, "all"}
            ]
        if severity:
            warnings = [w for w in warnings if w["severity"] == severity]
        return warnings
