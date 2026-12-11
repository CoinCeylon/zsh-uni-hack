"""Experimental GraphSAGE scorer loading trained weights from disk (.npz)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np

DEFAULT_WEIGHTS_PATH = Path(__file__).resolve().parents[1] / "models" / "graphsage_weights.npz"


def sigmoid(x: np.ndarray | float) -> np.ndarray | float:
    """Numerically stable sigmoid activation."""
    return 1.0 / (1.0 + np.exp(-np.clip(x, -20.0, 20.0)))


def extract_node_features(graph: nx.Graph, node_id: str) -> np.ndarray:
    """Extract the 5-dim feature vector used by GraphSAGE training and inference."""
    attrs: dict[str, Any] = graph.nodes[node_id]
    degree = float(graph.degree(node_id))
    weights = [float(graph[node_id][nbr].get("weight", 0.5)) for nbr in graph.neighbors(node_id)]
    avg_weight = float(np.mean(weights)) if weights else 0.0
    corroboration = float(attrs.get("corroborationCount", 1))
    external_hit = 1.0 if attrs.get("externalFeedMatch") else 0.0
    sector_count = float(attrs.get("sectorCount", 1))
    return np.array(
        [
            min(degree / 5.0, 1.0),
            avg_weight,
            min(corroboration / 4.0, 1.0),
            external_hit,
            min(sector_count / 3.0, 1.0),
        ],
        dtype=np.float64,
    )


def aggregate_neighborhood(graph: nx.Graph, node_id: str) -> tuple[np.ndarray, np.ndarray]:
    """Compute (self_features, mean_neighbor_features) for GraphSAGE."""
    self_feat = extract_node_features(graph, node_id)
    neighbors = list(graph.neighbors(node_id))
    if neighbors:
        nbr_feats = np.stack([extract_node_features(graph, nb) for nb in neighbors], axis=0)
        agg = np.mean(nbr_feats, axis=0)
    else:
        agg = np.zeros_like(self_feat)
    return self_feat, agg


class ExperimentalGNN:
    """Computes experimental campaign severity scores via GraphSAGE message passing."""

    def __init__(self, weights_path: Path | None = None) -> None:
        has_torch = importlib.util.find_spec("torch") is not None
        has_pyg = importlib.util.find_spec("torch_geometric") is not None
        self.backend_name = (
            "pytorch_geometric" if (has_torch and has_pyg) else "numpy_graphsage"
        )
        self.weights_path = weights_path or DEFAULT_WEIGHTS_PATH
        self.weights_loaded = False

        if self.weights_path.exists():
            data = np.load(self.weights_path)
            self._w_self = data["w_self"].astype(np.float64)
            self._w_neigh = data["w_neigh"].astype(np.float64)
            self._b1 = data["b1"].astype(np.float64)
            self._w_out = data["w_out"].astype(np.float64)
            self._b2 = data["b2"].astype(np.float64)
            self.weights_loaded = True
        else:
            # Untrained fallback initialization when graphsage_weights.npz has not been generated yet.
            rng = np.random.default_rng(seed=42)
            self._w_self = rng.normal(0.35, 0.15, size=(5, 8))
            self._w_neigh = rng.normal(0.35, 0.15, size=(5, 8))
            self._b1 = np.zeros(8, dtype=np.float64)
            self._w_out = rng.normal(0.45, 0.15, size=(8, 1))
            self._b2 = np.zeros(1, dtype=np.float64)

    def score_campaign(self, graph: nx.Graph, ioc_node_ids: list[str]) -> float:
        """Run GraphSAGE neighborhood aggregation to produce a 0-100 experimental score."""
        if not ioc_node_ids:
            return 0.0

        valid_nodes = [nid for nid in ioc_node_ids if nid in graph]
        if not valid_nodes:
            return 0.0

        if self.backend_name == "pytorch_geometric":
            return self._score_with_pyg(graph, valid_nodes)
        return self._score_with_numpy(graph, valid_nodes)

    def _score_with_numpy(self, graph: nx.Graph, target_nodes: list[str]) -> float:
        scores: list[float] = []
        for nid in target_nodes:
            self_feat, agg = aggregate_neighborhood(graph, nid)
            hidden = np.maximum(0.0, self_feat @ self._w_self + agg @ self._w_neigh + self._b1)
            logit = float((hidden @ self._w_out + self._b2).item())
            scores.append(float(sigmoid(logit)) * 100.0)
        return round(float(np.mean(scores)), 2)

    def _score_with_pyg(self, graph: nx.Graph, target_nodes: list[str]) -> float:
        import torch

        scores: list[float] = []
        w_self = torch.tensor(self._w_self, dtype=torch.float32)
        w_neigh = torch.tensor(self._w_neigh, dtype=torch.float32)
        b1 = torch.tensor(self._b1, dtype=torch.float32)
        w_out = torch.tensor(self._w_out, dtype=torch.float32)
        b2 = torch.tensor(self._b2, dtype=torch.float32)

        with torch.no_grad():
            for nid in target_nodes:
                self_feat, agg = aggregate_neighborhood(graph, nid)
                x_s = torch.tensor(self_feat, dtype=torch.float32)
                x_n = torch.tensor(agg, dtype=torch.float32)
                hidden = torch.relu(x_s @ w_self + x_n @ w_neigh + b1)
                logit = (hidden @ w_out + b2).item()
                scores.append(float(torch.sigmoid(torch.tensor(logit)).item()) * 100.0)
        return round(float(np.mean(scores)), 2)
