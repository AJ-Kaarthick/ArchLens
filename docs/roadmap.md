# Roadmap

ArchLens follows a staged, milestone-driven development roadmap. Each phase delivers a functional, testable milestone before expanding complexity.

## Phase 1: Foundation — Completed

- Monorepo tooling (`pnpm` workspaces)
- TypeScript strict configuration
- Shared contracts package (`@archlens/shared`) with Zod schemas
- ESLint and Prettier setup

## Phase 2: Repository Ingestion & Deterministic Analysis — Completed

- Bounded GitHub REST API ingestion (recursive Git Trees, no cloning)
- 10,000-item tree bound and 256 KB landmark file size bound
- Rate-limit detection and user recovery guidance
- Deterministic file categorizer and landmark detector
- Manifest analysis for tech stack detection (`package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`)
- Monorepo and architectural pattern detection
- Structural metrics calculation (languages, file categories, file size distribution)
- PostgreSQL storage with Drizzle ORM and idempotent upserts on `(owner, name)`
- Synchronous REST API in Fastify
- Interactive React web explorer UI with real-time tree filter and safe `react-markdown` preview

## Phase 3: Grounded AI Explanation Layer & Caching — Completed

- Backend AI provider abstraction (`IAIProvider`) in `apps/api`
- Google Gemini implementation (`GeminiAIProvider`) using `@google/genai` (default: `gemini-3.8-flash`)
- Deterministic mock provider (`MockAIProvider`) with dynamic multi-language grounding for offline development and testing
- Provider factory (`AIProviderFactory`) with automatic fallback when API keys are absent
- Prompt-injection defense: bounded context (2,000 chars) and delimiter-sanitized `<untrusted_content>` wrapping via `ContextBuilder`
- Grounded explanation topics: Overview, Architecture & Patterns, Tech Stack Synergy, Runtime Entrypoints
- Deterministic post-validation (`EvidenceValidator`): Audits all AI-generated citations against verified Phase 2 facts to prevent hallucinated references
- Citation-backed evidence ties claims directly to real manifests, files, patterns, and metrics
- PostgreSQL explanation caching (`ai_explanations`) keyed on `(analysis_id, topic, COALESCE(target, ''))` for zero-token replay
- Fastify route: `POST /api/repositories/:owner/:repo/explain` with structured error handling and rate-limit recovery
- Interactive React UI: `AIInsightsView` tab with topic controls, executive summary, takeaways, and evidence badges

## Phase 4: Semantic Repository Retrieval — Completed

- Line-aware chunking engine (`CodeChunker`): 50-line chunks, 10-line overlap, skips binary/vendor/lockfiles/minified files, strict caps (max 100 files, max 500 chunks, 256 KB file cap)
- Dual-mode vector persistence: PostgreSQL `code_chunks` table supporting native `pgvector` HNSW vector distance search with an automatic in-memory cosine fallback when the extension is unavailable
- Embedding provider abstraction (`IEmbeddingProvider`) in `apps/api`
- Google Gemini embedding provider (`GeminiEmbeddingProvider`) using `gemini-embedding-2` via `@google/genai` (15s timeout, rate limit mapping)
- Deterministic mock embedding provider (`MockEmbeddingProvider`) generating 768-dimensional normalized L2 vectors for 100% offline development and testing
- Embedding provider factory (`EmbeddingProviderFactory`) dispatching Gemini, deterministic `MockEmbeddingProvider`, or `DisabledEmbeddingProvider` (`EMBEDDING_PROVIDER=none` / `AI_DISABLED=true`)
- Retrieval Service (`RetrievalService`): Repository-scoped and analysis-scoped semantic indexing and search with metadata filtering (`pathPrefix`, `category`), score ranking, and execution timing
- AI Explanation enhancement: Semantic retrieval feeds relevant code slices into AI explanation prompts (`ContextBuilder`) inside delimiter-sanitized `<untrusted_content>` tags while preserving deterministic fact supremacy
- Evidence grounding: `EvidenceValidator` remains strictly authoritative over all retrieved context and AI claims
- Zero code execution: Repository code is never executed during semantic indexing or retrieval
- Fastify search route: `POST /api/repositories/:owner/:repo/search` with structured error handling and validation
- Interactive React UI: `SemanticSearchView` tab with query bar, example suggestions, category dropdown, limit selector, score badges, line ranges, and direct navigation to file contents
- Operational fallback path: Default local dev environment uses standard PostgreSQL with relational in-memory cosine fallback; production evaluation requires `pgvector`-enabled PostgreSQL and real Gemini embeddings

