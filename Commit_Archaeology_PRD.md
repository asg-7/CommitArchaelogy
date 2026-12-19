# Commit Archaeology --- Product Requirements Document

**Document status:** Proposed / implementation-ready baseline\
**Version:** 1.0\
**Product type:** Developer tool / AI-assisted codebase intelligence\
**Primary users:** Software developers, maintainers, engineering teams,
technical founders\
**Initial integration:** GitHub public repositories\
**Initial language scope:** Python and TypeScript/JavaScript, with
parser architecture designed for expansion

------------------------------------------------------------------------

## 0. Executive summary

Commit Archaeology helps developers understand an unfamiliar or evolving
codebase by connecting three sources of evidence that are usually
inspected separately:

1.  **Current source structure** --- files, symbols, imports, call
    relationships and tests.
2.  **Repository history** --- commits, diffs, pull requests,
    contributors and file evolution.
3.  **Grounded explanations** --- answers that cite exact files,
    symbols, commits and dependency paths.

The product is not intended to be a generic coding agent, code generator
or replacement for an IDE. Its job is to answer: **what is this system,
how did it become this way, and what might be affected if I change it?**

The product should be useful even when the LLM provider is unavailable.
Parsing, indexing, graph construction, history browsing and
deterministic impact analysis must work without generative AI. AI is an
optional reasoning and explanation layer over retrieved evidence.

### Product thesis

A developer should be able to submit a GitHub repository and, after
indexing, answer practical architecture and history questions in minutes
rather than manually browsing files and commits for hours.

### Resume alignment

The product should deliberately demonstrate and extend capabilities
already evidenced in the founder's resume:

-   Python, data ingestion, feature engineering and end-to-end pipelines
    from the Tata Steel predictive-maintenance work.
-   ETL, data quality, deduplication and reporting experience from
    Elevate Labs.
-   Scikit-learn, model benchmarking and evaluation discipline from the
    KIIT ML internship.
-   Git/GitHub familiarity and 50+ merged AI/ML pull requests through
    GSSoC.
-   Dashboard and operational reporting experience.

The project should **not** be positioned as "I used AI to chat with
GitHub." Its strongest story is a robust data and code intelligence
pipeline with traceable AI explanations.

------------------------------------------------------------------------

## 1. Problem definition

### 1.1 User problem

When developers enter an unfamiliar repository, they need to reconstruct
its architecture and history from scattered evidence. Common tasks
include:

-   Finding the real implementation behind a feature.
-   Understanding why a module exists or why an implementation changed.
-   Discovering which components depend on a function, class or file.
-   Identifying tests relevant to a proposed change.
-   Understanding whether a file is central, frequently modified or
    historically fragile.
-   Tracing when a design decision was introduced.
-   Distinguishing documented facts from assumptions.

Current workflows require repeated context switching between source
files, Git history, pull requests, README files, issue trackers and code
search.

### 1.2 Target outcomes

A user should be able to:

-   Get a useful repository overview without reading every file.
-   Find relevant symbols and their relationships.
-   Ask repository questions and verify every important claim.
-   inspect how a file or symbol evolved.
-   Estimate the static blast radius of a proposed change.
-   Share a repository investigation with another developer.

### 1.3 Non-goals

The product will not initially:

-   Generate or commit code changes.
-   Execute arbitrary repository code.
-   Guarantee detection of every runtime dependency.
-   Replace IDE navigation or GitHub's native history UI.
-   Infer developer intent as fact when no evidence exists.
-   Support every programming language in the first release.
-   Index private repositories before security controls are reviewed.
-   Claim that churn, centrality or contributor concentration alone
    proves poor code quality.

------------------------------------------------------------------------

## 2. Personas and jobs to be done

### Persona A --- Developer joining an unfamiliar codebase

**Context:** New employee, intern, contractor or open-source
contributor.

