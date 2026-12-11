import json
from pathlib import Path

import jsonschema
import pytest

from app.normalizer import (
    FeedIngestor,
    canonicalize_ioc,
    compute_ioc_hash,
    defang_ioc,
    normalize_ioc_payload,
)

SCHEMAS_DIR = Path(__file__).resolve().parents[2] / "schemas"
IOC_SCHEMA = json.loads((SCHEMAS_DIR / "ioc.schema.json").read_text())


class TestCanonicalization:
    @pytest.mark.parametrize(
        "raw,ioc_type,expected",
        [
            ("http://Example.com/", "domain", "example.com"),
            ("https://www.Example.COM/login", "domain", "example.com"),
            ("hxxps://Evil-Bank[.]com/", "domain", "evil-bank.com"),
            ("http://Example.com/", "url", "example.com"),
            ("hxxps://Evil[.]com/Phish/Login.php?id=1", "url", "evil.com/Phish/Login.php?id=1"),
            ("192[.]0[.]2[.]45", "ip", "192.0.2.45"),
            ("  2001:0db8:0000:0000:0000:0000:0000:0001  ", "ip", "2001:db8::1"),
            ("  ABCDEF0123456789ABCDEF0123456789  ", "file_hash", "abcdef0123456789abcdef0123456789"),
            ("  as64512 ", "asn", "AS64512"),
        ],
    )
    def test_canonicalize_ioc_normalizes_variants(self, raw: str, ioc_type: str, expected: str) -> None:
        assert canonicalize_ioc(raw, ioc_type) == expected

    def test_same_domain_variants_produce_identical_hash(self) -> None:
        h1 = compute_ioc_hash(canonicalize_ioc("http://Example.com/", "domain"))
        h2 = compute_ioc_hash(canonicalize_ioc("https://example.com", "domain"))
        h3 = compute_ioc_hash(canonicalize_ioc("example.com/", "domain"))
        assert h1 == h2 == h3
        assert len(h1) == 64

    def test_invalid_ip_raises_value_error(self) -> None:
        with pytest.raises(ValueError):
            canonicalize_ioc("999.999.1.1", "ip")

    def test_invalid_file_hash_and_asn_raise_value_error(self) -> None:
        with pytest.raises(ValueError):
            canonicalize_ioc("not-a-valid-hash", "file_hash")
        with pytest.raises(ValueError):
            canonicalize_ioc("ASN-BAD", "asn")

    def test_empty_ioc_raises_value_error(self) -> None:
        with pytest.raises(ValueError):
            canonicalize_ioc("   ", "domain")

    def test_defang_ioc_sanitizes_domains_and_ips(self) -> None:
        assert defang_ioc("example-phish.com", "domain") == "example-phish[.]com"
        assert defang_ioc("198.51.100.10", "ip") == "198[.]51[.]100[.]10"
        assert defang_ioc("evil.com/login/auth", "url") == "evil[.]com/login/auth"
        assert defang_ioc("custom-token", "other") == "custom-token"

    def test_canonicalize_other_and_invalid_domain(self) -> None:
        assert canonicalize_ioc("  Custom-Pattern  ", "other") == "custom-pattern"
        with pytest.raises(ValueError):
            canonicalize_ioc("localhost", "domain")

    def test_normalize_ioc_payload_matches_schema(self) -> None:
        payload = normalize_ioc_payload(
            raw_value="hxxps://Example-Phishing[.]com/",
            ioc_type="domain",
            category="phishing",
            target_sector="banking",
            mitre_techniques=["T1566"],
            timestamp="2026-12-11T02:00:00Z",
        )
        jsonschema.validate(instance=payload, schema=IOC_SCHEMA)
        assert payload["canonicalValue"] == "example-phishing[.]com"
        assert payload["confidenceState"] == "unverified"


