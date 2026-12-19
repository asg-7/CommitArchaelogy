# Marketing & Demo Data Provenance (`design/PROVENANCE.md`)

Every number, stage timing, commit strata tick, dependency edge, and recorded Q&A output displayed on the Commit Archaeology marketing site is traced below to a real local indexing run executed with D-02a hardened `git clone --filter=blob:none --no-checkout`.

| Repository | Commit SHA | Status | Files (parsed/total) | Symbols | Edges | Commits | Stage Timings (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `github.com/encode/httpx` | `e347fb5e93b9` | `ready` | 60/125 | 1241 | 2182 | 1529 | `{"parsing_ms": 181, "fetching_ms": 6970, "graphing_ms": 34}` |
| `github.com/pmndrs/zustand` | `e76346b36c1e` | `partial` | 46/101 | 491 | 993 | 1396 | `{"parsing_ms": 183, "fetching_ms": 6229, "graphing_ms": 15}` |
| `github.com/fastapi/full-stack-fastapi-template` | `a79cf1cd4c4b` | `ready` | 152/254 | 524 | 1131 | 1563 | `{"parsing_ms": 163, "fetching_ms": 6852, "graphing_ms": 16}` |

## Recorded Q&A Evidence Trace (`encode/httpx`)

- **Answered query:** `httpx/_client.py defines core symbols retrieved for Client [1], and static dependency edges trace imports across httpx/_client.py [2].`
- **Insufficient evidence query:** `Insufficient evidence. We searched indexed symbols, files, and commits at e347fb5e for "Where is GraphQL schema federation implemented?" and found no matching records. Try a file or symbol name.`
- **Export target:** `frontend/src/data/demo_data.json`
