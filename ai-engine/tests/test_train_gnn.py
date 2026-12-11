from pathlib import Path

from app.correlator import ThreatCorrelator
from app.gnn_model import ExperimentalGNN
from app.normalizer import FeedIngestor
from app.train_gnn import build_training_dataset, train_and_save_weights


class TestGnnTraining:
    def test_training_produces_weights_and_separates_campaigns_from_noise(self, tmp_path: Path) -> None:
        weights_path = tmp_path / "graphsage_weights.npz"
        metrics = train_and_save_weights(output_path=weights_path, epochs=150, backend="numpy")

        assert weights_path.exists()
        assert metrics["final_loss"] < metrics["initial_loss"]
        assert metrics["accuracy"] >= 0.90

        gnn = ExperimentalGNN(weights_path=weights_path)
        assert gnn.weights_loaded is True

        correlator = ThreatCorrelator(feed_ingestor=FeedIngestor(cache_dir=tmp_path), gnn=gnn)
        isolated = correlator.correlate(
            {
                "rawValue": "single-isolated-domain.org",
                "iocType": "domain",
                "category": "other",
                "timestamp": "2026-12-11T03:00:00Z",
            }
        )
        c1 = correlator.correlate(
            {
                "rawValue": "ceylon-bank-verify.com",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "banking",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T03:05:00Z",
                "ip": "198.51.100.88",
                "asn": "AS64512",
                "tlsCertFingerprint": "fp-999",
            }
        )
        c2 = correlator.correlate(
            {
                "rawValue": "ceylon-bank-login.net",
                "iocType": "domain",
                "category": "phishing",
                "targetSector": "telecom",
                "mitreTechniques": ["T1566"],
                "timestamp": "2026-12-11T03:06:00Z",
                "ip": "198.51.100.88",
                "asn": "AS64512",
                "tlsCertFingerprint": "fp-999",
            }
        )

        assert c2["campaign"]["gnnExperimentalScore"] > isolated["campaign"]["gnnExperimentalScore"]
        assert c2["campaign"]["gnnExperimentalScore"] >= 65.0

    def test_build_training_dataset_ingests_optional_feeds(self, tmp_path: Path) -> None:
        urlhaus = tmp_path / "urlhaus_recent.csv"
        urlhaus.write_text(
            '"1","2026-12-10","http://bad-malware.example/bin","online","malware","exe","elf","ref","u"\n',
            encoding="utf-8",
        )
        x_self, x_nbr, labels = build_training_dataset(cache_dir=tmp_path)
        assert x_self.shape[1] == 5
        assert x_nbr.shape[1] == 5
        assert len(labels) >= 20
        assert set(labels.tolist()).issubset({0.0, 1.0})
