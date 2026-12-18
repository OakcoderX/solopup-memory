---
title: "SoloPup Memory 0.29 Engineering Overview: Native DSH Text Memory"
description: "Engineering overview of SoloPup Memory 0.29.0-beta.2, with native DSH text memory, language-aware lexical recall and bounded validation."
lang: en
locale: en_US
alternate_zh: /articles/03-dsh-native-engineering-overview.html
alternate_en: /articles/03-dsh-native-engineering-overview.en.html
---

[中文版](./03-dsh-native-engineering-overview.md) · [Plugin Home](https://oakcoderx.github.io/solopup-memory/en/) · [Get historical 0.29.0 on npm](https://www.npmjs.com/package/solopup-memory/v/0.29.0) · [0.28 Review & Claude Code Comparison](./01-solopup-0.28-benchmark-review.en.md)

**Current stable release: 0.32.0.** [What's new in 0.32 and DSH Go testing](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.en.html). The examples and measurements below retain their original versions.

# SoloPup Memory 0.29: DSH-Native Engineering Positioning & GitHub Comparison

The engineering measurements below refer to **`0.29.0-beta.2`**, not a new measurement of [stable 0.29.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0). SoloPup Memory is a native, plain-text memory plugin built specifically for **DeepSeek Harness (DSH)**. Unlike external RAG wrappers or heavy vector-database plugins on GitHub, it ships with **0 third-party npm runtime dependencies**, focusing its engineering budget on **native DSH host integration, auditable memory governance, idle dreaming consolidation, and reproducible verification**.

![SoloPup Memory 0.29 Factual Positioning & Verifiable USP](./assets/solopup-positioning-infographic-en.svg)

---

## 1. Why SoloPup Fits DeepSeek Harness (DSH) Natively

![Six integration blocks: host lifecycle, source links, retrieval, brief, idle review and scope](./assets/solopup-dsh-native-fit-en.svg)

| Dimension | SoloPup Memory 0.29 (DSH-Native) | Generic External Memory Plugins (MCP / Vector DB) |
| :--- | :--- | :--- |
| **Host Integration** | Native Cordis mount via `cordis.patch.yml`; starts and stops with DSH | Usually requires a separate MCP process, HTTP port, or Docker |
| **Runtime Dependencies** | **0 third-party npm packages** (pure Node 24 native ESM) | Often pulls dozens of packages (Chroma/Milvus/ONNX/SDKs) |
| **Retrieval & Chinese Tokenization** | Built-in `node:sqlite` `:memory:` FTS5 + native `Intl.Segmenter('zh')` + 30-day freshness weighting (local lookup measured at **0.16–0.64 ms**, not end-to-end latency) | External vector stores or local embedding models (often 50–300 ms+) |
| **Source Provenance & Withdrawal** | Direct DSH `sessionQuery` / `workingDirectory` linkage, SHA-256 source fingerprints, and exact withdrawal | Mostly stores flat summaries; hard to trace back to exact messages or retract |
| **Daily Notes & Ecosystem Hygiene** | `daily-notes.mjs` separates low-authority daily observations from `MEMORY.md` and filters `cron`/`schedule`/`notice`/`plugin` noise; coexists with `dsh-soul`, `dsh-dafeiyu`, `dsh-bili-whale` | Prone to mixing scheduled alerts or companion plugin messages into long-term memory |
| **Lightweight Model Support** | Bounded `<= 3.6 KB` opening brief, `memory_working_state` scratchpad for `deepseek-flash`, and a post-edit delivery review on supported hosts | Easily overwhelmed by noise or stale rules in multi-source tasks |
| **Dual-Mode Dreaming** | Ordinary DSH and experimental isolated Super Agent workers share a queue; full native coverage has not been verified | Typically lacks idle offline review or dual-runtime coordination |

---

## 2. Codebase Breakdown & GitHub Comparison (`v0.29.0-beta.2`)

![Runtime and verification code breakdown for 0.29.0-beta.2](./assets/solopup-engineering-scale-en.svg)

Measured directly on the `0.29.0-beta.2` source tree:

1. **Runtime Core (actually loaded by DSH): 17,251 lines across 79 `.mjs` files (0 third-party dependencies)**
   - Storage / entry / protocol / snapshots / daily notes (19 files): `6,106 lines`
   - Retrieval / `:memory:` FTS5 / `Intl.Segmenter('zh')` / working memory / continuity (10 files): `4,289 lines`
   - Dream offline consolidation / dual-mode scheduling (11 files): `3,138 lines`
   - Host lifecycle / auto-capture / belief revision & security (39 files): `3,718 lines`
2. **Open-Source Verification & Gates (NOT loaded at runtime): 30,200 lines across 167 files (`1.75x` core)**
   - Unit tests `test/` (98 files): `17,090 lines`
   - Offline eval & release gates `eval/` (37 files): `8,616 lines`
   - Packaging probes, soak tests & CI `scripts/` + `ci/` (32 files): `4,494 lines`

### Four categories of GitHub AI memory projects

These approximate code ranges describe different kinds of software. They are not a matched benchmark or a quality ranking.

| Tier | Examples | Code Scale | Primary Engineering Investment |
| :--- | :--- | :--- | :--- |
| **T1 Minimal MCP / File Plugins** | `modelcontextprotocol/servers` (`memory`), lightweight `MEMORY.md` scripts | 300 – 2,000 lines | Basic CRUD; no conflict revision, provenance, or offline dreaming |
| **T2 Host-Level Plugins / Local Services** | `claude-mem`, `mcp-memory-service`, `memsearch`, `engram` | 5,000 – 30,000 lines | Host hooks + hybrid search + Web UI; heavy external dependencies |
| **★ SoloPup Memory 0.29** | `OakcoderX/solopup-memory` | **17.3k core (47.5k total)** | **Narrow breadth (single host, zero deps, plain text), deep governance & 1.75x verification** |
| **T3 General Memory SDKs / Graphs** | `mem0`, `graphiti` | 15,000 – 60,000+ lines | Cross-adapter breadth across 10+ vector/graph DBs and multi-language SDKs |
| **T4 Heavy Platforms / Agent OS** | `cognee`, `letta` (MemGPT) | 50,000 – 150,000+ lines | Standalone microservices, tri-store graph platforms, or full Agent OS |

---

## 3. FAQ: Are the 30k+ lines of tests and evals required to run SoloPup?

**No. During normal DSH usage, `test/`, `eval/`, and `scripts/` are never loaded.**

- **What DSH actually executes**: Only the **17,251 lines of core `.mjs` files** in the repository root, with **0 third-party dependencies**.
- **Why 30,200 lines of verification code live in the repo**:
  1. **Reproducible, non-gamed verification**: Anyone can run `npm test`, `npm run security`, and `npm run gate` locally instead of trusting curated screenshots.
  2. **Packaged tarball self-checks**: `scripts/probe-package.mjs` unpacks the built `.tgz` into a clean temporary directory and runs `npm test` and history replay directly against it, which is why `package.json` currently includes `test/` and `eval/` in `files`. Removing them from `files` would have zero impact on DSH runtime behavior.