class TestFeedIngestor:
    def test_parse_urlhaus_and_phishtank_records_for_corroboration(self, tmp_path: Path) -> None:
        urlhaus_csv = (
            "# URLhaus test feed\n"
            '"101","2026-12-10 10:00:00","http://evil-phish.example/login","online","phishing","malware_download","elf,phish","https://urlhaus.abuse.ch/url/101/","abuse"\n'
        )
        phishtank_json = json.dumps(
            [
                {
                    "phish_id": "99901",
                    "url": "https://fake-bank-login.net/auth",
                    "verified": "yes",
                    "target": "Banking",
                }
            ]
        )
        ingestor = FeedIngestor(cache_dir=tmp_path)
        ingestor.ingest_urlhaus_csv(urlhaus_csv)
        ingestor.ingest_phishtank_json(phishtank_json)

        urlhaus_hits = ingestor.lookup("evil-phish.example")
        assert len(urlhaus_hits) >= 1
        assert urlhaus_hits[0]["source"] == "urlhaus"

        phishtank_hits = ingestor.lookup("fake-bank-login.net")
        assert len(phishtank_hits) >= 1
        assert phishtank_hits[0]["source"] == "phishtank"

        assert ingestor.lookup("benign-unknown-site.org") == []

    def test_parse_openphish_and_tranco_benign_baseline(self, tmp_path: Path) -> None:
        (tmp_path / "openphish_feed.txt").write_text(
            "https://evil-lure.workers.dev/login\n# comment\nhttps://fake-portal.vercel.app/\n",
            encoding="utf-8",
        )
        (tmp_path / "tranco_top1m.csv").write_text("1,google.com\n2,cloudflare.com\n", encoding="utf-8")

        ingestor = FeedIngestor(cache_dir=tmp_path)
        ingestor.load_cached_feeds()

        assert ingestor.stats["openphish"] == 2
        assert ingestor.lookup("evil-lure.workers.dev")[0]["source"] == "openphish"
        assert ingestor.load_tranco_benign_domains(limit=10) == ["google.com", "cloudflare.com"]

    def test_parse_domain_and_ip_blocklists(self, tmp_path: Path) -> None:
        (tmp_path / "phishing_domains_active.txt").write_text(
            "bad-phish-one.xyz\n# comment\nbad-phish-two.top\n",
            encoding="utf-8",
        )
        (tmp_path / "feodo_ipblocklist.txt").write_text(
            "# Feodo header\n162.243.103.246\n178.62.3.223\n",
            encoding="utf-8",
        )

        ingestor = FeedIngestor(cache_dir=tmp_path)
        ingestor.load_cached_feeds()

        assert ingestor.stats["phishing_db"] == 2
        assert ingestor.stats["feodo"] == 2
        assert ingestor.lookup("bad-phish-one.xyz")[0]["source"] == "phishing_db"
        assert ingestor.lookup("162.243.103.246")[0]["source"] == "feodo"

    def test_load_cached_urlhaus_phishtank_and_malformed_lines(self, tmp_path: Path) -> None:
        (tmp_path / "urlhaus_recent.csv").write_text(
            'short,row\n"1","2","not-a-domain","online","phishing","exe","tag","ref","u"\n'
            '"2","2026-12-10","https://cached-urlhaus.example/bin","online","malware","exe","elf","ref","u"\n',
            encoding="utf-8",
        )
        (tmp_path / "phishtank_online.json").write_text(
            json.dumps([{"url": ""}, {"url": "bad-host"}, {"phish_id": "2", "url": "https://cached-phish.example/"}]),
            encoding="utf-8",
        )
        (tmp_path / "openphish_feed.txt").write_text("bad-host\nhttps://cached-openphish.example/\n", encoding="utf-8")
        (tmp_path / "phishing_domains_active.txt").write_text("bad-host\nlimit-one.example\nlimit-two.example\n", encoding="utf-8")
        (tmp_path / "feodo_ipblocklist.txt").write_text("not-an-ip\n192.0.2.99\n", encoding="utf-8")
        (tmp_path / "tranco_top1m.csv").write_text("badrow\n1,bad-host\n2,valid-site.org\n3,second-site.org\n", encoding="utf-8")

        ingestor = FeedIngestor(cache_dir=tmp_path)
        ingestor.load_cached_feeds()
        assert ingestor.stats["urlhaus"] == 1
        assert ingestor.stats["phishtank"] == 1
        assert ingestor.ingest_phishtank_json("{}") == 0
        assert ingestor.ingest_domain_blocklist_txt("a.example\nb.example\n", source="custom", limit=1) == 1
        assert ingestor.load_tranco_benign_domains(limit=1) == ["valid-site.org"]

    def test_refresh_remote_feeds_handles_success_and_network_errors(self, tmp_path: Path, monkeypatch) -> None:
        import httpx

        class FakeResp:
            def __init__(self, text: str, status_code: int = 200) -> None:
                self.text = text
                self.status_code = status_code

            def raise_for_status(self) -> None:
                if self.status_code >= 400:
                    raise httpx.HTTPStatusError("err", request=None, response=None)  # type: ignore[arg-type]

        class FakeClient:
            def __init__(self, *args, **kwargs) -> None:
                pass

            def __enter__(self):
                return self

            def __exit__(self, *args) -> None:
                return None

            def get(self, url: str) -> FakeResp:
                if "openphish" in url:
                    return FakeResp("https://remote-phish.example/login\n")
                return FakeResp("error", status_code=503)

        monkeypatch.setattr(httpx, "Client", FakeClient)
        ingestor = FeedIngestor(cache_dir=tmp_path)
        stats = ingestor.refresh_remote_feeds()
        assert stats["openphish"] == 1
        assert ingestor.lookup("remote-phish.example")[0]["source"] == "openphish"
