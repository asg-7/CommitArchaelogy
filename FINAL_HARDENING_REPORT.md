# Final hardening report

## Scope and outcome

Implemented the local hardening and experience work on the existing application. The graph remains the first repository view. Historical context and change investigation remain available from the selected component. No repository code is executed during indexing.

## Changes

- Hardened GitHub URL validation, Git subprocess environments, path and secret filtering, redirect handling, API limits, authentication comparisons, prompt boundaries and response headers.
- Added bounded historical manifest capture per snapshot and corrected dependency version comparisons. Existing snapshots without captured manifests cannot establish upgrade history and return insufficient history when coverage is missing.
- Updated graph rendering to use stable 2D positions, selective edge animation, reduced-motion handling, connectivity classifications and contextual inspection. Shared warm-dark tokens carry through the repository interface.
- Added a keyboard and pointer mode selector and a compact, asynchronously loaded repository introduction below the graph. README content is rendered as text and restricted links. Metadata-derived descriptions are labelled.
- Reduced the public demo list to the two available indexed bundles, encode/httpx and fastapi/full-stack-fastapi-template. Their stored graphs were exercised in Chromium. Fresh public clones could not be verified in this environment because the hardened DNS check rejected the resolved address.
- Added local security, introduction, historical manifest and browser tests, plus reproducible staging and profiling scripts.

## Verification

| Check | Result |
| --- | --- |
| pytest | 83 passed, one upstream Starlette deprecation warning |
| Ruff | Passed for src, tests, evals and the staging script |
| Mypy | Passed for 46 source files |
| Frontend typecheck, lint and production build | Passed |
| Frontend bundle secret scan | Passed |
| Grounded Q&A evaluation | 20 questions, 93.33% recall, 100% citation validity, zero injection leaks |
| Rejected idea evaluation | 19/20, above the existing 15/20 target |
| Dependency upgrade evaluation | 3 passed |
| New Chromium tests | 3 passed, including both stored demos and reduced motion |
| Full Chromium suite | 6 passed, 2 failed. Legacy tests expect the previous landing headline and submission flow |
| Local staging | Passed with a real local Git fixture, isolated PostgreSQL, FastAPI and built Next.js using API_ORIGIN |

## Performance

The saved screenshots and profile are in design/screens/hardening. A local 1280x800 Chromium run on encode/httpx measured 56 ms for a Playwright hover action and 1070 ms for selection and waiting for the inspector. The separate interaction test measured 2695 ms and 3353 ms end to end for the two demos, with one reported long task of 56 ms and 54 ms respectively. These include automation overhead. No comparable pre-change browser trace was captured, so a measured speedup cannot be claimed.

## Security and deployment boundaries

The security control audit is in SECURITY_IMPLEMENTATION_AUDIT.md. DNS checks do not pin the connection address. Shared rate limiting, worker OS quotas and egress restrictions require deployment infrastructure. No production database migration or secret changes were performed.

The linked Vercel frontend project has no production environment variables configured. In particular API_ORIGIN is absent, so the hosted frontend cannot be assumed to use the Python indexing and investigation service. The GitHub REST fallback has limited static evidence and cannot replace historical ingestion. A separately hosted backend, PostgreSQL and a configured API_ORIGIN are needed for full production functionality. The deployment must be verified against that service before claiming the full product is live.

Fresh public indexing of the requested three repositories, CPU-throttled profiling and an equivalent before/after trace remain unverified. Existing cached demo tests do not establish fresh indexing success. Legacy browser failures remain visible and their assertions were not weakened.

## Deployment verification

The linked Vercel frontend was deployed to production successfully. The production alias is https://frontend-roan-phi-37.vercel.app. A production request returned the homepage, and the encode/httpx architecture endpoint returned 60 components and 41 connections. Its introduction endpoint returned README-sourced content.

The deployment contains the Next.js frontend and its limited GitHub fallback. The Python API and PostgreSQL were not deployed by this project. Full backend investigations and fresh indexed snapshots remain unverified in production. No production environment variables were changed.