## Phase 5: Product Refinement & UI/UX Quality — Completed

- Reusable design token and UI primitive component system (`Button`, `Card`, `Badge`, `Input`, `Select`, `Skeleton`, `EmptyState`) in `apps/web/src/components/ui/` with zero external component library bloat
- Developer onboarding shell featuring a 3-pillar architectural overview for first-time visitors, system status indicators, and 5 curated quick presets (`fastify/fastify`, `facebook/react`, `gin-gonic/gin`, `tokio-rs/tokio`, `tiangolo/fastapi`)
- Refined deterministic Explorer: collapsible folder file tree with search filter and match counter, accessible modal landmark viewer with Escape-key / backdrop dismiss and clipboard copy feedback, stacked language composition bar with tooltips, and categorized tech stack grid with confidence and manifest evidence
- Grounded AI Insights refinement: prominent fact-supremacy disclaimer banner, 4 topic selector buttons with descriptions, target path input with Enter-key trigger, multi-card skeleton loaders, PostgreSQL cache hit badge vs freshly generated badge, and grounded evidence citations with direct landmark view links
- Semantic Search refinement: natural language query input with clear button, category filter dropdown, limit selector, snippet copy buttons, similarity score badges, and a collapsible disclosure drawer explaining the local "Relational Cosine Fallback" behavior
- Accessibility and responsive engineering: tested at 320px, 375px, 768px, 1024px, and 1440px viewports; full WAI-ARIA tab semantics (`role="tablist"`, `role="tab"`, `role="tabpanel"` with `tabIndex={0}`), focus visibility rings, `prefers-reduced-motion` compliance, and smooth horizontal tab scrolling with `scrollbar-none`
- Hardened analyzer entrypoint discovery: updated `TEST_PATTERNS` to include `fixtures/`, `__fixtures__/`, and `__mocks__/`, and updated `detectLandmark` to reject test fixtures from being detected as primary entrypoints or production landmarks, ensuring monorepos like `facebook/react` surface genuine package entrypoints (`packages/react/index.js`, etc.)

## Phase 6: Client-Agnostic Sandboxed Execution & Live Preview Subsystem — Completed

- Client-agnostic execution engine: Reusable backend capability in `apps/api` and contracts in `packages/shared`, designed to serve Web, future VS Code extensions, and future browser extensions identically.
- Centralized sandbox policy (`SandboxPolicy`): Strict limits enforced (max 25 files, 500 KB per file, 2 MB total workspace, 5,000ms default / 10,000ms max timeout, 64 KB output buffer).
- Isolated workspace lifecycle (`WorkspaceManager`): Ephemeral sandbox directory provisioned under `/tmp/archlens-sandboxes/<uuid>` with restrictive `0o700` directory and `0o600` file permissions; strict rejection of directory traversal (`..`, absolute paths, null bytes); immediate cleanup upon completion.
- Environment sanitization: Stripped `SAFE_ENV` provided to child processes (`PATH`, `NODE_ENV=production`, `HOME=/tmp`), ensuring zero host secrets (`GITHUB_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`) or host user environment variables are inherited.
- Process group termination (`ProcessSandboxRunner`): Child processes spawned as detached process group leaders. Timeouts trigger full process tree termination via `process.kill(-child.pid, 'SIGKILL')`.
- Bounded stream collector (`OutputCollector`): Hard 64 KB buffer limit on stdout and stderr with explicit truncation notice.
- Initial hardened profiles: `node-script` (standalone JavaScript/Node entrypoints) and `static-web` (HTML/CSS/JS frontend entrypoints).
- Structured refusal taxonomy: Deny-by-default execution policy that safely refuses unsupported projects (Python, Go, Rust, Java, C++, Ruby, etc.) or missing entrypoints with structured reasons (`unsupported_runtime`, `missing_entrypoint`, `unsafe_project`, `exceeded_bounds`).
- Isolated live static preview: Ephemeral preview workspaces with 15-minute TTL served via `GET /api/preview/:executionId/*` with strict path confinement, MIME type resolution, and Content Security Policy (`default-src 'self'`). Rendered in sandboxed iframes.
- Execution history observability: PostgreSQL `repository_executions` logging execution ID, profile, status, exit code, duration, refusal reason, and timestamp.
- Fastify REST API: `GET /api/repositories/:owner/:repo/eligibility`, `POST /api/repositories/:owner/:repo/execute`, `GET /api/preview/:executionId/*`.
- Interactive web UI: `Run & Preview` tab (`ExecutionView`) with real-time eligibility determination, profile selector, entrypoint dropdown, argument input, timeout controls, execution metadata bar, monospace console output, and responsive live iframe preview.
- Rigorous automated verification: 126 unit and live sandbox integration tests (testing real process spawning, zero secret inheritance, process group SIGKILL, output truncation, and static preview resolution).