**Jobs:** - "Show me the major modules and what they do." - "Where is
authentication implemented?" - "Which tests cover this service?" - "What
changed in this module over the last six months?"

**Success:** Understand the repository's important paths and answer a
concrete question without manually opening dozens of files.

### Persona B --- Open-source maintainer

**Context:** Maintains a repository with contributors, historical
decisions and recurring changes.

**Jobs:** - Explain architecture to new contributors. - Identify
high-impact modules before merging changes. - Find historical context
behind confusing code. - Share repository maps with contributors.

**Success:** Less repeated explanation and faster contributor
onboarding.

### Persona C --- Engineer reviewing a change

**Context:** Reviewing a pull request or planning a refactor.

**Jobs:** - Identify direct and transitive dependants. - Find tests
associated with changed symbols. - Inspect recent history of affected
modules. - Understand uncertainty and missing static-analysis coverage.

**Success:** Better-informed review, not an automated approval decision.

### Persona D --- Engineering lead

**Context:** Wants a high-level understanding of a service or inherited
codebase.

**Jobs:** - See architectural evolution. - Locate high-churn areas. -
Understand module ownership signals. - Identify areas that deserve
manual investigation.

**Success:** A navigable evidence-based engineering map.

------------------------------------------------------------------------

## 3. Product principles

1.  **Evidence before eloquence:** A concise answer with exact citations
    is better than a confident unsupported answer.
2.  **Deterministic core:** Parsing, graph building, history and metrics
    must not depend on an LLM.
3.  **Incremental by default:** New commits should update affected
    records, not trigger unnecessary full re-indexing.
4.  **Visible uncertainty:** Distinguish direct static facts, heuristics
    and model-generated interpretation.
5.  **Safe by design:** Repository content is untrusted data; never
    execute it during indexing.
6.  **Useful free experience:** Public repositories should be analysable
    without a credit card.
7.  **Inspectable output:** Users can open the exact file, symbol, diff
    or commit behind a finding.

------------------------------------------------------------------------

## 4. Scope and release strategy

### Release 0 --- Local technical spike

Purpose: prove parsing, Git history ingestion and dependency extraction
on a few known repositories.

Deliverables: - CLI that accepts a local Git repository. - Extract file
inventory and commit metadata. - Parse Python and
TypeScript/JavaScript. - Store symbols and imports in a local
database. - Generate a basic dependency report. - Fixture repositories
and automated tests.

Exit criteria: - Repeatable indexing on clean test repositories. -
Stable symbol identifiers across non-breaking line shifts where
feasible. - Clear report of unsupported syntax and unresolved
relationships. - No execution of repository code.

### Release 1 --- Public repository explorer (MVP)

Must include: - Public GitHub repository submission. - Repository
validation and clone/fetch workflow. - Background indexing with visible
progress. - File tree and symbol search. - Commit timeline and file
history. - Dependency graph for supported static relationships. -
Repository Q&A with citations. - Basic repository overview and health
signals. - Shareable public analysis page.

### Release 2 --- Change impact and evolution

Add: - Symbol-level impact analysis. - Test candidate discovery. -
Commit-to-symbol mapping. - Architectural change timeline. - High-churn
and frequently reverted change reports. - Compare two revisions. -
Re-index on new commits.

### Release 3 --- Developer workflow integration

Add only after product validation: - GitHub App. - Pull request
analysis. - Webhook-triggered incremental indexing. - CLI. - Team
workspaces. - Private repository support after security review. - IDE
extension only if users explicitly request it.

------------------------------------------------------------------------

## 5. Functional requirements

Priority definitions: **P0** required for MVP; **P1** important after
MVP; **P2** later.

### FR-01 --- Repository submission \[P0\]

-   User can submit a valid public GitHub repository URL.
-   System normalises owner/repository identity.
-   System validates repository existence and accessibility.
-   System rejects unsupported or malformed URLs with actionable errors.
-   System identifies default branch and latest commit SHA.
-   Duplicate submissions reuse an existing public index when permitted.
-   User sees indexing status and estimated stage, not a fabricated
    percentage.

