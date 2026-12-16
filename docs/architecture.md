# Architecture

ArchLens is designed around a modular `pnpm` workspaces monorepo, enforcing strict boundary isolation between presentation, domain analysis, persistence, and shared validation contracts.

---

## Monorepo Structure & Boundaries

```
[apps/web] (React + Vite) ──┐
                            ├─► [@archlens/shared] (Zod Contracts, Graph & Domain Types)
[apps/api] (Fastify + ORM) ─┤
                            │
[packages/mcp] (Stdio MCP) ─┘
```

- **`apps/web`**: Lightweight client-side application.
  - Responsible for visualization, search, responsive layout, and document viewing.
  - Communicates with `apps/api` strictly through validated HTTP JSON contracts.
  - Contains zero backend secrets, database drivers, or direct GitHub API integrations.
- **`apps/api`**: Server-side engine and orchestration hub.
  - Ingests repository metadata and trees via bounded GitHub REST API calls.
  - Executes the deterministic analysis pipeline (categorization, manifests, tech stack, architecture, metrics).
  - Manages database persistence (PostgreSQL + Drizzle ORM).
  - Holds all environment secrets (`GITHUB_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`).
- **`packages/shared`**: Shared contract layer.
  - Canonical source of truth for Zod schemas (`RepoInputSchema`, `AnalysisResultSchema`, `LandmarkContentSchema`, `ExplainRequestSchema`, `ExplainResponseSchema`, `ApiErrorSchema`).
  - Inferred TypeScript domain types consumed identically by client and server.
  - Pure TypeScript with zero runtime overhead or dependencies beyond Zod.
- **`packages/tsconfig` & `packages/eslint-config`**: Shared build and linting foundations.

---

## Backend Subsystem Architecture (`apps/api`)

The backend is structured into decoupled, single-responsibility modules:

```
apps/api/src/
├── config/
│   ├── env.ts              # Safe .env file resolution & loading
│   └── rate-limit.ts       # Category-partitioned rate limit configuration
├── db/
│   ├── schema.ts           # Drizzle tables (repositories, analyses, ai_explanations, code_chunks, repository_executions, background_jobs)
│   ├── migrate.ts          # Dedicated Drizzle migration runner (pnpm db:migrate)
│   ├── check-drift.ts      # Schema/migration drift checker (pnpm db:check)
│   └── index.ts            # Connection pool configuration, checkDbConnection(), and pgvector detection
├── services/
│   ├── github.service.ts   # Bounded GitHub REST client & rate limit handling
│   ├── landmark-content.ts # Commit-pinned owner/repo/ref/path validation & bounded excerpt parser
│   ├── repository.service.ts # Ingestion orchestration, commit-SHA deduplication & Postgres upserts
│   ├── analyzer/
│   │   ├── ecosystems/        # Per-ecosystem analyzer plugins (node, python, go, rust)
│   │   ├── categorizer.ts     # File categorization & landmark detection
│   │   ├── manifest-selector.ts # Deterministic manifest discovery across monorepos
│   │   ├── source-selector.ts # Bounded prioritized source selection for static import graph
│   │   ├── import-graph.ts    # Multi-language static import resolution & hub hotspot detection
│   │   ├── tech-stack.ts      # Manifest & tree-based tech stack detection
│   │   ├── architecture.ts    # Monorepo, pattern detection & evidence-linked readingGuidance
│   │   ├── metrics.ts         # Structural and language metrics
│   │   └── index.ts           # Orchestrator producing AnalysisResult
│   ├── ai/
│   │   ├── provider.interface.ts # IAIProvider, AIRateLimitError, AITemporaryUnavailableError
│   │   ├── provider.factory.ts   # Provider instantiation, AI_DISABLED/'none', DisabledAIProvider
│   │   ├── circuit-breaker.ts    # Per-provider CLOSED/OPEN/HALF_OPEN circuit breaker
│   │   ├── explanation-runner.ts # In-process async insight job queue & backoff
│   │   ├── sanitize-error.ts     # Secret redaction helper for error messages & logs
│   │   ├── context-builder.ts    # Prompt construction & injection defense
│   │   ├── evidence-validator.ts # Deterministic citation validation
│   │   ├── ai.service.ts         # Orchestration, insights status & PostgreSQL caching
│   │   ├── embeddings/
│   │   │   ├── embedding.interface.ts # IEmbeddingProvider contract
│   │   │   ├── embedding-provider.factory.ts # Factory dispatch, AI_DISABLED/'none', DisabledEmbeddingProvider
│   │   │   ├── gemini-embedding.provider.ts # gemini-embedding-2
│   │   │   └── mock-embedding.provider.ts # Deterministic 768-dim L2 vector generator
│   │   └── providers/
│   │       ├── gemini.provider.ts            # Google Gemini (@google/genai) + 404/single-key fallback
│   │       ├── openai-compatible.provider.ts # Independent OpenAI-compatible fallback (mock-HTTP verified)
│   │       ├── resilient-fallback.provider.ts# Multi-provider coordinator + circuit breaker wiring
│   │       └── mock.provider.ts              # Deterministic offline heuristic
│   ├── retrieval/
│   │   ├── chunker.ts            # Line-aware code & doc chunking engine
│   │   └── retrieval.service.ts  # Hybrid, semantic, relational cosine & lexical search
│   └── sandbox/
│       ├── types.ts              # ISandboxRunner and execution options interfaces
│       ├── policy.ts             # Centralized sandbox limits, clampTimeout, SAFE_ENV
│       ├── output-collector.ts   # Bounded 64 KB stdout/stderr stream collector
│       ├── workspace-manager.ts  # Ephemeral /tmp workspace lifecycle & preview resolver
│       ├── eligibility.ts        # Execution eligibility & refusal taxonomy detector
│       ├── process-runner.ts     # ProcessSandboxRunner with process group SIGKILL
│       └── execution.service.ts  # Execution orchestration & DB logging
├── routes/
│   ├── capabilities.routes.ts # Runtime capability flags (/api/capabilities)
│   ├── health.routes.ts       # Liveness & readiness probes (/health/*)
│   ├── repository.routes.ts   # Analysis, recents & bounded landmark Code Peek routes
│   ├── ai.routes.ts           # Grounded explanations (/explain) & async insights (/insights/:topic)
│   ├── search.routes.ts       # Search (/search) & async indexing (/index, /index-status)
│   ├── jobs.routes.ts         # Persisted background job ledger (/api/jobs)
│   └── execution.routes.ts    # Opt-in eligibility, execution & preview routes (disabled by default)
└── server.ts                  # App factory, CORS, redaction logger & startup bootstrap
```