## Phase 7: Production Hardening, Deployment & Scale — Completed

- Formal versioned Drizzle migrations (`apps/api/drizzle/`) and dedicated migration runner (`pnpm --filter @archlens/api db:migrate`, `db:check`) decoupled from API startup DDL
- In-memory category-partitioned rate limiting (`@fastify/rate-limit`), `TRUST_PROXY` handling, and standardized `ApiError` responses
- Separate `/health/liveness` and `/health/readiness` probes plus graceful 10-second `SIGTERM`/`SIGINT` shutdown
- Multi-stage unprivileged Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`) and `docker-compose.yml` local simulation stack (`pgvector/pgvector:pg16` on host port `5433`, one-shot `migrator`, `ENABLE_UNSAFE_DEV_SANDBOX=false` by default)
- GitHub Actions CI (`validate` + `docker` jobs) running lint, typecheck, migrations, mock-AI DB tests, `db:check`, and Docker build validation

## Post-v1 Quality, Comprehension & Resilience Milestones (PRs #1–#6) — Completed

- **PR #1 (Analysis, Retrieval & Resilience Hardening):** Bounded single-flight chunk indexing, `lexical | semantic | hybrid` retrieval fallbacks, `TRUST_PROXY`, `ExplanationRunner` async insights (`GET .../insights/:topic`), and host execution disabled by default (`ENABLE_UNSAFE_DEV_SANDBOX=false`).
- **PR #2 (Independent AI Failover Verification):** Added `OpenAICompatibleProvider`, `ResilientFallbackProvider`, and `CircuitBreaker`, verified via deterministic local mock HTTP tests (not against a live independent provider) alongside `scripts/ai-smoke.ts` diagnostics.
- **PR #3 (Evidence-Linked *Start Here* Reading Order):** Grounded `architecture.readingGuidance` items in verified manifest, structure, and convention evidence (`evidence` and `evidenceSource`) with accurate `Dockerfile` vs. `docker-compose.yml` rationales.
- **PR #4 (Commit-Pinned Interactive Landmark Navigation & Code Peek):** Added commit-pinned `ref` previews, bounded excerpt mode (`mode`, `startLine`, `maxLines`), Prev/Next reading-order stepping, Semantic Search line highlighting, and pure-React lexical syntax highlighting (`codeTokenizer.ts`, `landmarkCache.ts`).
- **PR #5 (Multi-Repo Deterministic Analyzer Hardening):** Deduplicated workspace globs, filtered barrel/config noise from primary entrypoints, and hardened Python, Go, and Rust ecosystem guidance across diverse repositories.
- **PR #6 (Gemini Model Lifecycle & Fallback Chain Hardening):** Replaced retiring `gemini-3.7-flash` default fallback with `gemini-3.6-flash`, left `GEMINI_TERTIARY_MODEL` optional/blank by default, enabled single-key fallback model reuse, added `'OFF'`/`'NONE'`/blank `thinkingConfig` opt-out, classified `404` as `model_not_found` (skipping dead-model retries and tripping Gemini's `CircuitBreaker`), and enforced `AI_DISABLED=true` / `'none'` across factories and `/api/capabilities`.

## v1.1.0 — Shipped

- **Deterministic Architecture Map (`?tab=map`):** Layered Precision Blueprint graph (`buildArchitectureGraph`) built strictly from verified Phase 2 analysis facts (`workspaces`, `primaryEntrypoints`, `keyLandmarks`, `techStack`), with layer visibility toggles and a node inspector.
- **Interactive Grab-to-Pan & Cursor-Anchored Zoom:** Smooth native pointer-event canvas panning (`cursor-grab` / `cursor-grabbing` with drag-vs-click threshold protection) and wheel/pinch zooming anchored to the cursor (`mapViewport.ts`), alongside `-`, `100%`, `+`, and `Fit` toolbar controls.
- **One-Click Architecture Exports:** Deterministic Mermaid `flowchart TD` copy/download (`.mmd`) and standalone dark-blueprint `.svg` export (`serializeGraphToMermaid`, `serializeGraphToSvg`).
- **Unified In-App Code Peek Citations:** Line-range citation parsing (`citationSelection.ts`) and consistent in-app `FileCode2` Code Peek affordances across *Start Here*, AI Insights, Semantic Search, and Architecture Map.
- **Commit-Pinned HTTP Caching:** Strict `Cache-Control: public, max-age=3600, immutable` on `GET /api/repositories/:owner/:repo/landmark-content` when explicitly pinned to a 40-character commit SHA (`no-cache` for omitted, branch, or short refs).

## v1.2.0 — Shipped

- **Shared Architecture Graph & `ARCHITECTURE.md` Onboarding Brief Engine (`@archlens/shared`):** Consolidated `buildArchitectureGraph` and `serializeGraphToMermaid` in `@archlens/shared` alongside `buildOnboardingBrief(analysis)` for deterministic, evidence-linked `ARCHITECTURE.md` synthesis with embedded Mermaid diagrams.
- **One-Click `ARCHITECTURE.md` Web Export:** Added Copy and Download `ARCHITECTURE.md` actions to `RepoHeader` and bumped UI version badges to `v1.2.0`.
- **Local Stdio MCP Server (`packages/mcp`, `@archlens/mcp`):** Built an HTTP-backed Model Context Protocol stdio server (`ARCHLENS_API_URL`, default `http://localhost:3000`) registering 8 tools (`analyze_repository`, `get_latest_analysis`, `get_architecture_map`, `generate_onboarding_brief`, `peek_code`, `search_repository`, `list_recent_repositories`, `get_capabilities`) with pure JSON-RPC stdout (`console.error`-only diagnostics) and automatic `commitSha` resolution on `peek_code`.