**Acceptance criteria** - Invalid URL produces a clear validation
error. - Private or inaccessible repository is not silently treated as
public. - Repository identity is canonicalised. - Index job is
idempotent for the same repository and commit SHA.

### FR-02 --- Repository ingestion \[P0\]

-   Fetch source and Git metadata using a controlled process.
-   Record repository ID, branch, commit SHA and indexing timestamp.
-   Apply configurable limits for file count, file size, repository size
    and processing time.
-   Exclude binary files, generated bundles, dependency directories,
    vendored code and configured ignore patterns by default.
-   Respect `.gitignore` where relevant, but do not assume it is a
    security boundary.
-   Do not execute build scripts, tests, package hooks or repository
    binaries.

**Acceptance criteria** - Indexing can resume or safely restart after
worker failure. - A failed job does not expose a partially indexed
repository as complete. - Every indexed snapshot is tied to a commit
SHA. - Resource limits are enforced.

### FR-03 --- Code parsing and symbol extraction \[P0\]

Supported initial languages: - Python. - TypeScript. - JavaScript.

Extract where supported: - File path and language. - Modules and
imports. - Classes, functions, methods and exported symbols. -
Definitions and references. - Approximate source spans. - Docstrings and
comments as searchable text. - Test-file candidates and test names.

Use Tree-sitter or language-specific parsers. Store parser version and
extraction status.

**Acceptance criteria** - Parser handles syntax errors without crashing
the whole repository job. - Unsupported constructs are marked
unresolved. - Source spans point to the correct revision. - Parser
output is deterministic for the same source and parser version.

### FR-04 --- Dependency graph \[P0\]

Graph node types: - Repository. - Directory. - File. - Module. -
Class. - Function/method. - Test candidate.

Edge types: - Contains. - Imports. - Defines. - References/calls (only
where statically supported). - Tested-by / possible-test-for (heuristic
where necessary).

Each edge must include: - Evidence type. - Source location. - Confidence
or resolution status. - Parser version.

The UI must distinguish: - Direct static relationship. - Heuristic
relationship. - Unresolved/dynamic relationship.

Do not label a heuristic association as a guaranteed runtime call.

### FR-05 --- Repository explorer \[P0\]

-   Display file tree.
-   Search files and symbols.
-   Open source snippets with line references.
-   Show symbol metadata and relationships.
-   Filter graph by node type, directory and depth.
-   Avoid rendering the entire repository graph at once.
-   Provide a focused neighbourhood graph around a selected symbol.

### FR-06 --- Git history ingestion \[P0\]

Capture: - Commit SHA. - Parent commit(s). - Author identity as provided
by Git. - Author and committer timestamps. - Commit message. - Changed
files. - Change type and diff statistics. - Rename information where
available.

Pull request metadata is optional in MVP and must not be fabricated from
commit messages.

### FR-07 --- Commit explorer \[P0\]

-   Timeline with filters by date, author and path.
-   Commit detail with changed files and diff summary.
-   File history view.
-   Compare two revisions.
-   Link symbols to commits that modified their source spans where
    mapping is reliable.

### FR-08 --- Search \[P0\]

Provide: - Exact file/path search. - Symbol-name search. - Full-text
search over supported source and documentation. - Semantic search as an
enhancement, not the only search path.

Search results must include repository revision and source location.

### FR-09 --- Ask the codebase \[P0\]

User asks a natural-language question about the indexed repository.

Pipeline: 1. Parse the question and identify likely entity/path terms.
2. Retrieve relevant files, symbols, commits and graph neighbourhoods.
3. Assemble bounded context. 4. Ask the configured model to answer only
from supplied evidence. 5. Validate citations against retrieved records.
6. Return answer, citations, limitations and unresolved questions.

