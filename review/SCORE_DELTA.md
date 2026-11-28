# Well-Architected score delta: v1 → v2

Both reviews were produced by the Agent Toolkit `aws-well-architected-review` skill, with the same modes (full framework of 261 BPs plus the Generative AI Lens of 51 BPs), each against a freshly acquired live corpus, and with the same scoring formula: `1 + 4 × (Implemented + 0.5 × Partial) ÷ applicable BPs`.

- v1: `review/01-before/` (tag `v1.0-before-review`, stack FirstSignal-Before)
- v2: `review/02-after/` (tag `v2.0-after-review`, stack FirstSignal-After)

| Pillar | v1 score | v2 score | Δ | v1 Critical/High | v2 Critical/High |
|---|---|---|---|---|---|
| Operational Excellence | 2.0 | **2.6** | +0.6 | 1 / 5 | 0 / 5 |
| Security | 2.4 | **2.6** | +0.2 | 0 / 2 | 0 / 1 |
| Reliability | 2.1 | **2.8** | +0.7 | 3 / 23 | 0 / 8 |
| Performance Efficiency | 2.9 | **3.3** | +0.4 | 1 / 3 | 0 / 1 |
| Cost Optimization | 2.7 | **2.9** | +0.2 | 0 / 0 | 0 / 0 |
| Sustainability | 2.2 | **3.2** | +1.0 | 0 / 1 | 0 / 0 |
| Cloud Foundations (separate) | 1.7 | **2.0** | +0.3 | 0 / 2 | 0 / 1 |
| **Overall maturity (6 pillars)** | 2.4 | **2.9** | +0.5 | 5 / 36 | 0 / 16 |
| *Generative AI Lens* | 3.0 | **3.3** | +0.3 | 3 / 3 | 0 / 2 |

**Status distribution:** {'Not Implemented': 107, 'Partially Implemented': 101, 'Cannot Determine': 12, 'Implemented': 22, 'Not Applicable': 19} → {'Partially Implemented': 136, 'Implemented': 32, 'Not Implemented': 65, 'Cannot Determine': 9, 'Not Applicable': 19}

**Findings by risk:** {'Critical': 5, 'High': 36, 'Low': 69, 'Medium': 98} → {'High': 16, 'Low': 96, 'Medium': 89}

75 BPs changed rating; 52 of those changed status. Notable changes:

| BP | Change |
|---|---|
| REL01-BP03 | Not Implemented → **Implemented** |
| REL04-BP02 | Partially → **Implemented** |
| REL04-BP04 | Partially → **Implemented** |
| SUS03-BP02 | Not Implemented → **Implemented** |
| COST08-BP02 | Not Implemented → **Implemented** |
| GENOPS02-BP03 | Partially → **Implemented** |
| GENREL03-BP01 | Partially → **Implemented** |
| GENCOST03-BP04 | Not Implemented → **Implemented** |
| PERF05-BP02 | **Downgraded** Implemented → Partially (the Surge Lab does not load-test the new status polling) |
