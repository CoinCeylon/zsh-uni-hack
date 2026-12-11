import sys
from pathlib import Path

import networkx as nx

from app.correlator import ThreatCorrelator
from app.gnn_model import ExperimentalGNN
from app.normalizer import FeedIngestor
from app.train_gnn import build_training_dataset, main as train_main, train_and_save_weights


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

    def test_torch_training_save_only_if_better_and_cli_main(self, tmp_path: Path, monkeypatch) -> None:
        weights_path = tmp_path / "torch_weights.npz"
        res_torch = train_and_save_weights(
            output_path=weights_path,
            cache_dir=tmp_path,
            epochs=80,
            backend="torch",
            max_per_class=50,
            save_only_if_better=True,
        )
        assert res_torch["backend"] == "torch"
        assert res_torch["saved"] is True

        # Re-run with 1 epoch and save_only_if_better=True so worse model is not saved
        res_worse = train_and_save_weights(
            output_path=weights_path,
            cache_dir=tmp_path,
            epochs=1,
            lr=0.0001,
            backend="numpy",
            max_per_class=50,
            save_only_if_better=True,
        )
        assert res_worse["saved"] is False
        assert res_worse["prev_val_metrics"] is not None

        cli_out = tmp_path / "cli_weights.npz"
        monkeypatch.setattr(
            sys,
            "argv",
            ["train_gnn", "--backend", "numpy", "--epochs", "20", "--max-per-class", "50", "--output", str(cli_out)],
        )
        train_main()
        assert cli_out.exists()

    def test_gnn_fallback_initialization_empty_and_numpy_scoring(self, tmp_path: Path) -> None:
        untrained = ExperimentalGNN(weights_path=tmp_path / "missing.npz")
        assert untrained.weights_loaded is False

        g = nx.Graph()
        g.add_node("n1", corroborationCount=2, externalFeedMatch=True, sectorCount=2)
        g.add_node("n2", corroborationCount=1, externalFeedMatch=False, sectorCount=1)
        g.add_edge("n1", "n2", weight=0.7)

        assert untrained.score_campaign(g, []) == 0.0
        assert untrained.score_campaign(g, ["nonexistent"]) == 0.0
        score = untrained._score_with_numpy(g, ["n1", "n2"])  # noqa: SLF001
        assert 0.0 <= score <= 100.0