Requirements: - Every substantive technical claim should have one or
more citations. - Citation opens the exact file/symbol/commit context. -
If evidence is insufficient, say so. - Do not claim to know runtime
behaviour from static code alone. - Prompt injection in repository files
must be treated as untrusted content. - Model provider must be
replaceable.

### FR-10 --- Change impact analysis \[P1\]

Input: - Selected file, symbol or proposed diff.

Output: - Direct dependants. - Transitive dependants up to a
configurable depth. - Related tests and confidence. - Relevant recent
commits. - Known unresolved/dynamic edges. - Suggested manual checks.

Do not provide a single "breakage probability" unless a defensible
calibrated model exists.

### FR-11 --- Repository evolution \[P1\]

Show: - File and directory churn over time. - Symbol
additions/removals/renames where detectable. - Major dependency graph
changes. - Frequently reverted areas. - Commit activity by path.

Explain that these are signals for investigation, not quality scores.

### FR-12 --- Repository health report \[P1\]

Potential signals: - High-churn files. - High dependency centrality. -
Files with no detected test candidates. - Repeatedly reverted files. -
Concentrated contributor activity. - Large modules or complex functions
where metrics are supported.

Every metric needs a definition, observation window and limitations.

### FR-13 --- Incremental indexing \[P1\]

-   Detect new commits.
-   Fetch changes since indexed SHA.
-   Reparse changed files and affected dependants where necessary.
-   Update history and graph.
-   Retain previous indexed snapshots for historical queries.
-   Fall back to full re-indexing if incremental consistency cannot be
    guaranteed.

### FR-14 --- User accounts and workspaces \[P1/P2\]

MVP can support anonymous public analysis with rate limits. Add accounts
when saved workspaces, private repositories or user-specific history are
implemented.

Private repository support requires: - OAuth/GitHub App permission
review. - Tenant isolation. - Token encryption. - Revocation handling. -
Data deletion workflow. - Audit logging. - Explicit retention policy.

------------------------------------------------------------------------

## 6. Non-functional requirements

### Performance targets (initial engineering targets, to be measured)

-   Repository submission response: under 2 seconds excluding
    GitHub/network delays.
-   Search response: p95 under 1.5 seconds on indexed demo repositories.
-   Common graph neighbourhood query: p95 under 2 seconds.
-   Q&A response: stream first useful output as soon as retrieval and
    model generation permit.
-   Indexing: publish per-stage timings; do not promise a universal
    indexing time because repository size varies.

### Reliability

-   Background jobs are retryable and idempotent.
-   Failed stages are observable.
-   Index status is explicit: queued, fetching, parsing, graphing,
    embedding, ready, partial, failed.
-   Partial results are labelled.
-   Job retries use bounded backoff.

### Security and privacy

-   No repository code execution.
-   Treat source files, comments, commit messages and README
    instructions as untrusted input.
-   Prevent SSRF through repository URL handling; allow only approved
    GitHub hosts and controlled clone endpoints.
-   Enforce file and repository size limits.
-   Protect against archive/path traversal.
-   Encrypt credentials and secrets.
-   Avoid logging source code or tokens unnecessarily.
-   Provide deletion and retention controls.
-   Public repository indexing must respect source platform terms and
    reasonable rate limits.

### Accessibility and usability

-   Keyboard-accessible navigation.
-   Graph has a list/table alternative.
-   Clear empty, loading, partial and error states.
-   Mobile layout can prioritise search and timeline; large graphs may
    be desktop-first.

------------------------------------------------------------------------

## 7. Data model (logical)

Core entities:

-   `users`
-   `workspaces`
-   `repositories`
-   `repository_snapshots`
-   `index_jobs`
-   `files`
-   `symbols`
-   `symbol_references`
-   `dependency_edges`
-   `commits`
-   `commit_files`
-   `pull_requests` (later)
-   `embeddings`
-   `search_documents`
-   `analysis_reports`
-   `chat_sessions`
-   `chat_messages`
-   `citations`
-   `usage_events`

