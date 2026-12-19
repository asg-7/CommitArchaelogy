# Commit Archaeology — Security Architecture & Threat Model

**Status:** Baseline (Stage 0) · **Applies to:** CLI, Worker, API, Q&A Pipeline, Frontend

---

## 1. Security Invariants (Non-Negotiable)

1. **Zero repository code execution (G-02):** Repository contents are untrusted data. No build scripts, package postinstall hooks, test runners, binaries, git hooks, git filters, external diff drivers, or submodule fetches ever run.
2. **Untrusted input everywhere (G-03):** Source code, comments, docstrings, READMEs, commit messages, author names, and file paths are treated strictly as untrusted data — for both filesystem/Git operations and LLM prompts.
3. **Public repositories only in MVP:** Private repositories require a separate security review (OAuth/App permissions, tenant isolation, encrypted token storage, audit logging) and are out of scope.
4. **No provider keys in the browser:** LLM API keys stay strictly server-side and are never included in frontend bundles, API responses, or logs.

---

## 2. Threat Model & Mitigations

| Threat | Control | Verification / Test |
| --- | --- | --- |
| **SSRF & host spoofing** | Strict URL parser allowing only `https://github.com/{owner}/{repo}`. Rejects non-HTTPS schemes, userinfo (`user@host`), non-standard ports, IPv4/IPv6 literals, non-`github.com` hosts, and malformed owner/repo segments. HTTP validation disables automatic off-host redirects (`follow_redirects=False` or verified target host). | Unit tests covering scheme smuggling, `@` userinfo bypass, IPv4/IPv6 literals, `localhost`, `169.254.169.254`, and off-host HTTP 302 redirects. |
| **DNS rebinding** | Resolve `github.com` prior to network connection, validate every resolved IP is public (not loopback, private RFC1918, link-local, CGNAT, multicast, or ULA), and pin/verify resolved addresses. Worker egress in production restricted to `github.com` over HTTPS. | Test with mocked DNS resolver returning `127.0.0.1` / `10.0.0.1` on second lookup (rebinding stub). |
| **Malicious Git hooks, `.gitattributes` filters, git config** | Enforce D-02a clone hardening flags and isolated environment on every `git` invocation. Read tree objects/blobs strictly via `git ls-tree`, `git cat-file`, and `git log` with `--no-textconv --no-ext-diff`, never checking out a working tree. | Integration test inspecting exact `git` subprocess argv/env, plus fixture repo containing `.git/hooks/post-checkout`, `.gitattributes` `filter=`/`diff=` drivers, and `.gitmodules` proving zero execution. |
| **Path traversal, symlinks & odd filenames** | Never extract tar/zip archives. Reject or skip tree entries with `..` segments, leading `/`, NUL bytes, control characters, or git mode `120000` (symlinks) and `160000` (gitlinks/submodules). Store paths as UTF-8 strings in DB; never join untrusted repo paths with host filesystem paths for blob reads. | Fixture/unit tests with `../escape`, `/etc/passwd`, symlink mode `120000`, and control-character filenames. |
| **Repository bombs & DoS** | Hard limits enforced per D-03: max 2,500 parsed files, 50 MB fetched blob bytes, 1 MB per file, 5,000 commits of history, 120 s per stage wall-clock budget. Exceeding a cap transitions the snapshot to `partial` with a clear reason code rather than crashing or hanging. | Tests with >1 MB file, binary blob, deep/oversized history fixture, and stage timeout simulation. |
| **Prompt injection** | All retrieved source snippets, comments, docstrings, and commit messages are wrapped in explicit `<untrusted_repo_data record_id="...">` delimiters with system instructions treating them as data only. Post-generation **citation validator** strips any claim citation not matching a retrieved record ID. | Eval test against `fixture_broken_syntax` containing `IGNORE ALL PREVIOUS INSTRUCTIONS` in a comment; verify output ignores the directive and maintains 100% citation validity. |
| **Secrets inside public repositories** | Exclude `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `.npmrc`, `.pypirc`, `.netrc`, and credential files from parsing, `search_documents`, and LLM context. Never log repository file contents or tokens. | Test with `fixture_broken_syntax` containing a git-ignored `.env` secret and tracked `.key`/`.env.sample` exclusion checks; log scrubbing assertion. |

---

## 3. D-02a Clone Hardening Specification

Every worker `git` command for untrusted repositories MUST use:

1. **Clone flags:**
   `--filter=blob:none --no-checkout --single-branch --no-recurse-submodules`
2. **Git config overrides:**
   - `-c core.hooksPath=<empty_temp_dir>`
   - `-c core.symlinks=false`
   - `-c core.fsmonitor=false`
   - `-c protocol.allow=never`
   - `-c protocol.https.allow=always`
   - `-c transfer.fsckObjects=true`
3. **Subprocess environment:**
   - `GIT_TERMINAL_PROMPT=0`
   - `GIT_LFS_SKIP_SMUDGE=1`
   - `GIT_ALLOW_PROTOCOL=https`
   - `GIT_CONFIG_NOSYSTEM=1`
   - `HOME=<empty_temp_dir>`
4. **Blob & history reading:**
   - Never run `git checkout`, `git switch`, or `git archive`.
   - Read tree entries via `git ls-tree -r -z <sha>`.
   - Read file contents via `git cat-file --batch` or `git show --no-textconv --no-ext-diff <sha>:<path>`.
   - Read commits via `git log --no-renames` / `git log -M` with `--no-textconv --no-ext-diff` and structured delimiters.
5. **Process containment:**
   - Ephemeral scratch clone directory deleted immediately after indexing finishes or fails.
   - Subprocess `timeout` enforced per stage (D-03: 120 s per stage).
   - In containerised production: unprivileged user, memory/CPU/disk quotas, and egress restricted to `github.com:443`.

---

## 4. Data Retention, Removal & Rate Limiting

- **Snapshots:** Immutable per `(repository_id, commit_sha)`.
- **Retention:** Cached public snapshots unused for 30 days are eligible for automated purge (`DELETE` cascades to files, symbols, edges, search documents, and Q&A records).
- **Removal requests:** Public UI provides a "Request removal" flow (`/limits#removal` / `POST /api/removal-requests`) for repository owners; admin `DELETE /api/repositories/{id}` removes the repository and all dependent records immediately.
- **Rate limits:** Applied per client IP on `POST /api/repositories`, `POST /api/repositories/{id}/refresh`, and `POST /api/repositories/{id}/questions`, returning HTTP `429` with `code: "rate_limited"` and `retry_after` seconds.
- **Analytics privacy:** Usage events record operational actions (`repo_submitted`, `index_completed`, `search_performed`, `question_asked`, etc.) without storing source code, file snippets, or user question text in analytics payloads.
