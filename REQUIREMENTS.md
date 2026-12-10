# CyberShield Exchange — System Requirements

Before starting development, ensure the following tools are installed. Run `./scripts/setup_and_check.sh` to automatically verify your environment.

## Core Tools
| Tool | Minimum Version | Purpose |
|---|---|---|
| **Git** | 2.30+ | Version control |
| **Node.js** | 20.x LTS+ | Backend API & Next.js Frontend |
| **npm** | 10.x+ | Node package management |
| **Python** | 3.10+ | AI/GNN Correlation Engine (FastAPI, PyTorch Geometric, NetworkX) |
| **Docker** | 24.x+ | Local Midnight proof server & containerized services |

## Blockchain Toolchains
| Tool | Purpose | Install / Docs |
|---|---|---|
| **Aiken** (`aiken`) | Cardano smart contract compiler & tester | `cargo install aiken` or [aiken-lang.org](https://aiken-lang.org) |
| **Compact** (`compact`) | Midnight ZK smart contract compiler | Midnight Developer Portal |
| **Cardano Preprod Faucet** | Testnet tADA for contract deployment | [docs.cardano.org](https://docs.cardano.org/cardano-testnets/tools/faucet/) |
| **Midnight Testnet Faucet** | Testnet tDUST for ZK proof transactions | Midnight Testnet Faucet |