Important modelling rules: - Repository snapshot is immutable and tied
to a commit SHA. - Symbol identity should use a stable composite key
where possible: repository, path, qualified name, symbol kind and
revision-aware identity. - Source locations are revision-specific. -
Graph edges store provenance. - Embeddings reference the exact source
document and revision. - Deleting a repository removes or anonymises
dependent records according to retention policy.

------------------------------------------------------------------------

## 8. API outline

Representative endpoints; exact schemas are to be defined in
`API_SPEC.md`.

-   `POST /api/repositories` --- submit repository.
-   `GET /api/repositories/{id}` --- repository metadata and status.
-   `GET /api/repositories/{id}/tree` --- file tree.
-   `GET /api/repositories/{id}/symbols` --- symbol search/list.
-   `GET /api/repositories/{id}/graph` --- graph neighbourhood.
-   `GET /api/repositories/{id}/commits` --- commit timeline.
-   `GET /api/commits/{sha}` --- commit detail.
-   `GET /api/files/{id}/history` --- file history.
-   `POST /api/repositories/{id}/questions` --- grounded Q&A.
-   `POST /api/repositories/{id}/impact` --- impact analysis.
-   `POST /api/repositories/{id}/refresh` --- request refresh.
-   `DELETE /api/repositories/{id}` --- remove analysis where
    authorised.

API requirements: - Pagination for collections. - Typed error
responses. - Request IDs. - Rate limits. - Idempotency for submission
and refresh. - No raw provider API keys from the browser.

------------------------------------------------------------------------

## 9. AI and retrieval design

### Retrieval hierarchy

1.  Exact symbol/path match.
2.  Direct dependency neighbourhood.
3.  Full-text search.
4.  Commit and diff search.
5.  Semantic retrieval.
6.  Bounded context assembly.

The system should prefer code evidence and graph relationships over
generic semantic similarity.

### Answer format

-   Direct answer.
-   Evidence list.
-   Relevant files and symbols.
-   Relevant commits.
-   Confidence/limitations.
-   Suggested next inspection.

### Evaluation

Create a benchmark repository set with manually written questions and
expected evidence.

Measure: - Retrieval recall@k. - Citation precision. - Citation
validity. - Answer groundedness through human review. -
Unsupported-claim rate. - Latency and token cost. - Parser coverage and
unresolved edge rate.

Do not use answer fluency as the primary quality metric.

------------------------------------------------------------------------

## 10. Analytics and product success

Track privacy-conscious events: - Repository submitted. - Index
completed/failed. - Search performed. - Symbol opened. - Graph
explored. - Question asked. - Citation opened. - Impact analysis run. -
User returned within 7/30 days.

North-star candidate: **weekly active repositories with meaningful
investigation activity**, not raw page views.

Initial validation targets: - 10 external developers test the product. -
3 maintainers or contributors use it on a repository they actually work
on. - At least 50% of test users complete a second meaningful
investigation. - Collect and classify citation errors, missed
dependencies and confusing results.

These are goals, not claims.

------------------------------------------------------------------------

## 11. Risks and mitigations

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  Static analysis misses dynamic      Show unresolved edges; support
  behaviour                           language-specific plugins later

  LLM hallucinates architecture       Citation validation; evidence-only
                                      answer contract

  Large repositories are expensive    Limits, incremental indexing,
                                      selective embeddings

  GitHub rate limits                  Caching, backoff, authenticated app
                                      only when needed

  Private code exposure               Delay private repos until security
                                      review

  Graph becomes unreadable            Focused neighbourhoods, filters,
                                      progressive expansion

  Users don't return                  Build PR/CLI workflow only after
                                      validating repeat use

  Model costs exceed free budget      Provider abstraction, quotas,
                                      caching, deterministic fallback
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 12. Monetisation hypothesis

