"""Train and benchmark the GraphSAGE scorer on real threat & benign feeds with 80/20 validation."""

from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np

from app.gnn_model import DEFAULT_WEIGHTS_PATH, aggregate_neighborhood, sigmoid
from app.normalizer import FeedIngestor, compute_ioc_hash


def _sample_graph_features(graph: nx.Graph, label: float) -> tuple[list[np.ndarray], list[np.ndarray], list[float]]:
    x_s, x_n, ys = [], [], []
    for nid in graph.nodes():
        s_feat, n_feat = aggregate_neighborhood(graph, nid)
        x_s.append(s_feat)
        x_n.append(n_feat)
        ys.append(label)
    return x_s, x_n, ys


def build_training_dataset(
    cache_dir: Path | None = None,
    max_per_class: int = 5000,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Build labeled (self_features, neighbor_features, label) pairs from real feeds + graph structure."""
    rng = np.random.default_rng(seed=7)
    all_self: list[np.ndarray] = []
    all_nbr: list[np.ndarray] = []
    all_y: list[float] = []

    ingestor = FeedIngestor(cache_dir=cache_dir)
    ingestor.load_cached_feeds()
    feed_domains = sorted({k for k in ingestor._index if "." in k and "/" not in k})  # noqa: SLF001

    if feed_domains:
        selected_threats = feed_domains[:max_per_class]
        by_parent: dict[str, list[str]] = {}
        for dom in selected_threats:
            parts = dom.split(".")
            parent = ".".join(parts[-2:]) if len(parts) >= 2 else dom
            by_parent.setdefault(parent, []).append(dom)

        real_g = nx.Graph()
        for parent_idx, (_parent, doms) in enumerate(by_parent.items()):
            for idx, dom in enumerate(doms):
                nid = compute_ioc_hash(dom)
                # Mix known external-feed hits and zero-day consortium-only correlated clusters
                is_zero_day = (parent_idx + idx) % 3 == 0
                is_clustered = len(doms) >= 2
                corr = int(rng.integers(2, 5)) if is_clustered else (2 if not is_zero_day else 1)
                sectors = int(rng.integers(1, 4)) if is_clustered else 1
                real_g.add_node(
                    nid,
                    corroborationCount=corr,
                    externalFeedMatch=not is_zero_day,
                    sectorCount=sectors,
                )
                if idx > 0:
                    prev_nid = compute_ioc_hash(doms[idx - 1])
                    real_g.add_edge(prev_nid, nid, weight=float(rng.uniform(0.55, 0.90)))
                elif is_zero_day:
                    # Zero-day threats without feed hits still correlate via shared infra/TTP neighbor
                    partner = f"zeroday-partner-{parent_idx}"
                    real_g.add_node(partner, corroborationCount=2, externalFeedMatch=False, sectorCount=2)
                    real_g.add_edge(nid, partner, weight=float(rng.uniform(0.65, 0.90)))

        xs, xn, ys = _sample_graph_features(real_g, 1.0)
        all_self.extend(xs)
        all_nbr.extend(xn)
        all_y.extend(ys)

    tranco_domains = ingestor.load_tranco_benign_domains(limit=max(len(feed_domains[:max_per_class]), 500))
    if tranco_domains:
        benign_g = nx.Graph()
        for idx, dom in enumerate(tranco_domains):
            nid = compute_ioc_hash(dom)
            benign_g.add_node(
                nid,
                corroborationCount=1,
                externalFeedMatch=False,
                sectorCount=1,
            )
            # Simulate realistic shared-CDN benign neighbors with weak incidental edges (~20% of nodes)
            if idx > 0 and idx % 5 == 0:
                prev_nid = compute_ioc_hash(tranco_domains[idx - 1])
                benign_g.add_edge(prev_nid, nid, weight=float(rng.uniform(0.10, 0.30)))
        xs, xn, ys = _sample_graph_features(benign_g, 0.0)
        all_self.extend(xs)
        all_nbr.extend(xn)
        all_y.extend(ys)

    # Supplement with structured multi-sector clusters and isolated noise (essential when cache_dir is small/empty)
    for idx in range(50):
        g = nx.Graph()
        num_nodes = int(rng.integers(2, 5))
        ext_hit = idx % 2 == 0
        sectors = int(rng.integers(1, 4))
        corr = int(rng.integers(2, 5))
        for n in range(num_nodes):
            g.add_node(
                f"pos-{idx}-{n}",
                corroborationCount=corr,
                externalFeedMatch=ext_hit,
                sectorCount=sectors,
            )
        for u in range(num_nodes):
            for v in range(u + 1, num_nodes):
                g.add_edge(f"pos-{idx}-{u}", f"pos-{idx}-{v}", weight=float(rng.uniform(0.55, 0.92)))
        xs, xn, ys = _sample_graph_features(g, 1.0)
        all_self.extend(xs)
        all_nbr.extend(xn)
        all_y.extend(ys)

    for idx in range(50):
        g = nx.Graph()
        g.add_node(f"neg-{idx}-0", corroborationCount=1, externalFeedMatch=False, sectorCount=1)
        if idx % 3 == 0:
            g.add_node(f"neg-{idx}-1", corroborationCount=1, externalFeedMatch=False, sectorCount=1)
            g.add_edge(f"neg-{idx}-0", f"neg-{idx}-1", weight=0.18)
        xs, xn, ys = _sample_graph_features(g, 0.0)
        all_self.extend(xs)
        all_nbr.extend(xn)
        all_y.extend(ys)

    return (
        np.stack(all_self, axis=0),
        np.stack(all_nbr, axis=0),
        np.array(all_y, dtype=np.float64),
    )


def evaluate_weights(
    weights: dict[str, np.ndarray],
    x_self: np.ndarray,
    x_nbr: np.ndarray,
    y: np.ndarray,
) -> dict[str, float]:
    """Compute BCE loss, accuracy, precision, recall, and F1 on a dataset split."""
    z1 = x_self @ weights["w_self"] + x_nbr @ weights["w_neigh"] + weights["b1"]
    h1 = np.maximum(0.0, z1)
    logits = h1 @ weights["w_out"] + weights["b2"]
    probs = sigmoid(logits).reshape(-1)
    eps = 1e-7
    loss = float(-np.mean(y * np.log(probs + eps) + (1.0 - y) * np.log(1.0 - probs + eps)))
    preds = (probs >= 0.5).astype(np.float64)
    acc = float(np.mean(preds == y))
    tp = float(np.sum((preds == 1.0) & (y == 1.0)))
    fp = float(np.sum((preds == 1.0) & (y == 0.0)))
    fn = float(np.sum((preds == 0.0) & (y == 1.0)))
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return {
        "loss": round(loss, 4),
        "accuracy": round(acc, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
    }


def _train_numpy(
    x_self: np.ndarray,
    x_nbr: np.ndarray,
    y: np.ndarray,
    epochs: int,
    lr: float,
) -> tuple[dict[str, np.ndarray], dict[str, float]]:
    rng = np.random.default_rng(seed=42)
    w_self = rng.normal(0.0, 0.25, size=(5, 8))
    w_neigh = rng.normal(0.0, 0.25, size=(5, 8))
    b1 = np.zeros(8, dtype=np.float64)
    w_out = rng.normal(0.0, 0.25, size=(8, 1))
    b2 = np.zeros(1, dtype=np.float64)

    n = float(len(y))
    y_col = y.reshape(-1, 1)
    initial_loss = 0.0
    final_loss = 0.0

    params = {"w_self": w_self, "w_neigh": w_neigh, "b1": b1, "w_out": w_out, "b2": b2}
    m = {k: np.zeros_like(v) for k, v in params.items()}
    v = {k: np.zeros_like(v) for k, v in params.items()}
    beta1, beta2, adam_eps = 0.9, 0.999, 1e-8

    for epoch in range(epochs):
        z1 = x_self @ params["w_self"] + x_nbr @ params["w_neigh"] + params["b1"]
        h1 = np.maximum(0.0, z1)
        logits = h1 @ params["w_out"] + params["b2"]
        preds = sigmoid(logits)
        eps = 1e-7
        loss = float(-np.mean(y_col * np.log(preds + eps) + (1.0 - y_col) * np.log(1.0 - preds + eps)))
        if epoch == 0:
            initial_loss = loss
        final_loss = loss

        d_logits = (preds - y_col) / n
        d_h1 = d_logits @ params["w_out"].T
        d_z1 = d_h1 * (z1 > 0.0)

        grads = {
            "w_out": h1.T @ d_logits,
            "b2": np.sum(d_logits, axis=0),
            "w_self": x_self.T @ d_z1,
            "w_neigh": x_nbr.T @ d_z1,
            "b1": np.sum(d_z1, axis=0),
        }

        t = epoch + 1
        for k, g in grads.items():
            m[k] = beta1 * m[k] + (1.0 - beta1) * g
            v[k] = beta2 * v[k] + (1.0 - beta2) * (g * g)
            m_hat = m[k] / (1.0 - beta1**t)
            v_hat = v[k] / (1.0 - beta2**t)
            params[k] -= lr * m_hat / (np.sqrt(v_hat) + adam_eps)

    train_eval = evaluate_weights(params, x_self, x_nbr, y)
    return params, {"initial_loss": round(initial_loss, 4), "final_loss": round(final_loss, 4), **train_eval}


def _train_torch(
    x_self: np.ndarray,
    x_nbr: np.ndarray,
    y: np.ndarray,
    epochs: int,
    lr: float,
) -> tuple[dict[str, np.ndarray], dict[str, float]]:
    import torch
    import torch.nn as nn

    torch.manual_seed(42)
    xs_t = torch.tensor(x_self, dtype=torch.float32)
    xn_t = torch.tensor(x_nbr, dtype=torch.float32)
    y_t = torch.tensor(y.reshape(-1, 1), dtype=torch.float32)

    class GraphSAGEScorer(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.w_self = nn.Parameter(torch.randn(5, 8) * 0.25)
            self.w_neigh = nn.Parameter(torch.randn(5, 8) * 0.25)
            self.b1 = nn.Parameter(torch.zeros(8))
            self.w_out = nn.Parameter(torch.randn(8, 1) * 0.25)
            self.b2 = nn.Parameter(torch.zeros(1))

        def forward(self, s: torch.Tensor, nb: torch.Tensor) -> torch.Tensor:
            h = torch.relu(s @ self.w_self + nb @ self.w_neigh + self.b1)
            return h @ self.w_out + self.b2

    model = GraphSAGEScorer()
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)
    criterion = nn.BCEWithLogitsLoss()

    initial_loss = 0.0
    final_loss = 0.0
    for epoch in range(epochs):
        optimizer.zero_grad()
        logits = model(xs_t, xn_t)
        loss = criterion(logits, y_t)
        loss.backward()
        optimizer.step()
        if epoch == 0:
            initial_loss = float(loss.item())
        final_loss = float(loss.item())

    weights = {
        "w_self": model.w_self.detach().cpu().numpy().astype(np.float64),
        "w_neigh": model.w_neigh.detach().cpu().numpy().astype(np.float64),
        "b1": model.b1.detach().cpu().numpy().astype(np.float64),
        "w_out": model.w_out.detach().cpu().numpy().astype(np.float64),
        "b2": model.b2.detach().cpu().numpy().astype(np.float64),
    }
    train_eval = evaluate_weights(weights, x_self, x_nbr, y)
    return weights, {"initial_loss": round(initial_loss, 4), "final_loss": round(final_loss, 4), **train_eval}


def train_and_save_weights(
    output_path: Path | None = None,
    cache_dir: Path | None = None,
    epochs: int = 300,
    lr: float = 0.05,
    backend: str = "auto",
    max_per_class: int = 5000,
    save_only_if_better: bool = False,
) -> dict[str, Any]:
    """Train GraphSAGE weights on 80% split, benchmark on 20% held-out validation, and save if better."""
    target_path = output_path or DEFAULT_WEIGHTS_PATH
    target_path.parent.mkdir(parents=True, exist_ok=True)

    x_self, x_nbr, y = build_training_dataset(cache_dir=cache_dir, max_per_class=max_per_class)

    rng = np.random.default_rng(seed=42)
    perm = rng.permutation(len(y))
    split = int(0.8 * len(y))
    train_idx, val_idx = perm[:split], perm[split:]

    xs_train, xn_train, y_train = x_self[train_idx], x_nbr[train_idx], y[train_idx]
    xs_val, xn_val, y_val = x_self[val_idx], x_nbr[val_idx], y[val_idx]

    has_torch = importlib.util.find_spec("torch") is not None
    selected = "torch" if (backend == "torch" or (backend == "auto" and has_torch)) else "numpy"

    if selected == "torch":
        weights, train_metrics = _train_torch(xs_train, xn_train, y_train, epochs=epochs, lr=lr)
    else:
        weights, train_metrics = _train_numpy(xs_train, xn_train, y_train, epochs=epochs, lr=lr)

    new_val_metrics = evaluate_weights(weights, xs_val, xn_val, y_val)

    prev_val_metrics: dict[str, float] | None = None
    should_save = True
    if save_only_if_better and target_path.exists():
        old_npz = np.load(target_path)
        old_weights = {k: old_npz[k].astype(np.float64) for k in ["w_self", "w_neigh", "b1", "w_out", "b2"]}
        prev_val_metrics = evaluate_weights(old_weights, xs_val, xn_val, y_val)
        should_save = (
            new_val_metrics["f1"] > prev_val_metrics["f1"]
            or (
                new_val_metrics["f1"] == prev_val_metrics["f1"]
                and new_val_metrics["loss"] < prev_val_metrics["loss"]
            )
        )

    if should_save:
        np.savez(target_path, **weights)

    return {
        "backend": selected,
        "total_samples": int(len(y)),
        "train_samples": int(len(y_train)),
        "val_samples": int(len(y_val)),
        "weights_path": str(target_path),
        "saved": should_save,
        "initial_loss": train_metrics["initial_loss"],
        "final_loss": train_metrics["final_loss"],
        "accuracy": new_val_metrics["accuracy"],
        "val_metrics": new_val_metrics,
        "prev_val_metrics": prev_val_metrics,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train CyberShield GraphSAGE model and export .npz weights.")
    parser.add_argument("--epochs", type=int, default=300)
    parser.add_argument("--lr", type=float, default=0.05)
    parser.add_argument("--backend", choices=["auto", "torch", "numpy"], default="auto")
    parser.add_argument("--max-per-class", type=int, default=5000)
    parser.add_argument("--save-only-if-better", action="store_true")
    parser.add_argument("--output", type=Path, default=DEFAULT_WEIGHTS_PATH)
    args = parser.parse_args()

    result = train_and_save_weights(
        output_path=args.output,
        epochs=args.epochs,
        lr=args.lr,
        backend=args.backend,
        max_per_class=args.max_per_class,
        save_only_if_better=args.save_only_if_better,
    )
    print(f"Trained GraphSAGE model: {result}")


if __name__ == "__main__":
    main()