---

## Architectural Invariants

1. **No Blind Cloning:** Repositories are analyzed via bounded REST API ingestion of tree and manifest data. Full repository cloning is disabled by design.
2. **Deterministic Baseline:** All tech stack detections and metrics are calculated deterministically from verified source manifests and tree patterns.
3. **Idempotent Storage:** Repositories are keyed on `(owner, name)` with conflict-safe upserts, ensuring duplicate ingestion runs remain consistent.
4. **Isolated & Resilient AI Layer (PRs #2 & #6):** The AI reasoning layer is strictly confined to `apps/api` behind `IAIProvider`, `ResilientFallbackProvider`, and per-provider `CircuitBreaker` instances (`GeminiAIProvider` with `404` `model_not_found` handling & single-key fallback reuse -> `OpenAICompatibleProvider` verified via deterministic mock HTTP tests). AI consumes already-verified Phase 2 facts, validates every citation via `EvidenceValidator`, and caches results in PostgreSQL. When `AI_DISABLED=true` or `AI_PROVIDER=none`, `DisabledAIProvider` and `DisabledEmbeddingProvider` ensure all deterministic analysis, *Start Here* reading guidance, Code Peek, and baseline lexical/tree search continue working without AI.
5. **Multi-Mode Retrieval Augmentation:** Deterministic Phase 2 facts remain the sole authoritative source of truth. Search supports `lexical`, `semantic`, and `hybrid` modes across `pgvector` HNSW (`pgvector/pgvector:pg16`), relational in-memory cosine fallback, and chunk/tree lexical fallbacks (`chunk_lexical`, `unindexed_tree`). Ingested repository code is never executed.
6. **Evidence-Linked *Start Here*, Interactive Code Peek & Multi-Repo Analyzer Hardening (PRs #3–#5):** The deterministic analyzer produces evidence-linked `readingGuidance` (`architecture.ts`), deduplicates workspace globs, and filters barrel/test-fixture noise (`categorizer.ts`). In `apps/web`, `LandmarkViewer` provides commit-pinned bounded Code Peek with Prev/Next reading-order stepping, LRU excerpt caching (`landmarkCache.ts`), and pure-React lexical syntax highlighting (`codeTokenizer.ts`), gated alongside optional capabilities via `GET /api/capabilities`.
7. **Client-Agnostic Sandboxed Execution (Phase 6 Complete):** Untrusted repository code evaluates exclusively inside ephemeral sandbox environments isolated from the host server. The child execution environment is stripped of all host environment variables and secrets (zero access to `GITHUB_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`). Workspaces are provisioned under `/tmp/archlens-sandboxes/<uuid>` with bounded limits (max 25 files, 500 KB per file, 2 MB total) and purged upon completion. Process group leaders terminate all spawned descendants on timeout (`process.kill(-pid, 'SIGKILL')`). Static HTML/CSS/JS previews are served with strict Content Security Policy (`default-src 'self'`) in sandboxed iframes with path traversal defense. The subsystem is 100% client-agnostic, consumable by Web, CLI, and future extensions.
8. **Deferred Clients (Phase 8+):** Browser extensions and VS Code extensions will act as consumers of the existing `apps/api` and `@archlens/shared` layers without backend architectural modifications.
9. **Decoupled Database Migrations (Phase 7):** Application startup does not perform schema-creation DDL or run migrations. Schema versioning is managed through formal, versioned Drizzle migrations (`apps/api/drizzle/`) executed via `pnpm --filter @archlens/api db:migrate` prior to release deployment. Startup performs fail-fast connectivity verification (`checkDbConnection()`) only.
10. **In-Memory Rate Limiting & Resilience (Phase 7.3):** Single-instance deployments enforce in-memory rate limiting via `@fastify/rate-limit` partitioned by endpoint category (`analyze`: 10/min, `execute`: 10/min, `explain`: 20/min, `search`: 30/min, `general`: 120/min). Health check endpoints (`/health`, `/health/liveness`, `/health/readiness`) bypass rate limits. All 429 errors conform strictly to the standardized `ApiError` schema. In-memory limiting provides single-instance denial-of-service protection; distributed limiting can be introduced at the ingress or gateway layer if horizontal scaling requires it.
11. **Health Probes & Structured Observability (Phase 7.3):** Independent health probes distinguish between liveness (`GET /health/liveness` — process running, no external dependencies) and readiness (`GET /health/readiness` — database connectivity verified via `SELECT 1`, returning 503 on failure without exposing database credentials or raw error details). Structured Pino logging logs correlation IDs (`x-request-id`), methods, routes, status codes, and durations, with strict redaction of API keys, GitHub tokens, cookies, authorization headers, passwords, and secrets. Full repository code dumps and full AI prompts are never logged.
12. **Graceful Shutdown & Truthful Sandbox Kill Switch (Phase 7.3):** Clean OS signal handling (`SIGTERM`, `SIGINT`) executes a bounded 10-second shutdown: stopping incoming HTTP requests, terminating active sandbox child processes, purging ephemeral preview workspaces, and closing the PostgreSQL connection pool. The canonical `ENABLE_UNSAFE_DEV_SANDBOX` toggle (and legacy `ENABLE_SANDBOX`) defaults to disabled (`false`) across all environments. The execution subsystem is a restricted host-process model (stripped env, V8 heap clamp, path confinement, process-group SIGKILL), NOT kernel-level microVM or container isolation. When disabled, execution and preview routes are not registered.
13. **Provider-Agnostic Containerization (Phase 7.4):** Independent multi-stage Docker images decouple building from running. The API container (`apps/api/Dockerfile`) builds on `node:20-alpine`, runs as an unprivileged user (`node`, UID 1000), executes pre-compiled TypeScript artifacts, pre-provisions scratch directories with restricted permissions (`0o700`), and embeds liveness Docker healthchecks. The Web container (`apps/web/Dockerfile`) serves compiled Vite static assets using unprivileged Nginx on port 8080 with gzip compression, asset caching, native SPA HTML5 history routing fallback, and reverse-proxies `/api/` to the backend. Docker Compose (`docker-compose.yml`) provides local full-stack simulation with `pgvector/pgvector:pg16` mapped to `127.0.0.1:5433->5432`, a persistent named volume (`archlens_pgdata`), and an explicit one-shot migration runner (`migrator`) executing before the API starts.
14. **In-Process Async Queues & Explicit Scaling Boundaries:** Bounded ingestion and analysis run synchronously via REST, while AI insight generation (`ExplanationRunner`) and chunk indexing (`POST .../index`) run in bounded in-process async queues backed by persisted PostgreSQL `background_jobs` (with stale `running` job recovery on startup), requiring no external Redis or BullMQ infrastructure. Distributed task queues, multi-instance rate limiting, multi-user accounts, and microVM isolation remain intentionally deferred until deployment scale justifies them.