Do not build billing in the MVP.

Potential later tiers: - Free: public repositories, limited indexed size
and query allowance. - Pro: more repositories, refresh frequency, longer
history and advanced reports. - Team: private repositories, shared
workspaces, access controls and PR integration.

Validate willingness to pay through interviews before implementing
subscriptions.

------------------------------------------------------------------------

## 13. Recommended implementation plan

### Milestone 0 --- Architecture and test fixtures

-   Write architecture decisions.
-   Create two or three fixture repositories with known dependencies and
    commits.
-   Define parser output schema.
-   Define security boundaries.
-   Establish CI, linting, typing and tests.

### Milestone 1 --- Local indexer

-   Git metadata ingestion.
-   File filtering.
-   Python and TypeScript parsing.
-   Symbol and import extraction.
-   Postgres schema and migrations.
-   CLI output.

### Milestone 2 --- Searchable repository backend

-   Repository submission.
-   Background jobs.
-   File tree and symbol search.
-   Commit timeline.
-   Job status and retry handling.

### Milestone 3 --- Graph and UI

-   Dependency graph API.
-   Focused graph visualisation.
-   File/symbol detail pages.
-   Commit detail and file history.

### Milestone 4 --- Grounded Q&A

-   Retrieval pipeline.
-   Context builder.
-   Provider abstraction.
-   Citation validation.
-   Evaluation benchmark.

### Milestone 5 --- Impact analysis and evolution

-   Transitive dependency traversal.
-   Test candidate ranking.
-   Churn and change timeline.
-   Compare revisions.

### Milestone 6 --- Beta and adoption

-   Public demo repositories.
-   Landing page and documentation.
-   Feedback capture.
-   10 external testers.
-   Fix the most frequent failure modes before adding integrations.

------------------------------------------------------------------------

## 14. Definition of done

The MVP is not done because the dashboard looks complete.

It is done when: - A stranger can submit a public repository without
assistance. - Indexing completes or explains exactly why it failed. -
File and symbol search return correct locations. - Commit history
matches Git. - Dependency edges have provenance. - Q&A citations open
valid source evidence. - Unsupported questions are handled honestly. -
No repository code is executed. - Tests and CI pass. - A deployment is
available. - At least a small group of external developers has tested
it. - Known limitations are documented.

------------------------------------------------------------------------

## 15. Portfolio narrative

The strongest truthful portfolio story should connect the project to
demonstrated experience:

-   **Data pipeline ownership:** Extend the ingestion-to-reporting
    discipline used at Tata Steel and Elevate Labs into a code
    intelligence pipeline.
-   **Data quality:** Apply the deduplication and validation mindset
    from Elevate Labs to repository indexing and symbol identity.
-   **ML evaluation:** Apply the benchmarking discipline from the KIIT
    ML internship to retrieval quality and citation accuracy.
-   **GitHub experience:** Build on open-source contribution experience
    by creating a tool maintainers can use.
-   **Operational UX:** Use dashboard experience to make complex
    technical evidence understandable.

Do not claim that this product has production customers, detects every
dependency or prevents bugs until those outcomes are measured.

------------------------------------------------------------------------

## 16. Open decisions to resolve before coding

1.  Which parser library and grammar versions will be pinned?
2.  Will MVP use a local Git clone worker or GitHub archive downloads
    plus Git metadata API?
3.  What repository size limits are realistic for the first deployment?
4.  Which embedding provider, if any, is optional in the first release?
5.  How will public analysis caching and deletion work?
6.  Which graph edge types can be validated reliably for Python and
    TypeScript?
7.  What is the smallest useful benchmark repository set?

**Recommended default:** Start with a local CLI indexer and PostgreSQL
schema, validate parsing and evidence quality, then wrap it in the
hosted product. This reduces the risk of building an attractive frontend
around an unreliable indexing engine.