## v1.3.0 — Shipped

- **Modular Per-Ecosystem Analyzer Plugins (`node`, `python`, `go`, `rust`):** Extracted language-specific tech stack, workspace, and declared/idiomatic entrypoint rules into `apps/api/src/services/analyzer/ecosystems/` while normalizing Dockerfile `FROM` evidence.
- **Bounded Zero-Clone Static Import Graph & Hub Hotspots:** Added `selectSourcePathsToFetch` (up to 20 prioritized non-test source files `<= 128 KB`), pure multi-language static import resolution (`extractImportGraph` for Node/TS, Python, Go, and Rust), and `architecture.importGraph` persisted transparently inside existing `analyses.architecture` `jsonb` rows with zero Drizzle migrations.
- **Full-Stack Hotspot Surfacing:** Enriched `@archlens/shared` architecture graph edges (`imports`), `ARCHITECTURE.md` onboarding briefs, Web UI (`ArchitectureView` clickable hotspots, `ArchitectureMapView` inspector counts & `imports` edges, singular `1 file` grammar), and `@archlens/mcp` (`get_import_hotspots`).

## v2.0.0 — Shipped

- **Persistent Background Jobs (`background_jobs`, `GET /api/jobs`):** Drizzle-migrated `background_jobs` ledger tracking `semantic_index` and `ai_explanation` runs across server restarts with startup stale-job recovery (`interrupted`) and sanitized failure messages.
- **Ref-Targeted Snapshots & Commit-to-Commit Architecture Diffing (`?tab=diff`, `diff_architecture`):** Added optional `ref` ingestion on `POST /api/analyze` (storing normalized `analyses.ref_label`), `GET .../snapshots`, `GET .../diff` (full SHA or >=7-char prefixes), pure `diffAnalyses` in `@archlens/shared`, Web UI `DiffView` with inline ref ingestion, and the `diff_architecture` MCP tool.
- **Session-Scoped Private Repository PAT Support (`X-GitHub-Token`, `sessionStorage`-only):** Enabled private repository analysis via per-request caller PATs without persisting credentials anywhere on the server (`repositories.is_private`, live GitHub read verification on cached private reads, `Cache-Control: private, no-store`, Fastify Pino header redaction, global `recent`/`jobs` isolation, Web `SessionPatModal`, and optional `ARCHLENS_GITHUB_TOKEN` in `@archlens/mcp`).

## Deferred / Ecosystem Clients — Future

- Asynchronous distributed task queues (Redis/BullMQ) and multi-instance rate limiting/WAF when deployment scale justifies them
- VS Code extension leveraging the client-agnostic API
- Browser extension for inline GitHub repository exploration
- Cross-platform desktop client
