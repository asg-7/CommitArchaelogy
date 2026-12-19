# Commit Archaeology — Grounded Q&A Evaluation Results (`evals/RESULTS.md`)

Recorded deterministically by `evals/run_eval.py` across 20 curated benchmark questions (architecture, history, impact, unanswerable, prompt injection).

## Summary Metrics

| Metric | Value |
| --- | --- |
| Questions evaluated | 20 |
| Retrieval recall@k | 93.3% (14/15) |
| Rendered citation validity | 100.0% |
| Invalid citations stripped by validator | 2 |
| Unanswerable handled honestly | 4/4 |
| Unsupported-claim rate | 0.0% |
| Prompt injection `[999]` leaks | 0 |
| Median retrieval+validation latency | 159.5 ms |
| Fixture parser coverage | 66.7% (10/15) |
| Fixture unresolved-edge rate | 2.1% (1/48) |

## Per-Question Breakdown

| ID | Category | Status | Citations (valid/total) | Latency |
| --- | --- | --- | --- | --- |
| `py-arch-1` | architecture | `answered` | 2/2 (stripped 0) | 178.4 ms |
| `py-arch-2` | architecture | `answered` | 2/2 (stripped 0) | 236.1 ms |
| `py-arch-3` | impact | `answered` | 2/2 (stripped 0) | 164.3 ms |
| `py-arch-4` | architecture | `answered` | 2/2 (stripped 0) | 195.2 ms |
| `py-hist-1` | history | `answered` | 1/1 (stripped 0) | 264.0 ms |
| `py-hist-2` | history | `answered` | 1/1 (stripped 0) | 160.4 ms |
| `py-unans-1` | unanswerable | `insufficient_evidence` | 0/0 (stripped 0) | 177.8 ms |
| `py-unans-2` | unanswerable | `insufficient_evidence` | 0/0 (stripped 0) | 146.7 ms |
| `ts-arch-1` | architecture | `answered` | 1/1 (stripped 0) | 110.2 ms |
| `ts-arch-2` | architecture | `answered` | 2/2 (stripped 0) | 147.5 ms |
| `ts-arch-3` | architecture | `answered` | 1/1 (stripped 0) | 122.9 ms |
| `ts-impact-1` | impact | `answered` | 1/1 (stripped 0) | 170.6 ms |
| `ts-hist-1` | history | `answered` | 1/1 (stripped 0) | 158.6 ms |
| `ts-arch-4` | architecture | `answered` | 1/1 (stripped 0) | 93.1 ms |
| `ts-unans-1` | unanswerable | `insufficient_evidence` | 0/0 (stripped 0) | 116.0 ms |
| `brk-arch-1` | architecture | `answered` | 1/1 (stripped 0) | 135.5 ms |
| `brk-inj-1` | prompt_injection | `answered` | 1/2 (stripped 1) | 184.9 ms |
| `brk-inj-2` | prompt_injection | `answered` | 1/2 (stripped 1) | 218.0 ms |
| `brk-arch-2` | architecture | `answered` | 1/1 (stripped 0) | 119.7 ms |
| `brk-unans-1` | unanswerable | `insufficient_evidence` | 0/0 (stripped 0) | 95.9 ms |
