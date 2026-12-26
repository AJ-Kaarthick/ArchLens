# ArchLens

> **Instant, deterministic architectural comprehension for GitHub repositories.**

ArchLens is an open-source platform that enables developers, contributors, and technical teams to explore and understand GitHub codebases quickly—without cloning, installing language runtimes, or manually configuring local environments.

---

## Project Status

**Current Status:** ArchLens v2.0.0 — Production Ready.

ArchLens features a fully functional, deterministic repository analysis engine (with evidence-linked *Start Here* reading guidance and commit-pinned Interactive Landmark Code Peek), paired with an optional, grounded AI reasoning layer with multi-tier fallback, intelligent code chunking with hybrid/semantic/lexical search (`pgvector` with relational cosine and lexical fallbacks), a refined, accessible React developer explorer, an optional host execution and live preview subsystem (`ENABLE_UNSAFE_DEV_SANDBOX=false` by default across all environments), production-ready Drizzle migrations, in-memory rate limiting, and unprivileged Docker containerization.

---

## Showcase

### 1. Interactive Architecture Map
Layered deterministic dependency graph with node inspector and module import hotspots.

![Interactive Architecture Map](docs/screenshots/architecture-map.png)

### 2. Commit-Pinned Code Peek
Syntax-highlighted, evidence-backed source inspection pinned to the analyzed commit SHA.

![Commit-Pinned Code Peek](docs/screenshots/code-peek.png)

### 3. Commit-to-Commit Architecture Diff
Deterministic file, size, workspace, and static import-edge deltas across stored snapshots.

![Commit-to-Commit Architecture Diff](docs/screenshots/commit-diff.png)

### 4. Grounded AI Insights
PostgreSQL-cached architectural summaries backed by verified repository evidence.

![Grounded AI Insights](docs/screenshots/ai-insights.png)

---

## The Problem ArchLens Solves

Gaining a quick, accurate mental model of a new or unfamiliar repository is traditionally painful:

- **Blind cloning overhead:** Downloading multi-gigabyte git histories just to inspect architecture or manifests.
- **Environment friction:** Requiring specific language toolchains, SDK versions, or container daemons just to evaluate a project.
- **AI hallucination risks:** Off-the-shelf LLMs routinely guess project dependencies, hallucinate outdated patterns, and misstate repository structures when ungrounded.

ArchLens solves this by establishing a **factual, deterministic baseline** as its primary product. It analyzes the actual repository tree, parses package manifests, extracts framework versions, detects monorepo layouts, categorizes file types, generates an evidence-linked *Start Here* reading order, supports commit-pinned Landmark Code Peek, and calculates exact language metrics before any AI reasoning occurs. All core deterministic features—repository analysis, architectural landmarks, *Start Here* reading guidance, Code Peek, and baseline lexical/tree search—work completely without any AI provider (`AI_DISABLED=true` or `AI_PROVIDER=none`). AI reasoning is an optional enhancement strictly constrained to explaining verified facts with verifiable evidence citations audited by `EvidenceValidator`. Semantic retrieval augments reasoning by locating relevant code slices without altering structural facts. Host-process execution is restricted and disabled by default across all environments (`ENABLE_UNSAFE_DEV_SANDBOX=false`).

---

## What Works Today (v2.0.0)

- **Bounded GitHub Ingestion:** Fetches repository metadata and recursive file trees via the GitHub REST API v3 without git cloning.
- **Safety Bounds:** Enforces a strict 10,000-item tree bound, 256 KB landmark file preview bound, max 100 files, and max 500 code chunks per repository.
- **Rate-Limit Resilience:** Transparently detects GitHub API 403/429 limits, calculates exact reset timestamps from response headers, and returns structured recovery instructions.
- **Deterministic Tech Stack Detection:** Accurately extracts dependencies, build systems, styling engines, test runners, and database libraries from manifests (`package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`, etc.) with confidence levels and source evidence.
- **Architecture Pattern Detection:** Automatically identifies monorepo tools (`pnpm`, `Turborepo`, `Nx`, `Lerna`), workspace packages, client-server separation, layered service directories, and primary entrypoints.
- **Hardened Entrypoint, Landmark & Multi-Repo Analyzer Detection:** Explicitly excludes test fixtures, mocks, barrel files, and test directories (`fixtures/`, `__fixtures__/`, `__mocks__/`, `tests/`) from being classified as primary entrypoints or production landmarks, deduplicates workspace globs, and refines Python/Go/Rust ecosystem guidance so both single-package repos and monorepos like `facebook/react` surface real entrypoints (`packages/react/index.js`, etc.).
- **Evidence-Linked *Start Here: Recommended Reading Order*:** Generates a deterministic `architecture.readingGuidance` sequence grounded in verified manifest declarations, repository structure, and language conventions (`evidence` and `evidenceSource`).
- **Commit-Pinned Interactive Landmark Navigation & Bounded Code Peek:** Opens landmarks and reading-order steps pinned to the analyzed `commitSha` in `LandmarkViewer` with Prev/Next reading-order stepping, bounded excerpt retrieval (`mode`, `startLine`, `maxLines`), line-number gutters, Semantic Search line highlighting, and dependency-free pure-React lexical syntax highlighting.
- **Interactive Architecture Map (`?tab=map`) & Grab-to-Pan Canvas:** Pure-TypeScript layered Precision Blueprint graph (`buildArchitectureGraph` in `@archlens/shared`), native pointer grab-to-pan (`cursor-grab` / `cursor-grabbing`), cursor-anchored wheel/pinch zoom (`mapViewport.ts`), layer visibility toggles, interactive node inspector with Code Peek, one-click Mermaid (`.mmd`) / standalone `.svg` exports, and immutable `Cache-Control` headers for explicit 40-character commit SHA refs on `/landmark-content`.
- **One-Click `ARCHITECTURE.md` Onboarding Brief:** Copy or download a deterministic, copy-paste-ready `ARCHITECTURE.md` onboarding brief (`buildOnboardingBrief` in `@archlens/shared`) combining repository metadata, workspaces, *Start Here* reading order, entrypoints, landmarks, tech stack, structural metrics, static import hotspots, and an embedded Mermaid diagram.
- **Modular Per-Ecosystem Analyzers & Bounded Static Import Graph (`v1.3.0`):** Dedicated `node`, `python`, `go`, and `rust` analyzer plugins under `apps/api/src/services/analyzer/ecosystems/` paired with zero-clone bounded static import extraction (up to 20 prioritized non-test source files `<= 128 KB`) and hub hotspot ranking (`architecture.importGraph`) with graceful rate-limit/error fallback.
- **Session-Scoped Private Repo PATs, Commit-to-Commit Architecture Diff & Persistent Background Jobs (`v2.0.0`):** Unlock private GitHub repositories per browser tab via `sessionStorage` (`X-GitHub-Token`, never stored in PostgreSQL or logs), compare any two analyzed snapshots (`?tab=diff`, `POST /api/analyze` with `ref`, `GET .../snapshots`, `GET .../diff`), and track durable semantic indexing & AI explanation jobs across restarts (`background_jobs`, `GET /api/jobs`).
- **Local Stdio MCP Server (`@archlens/mcp`):** Model Context Protocol stdio server under `packages/mcp` exposing 10 deterministic tools (`analyze_repository`, `get_latest_analysis`, `get_architecture_map`, `generate_onboarding_brief`, `get_import_hotspots`, `diff_architecture`, `peek_code`, `search_repository`, `list_recent_repositories`, `get_capabilities`) over HTTP against `ARCHLENS_API_URL` (with optional `ARCHLENS_GITHUB_TOKEN` session header forwarding).
- **Structural Metrics:** Computes language breakdowns, file category distributions, total bytes, and identifies top 10 largest files.
- **Semantic, Hybrid & Lexical Code Retrieval:** Line-aware chunking engine (50 lines per chunk, 10-line overlap) for source, doc, and config files with `lexical`, `semantic`, and `hybrid` search modes, metadata filtering (category and limit in the UI; `pathPrefix` at the API level), similarity score ranking, and execution timing—operating purely on indexed text slices without executing repository code.
- **Multi-Tier Search & Vector Persistence:** PostgreSQL `code_chunks` table supporting native `pgvector` (HNSW cosine distance) when the extension is available, with automatic relational in-memory cosine fallback and chunk/tree lexical fallbacks (`chunk_lexical`, `unindexed_tree`) when embeddings are unavailable or unindexed.
- **Embedding Provider Abstraction:** Flexible backend interface (`IEmbeddingProvider`) supporting Google Gemini (`gemini-embedding-2` via `@google/genai`), a deterministic `MockEmbeddingProvider` for offline development and testing, and `DisabledEmbeddingProvider` when `AI_DISABLED=true` or `EMBEDDING_PROVIDER=none`.
- **Grounded AI Explanation Layer:** Generates fact-backed architectural explanations across four distinct topics: Repository Overview, Architecture & Patterns, Tech Stack Synergy, and Runtime Entrypoints, augmented by relevant semantic code slices and asynchronous in-process job execution (`ExplanationRunner`). `EvidenceValidator` remains strictly authoritative over all retrieved context and generated claims.
- **Evidence Citations:** Every AI explanation includes verifiable citations pointing directly to real manifests, landmark files, dependencies, entrypoints, and structural metrics with one-click modal previews.
- **Prompt-Injection Defense:** Untrusted repository content (README, description, and retrieved code chunks) is bounded, sanitized, and isolated inside `<untrusted_content>` tags, preventing malicious repository instructions from subverting AI reasoning.
- **Resilient AI Provider Abstraction & Failover:** `IAIProvider` wrapped by `ResilientFallbackProvider` and per-provider `CircuitBreaker` instances, supporting Google Gemini (`gemini-3.8-flash` primary, `gemini-3.6-flash` default fallback, optional blank tertiary, single-key fallback reuse, conditional `thinkingConfig`, and `404` `model_not_found` circuit-breaker tripping), independent `OpenAICompatibleProvider` fallback (verified via deterministic mock HTTP tests, not against a live independent provider), deterministic `MockAIProvider`, and `DisabledAIProvider` (`AI_DISABLED=true` / `AI_PROVIDER=none`).
- **PostgreSQL Explanation Caching:** Explanations are cached in `ai_explanations` keyed on `(repository_id, commit_sha, topic, target, prompt_version)` for zero-token replay with transparent cache hit indicators.
- **Client-Agnostic Sandboxed Execution:** Reusable backend execution engine in `apps/api` and contracts in `packages/shared`, consumable identically by ArchLens Web, future VS Code extensions, and future browser extensions.
- **Initial Hardened Profiles:** Pluggable execution currently supporting `node-script` (standalone JavaScript/Node scripts) and `static-web` (HTML/CSS/JS frontend preview).
- **Zero Host Secret Leakage:** Child execution runs in a stripped, sanitized environment (`SAFE_ENV`: `PATH`, `NODE_ENV=production`, `HOME=/tmp`) that completely excludes all host credentials (`GITHUB_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`).
- **Process Group Termination & Hard Timeouts:** Spawns detached process groups; timeouts (max 10s) trigger full process tree termination via `process.kill(-child.pid, 'SIGKILL')`.
- **Bounded Output Buffering:** Standard output and standard error streams are collected up to a hard 64 KB limit with clear truncation notices (`OutputCollector`).
- **Ephemeral Workspaces & Filesystem Confinement:** Workspaces are generated under `/tmp/archlens-sandboxes/<uuid>` with restrictive `0o700`/`0o600` permissions and limits (max 25 files, max 500 KB per file, max 2 MB total), purged immediately after node execution.
- **Isolated Static Web Live Previews:** Serves static web previews with strict Content Security Policy (`default-src 'self'`), MIME type resolution, path traversal defense, and isolated iframe sandboxing.
- **Structured Refusal Taxonomy:** Deny-by-default execution policy that safely refuses unsupported languages (Python, Go, Rust, Java, etc.) or missing entrypoints with structured refusal reasons (`unsupported_runtime`, `missing_entrypoint`, etc.).
- **Execution History Logging:** PostgreSQL `repository_executions` logs execution ID, profile, status, exit code, duration, refusal reasons, and timestamps.
- **Fastify REST API:** Synchronous and status-polled endpoints for server capabilities (`GET /api/capabilities`), analysis (`POST /api/analyze`), recent repos (`GET /api/repositories/recent`), latest snapshot (`GET /api/repositories/:owner/:repo/latest`), commit-pinned landmark previews & code peek (`GET /api/repositories/:owner/:repo/landmark-content`), AI explanations & async insights (`POST .../explain`, `GET .../insights/:topic`, `POST .../insights/:topic/retry`), search & background indexing (`POST .../search`, `POST .../index`, `GET .../index-status`), and opt-in execution/preview (`GET .../eligibility`, `POST .../execute`, `GET /api/preview/:executionId/*` when `ENABLE_UNSAFE_DEV_SANDBOX=yes`).
- **Reusable UI Component System:** Clean, zero-dependency design primitives (`Button`, `Card`, `Badge`, `Input`, `Select`, `Skeleton`, `EmptyState`) built directly with Tailwind CSS and Lucide React.
- **Polished Developer Experience & Onboarding:** Persistent application shell, 3-pillar architectural onboarding guide for new visitors, and one-click quick presets (`fastify/fastify`, `facebook/react`, `gin-gonic/gin`, `tokio-rs/tokio`, `tiangolo/fastapi`).
- **Interactive Web Runner UI:** `Run & Preview` tab (shown only when `capabilities.execution` is enabled) with real-time eligibility evaluation, profile selector, entrypoint dropdown, argument input, timeout selector, execution metadata bar, dark monospace console output, and responsive live iframe preview.
- **Refined Explorer & Code Peek Views:** Evidence-linked *Start Here* reading guidance in `ArchitectureView`, collapsible folder file tree with search filtering, commit-pinned `LandmarkViewer` modal with Prev/Next stepping, bounded excerpt vs. full-file loading, line numbers, pure-React syntax highlighting, and backdrop/Escape-key dismissal, stacked language composition bar with tooltips, and categorized tech stack cards.
- **Semantic Search Polish & Transparency:** Query clear button, category filter dropdown, limit selector, snippet copy buttons, similarity score badges, and a collapsible disclosure drawer explaining the local "Relational Cosine Fallback" mode.
- **Accessible & Responsive Architecture:** Full WAI-ARIA tab semantics (`role="tablist"`, `role="tab"`, `role="tabpanel"`), visible focus rings, `prefers-reduced-motion` compliance, and smooth horizontal tab scrolling verified across mobile, tablet, and desktop viewports.

---

## Architecture Overview

ArchLens is built as a TypeScript monorepo managed with `pnpm` workspaces:

```
ArchLens/
├── apps/
│   ├── api/          # Fastify backend service, Drizzle ORM, GitHub ingestion & analyzer
│   └── web/          # React 18 + Vite frontend explorer UI with Tailwind CSS
├── packages/
│   ├── shared/       # Zod contracts, deterministic graph builder, onboarding brief & domain types
│   ├── mcp/          # Local stdio MCP server exposing ArchLens tools over HTTP
│   ├── tsconfig/     # Base TypeScript compiler configuration
│   └── eslint-config/# Shared ESLint and Prettier rules
└── docs/             # Technical specifications, roadmap, and design docs
```

### Ingestion & Analysis Pipeline

```
GitHub Repository URL
       │
       ▼
[GitHub REST API] ──(Bounded Tree & Manifests)──► [Deterministic Analyzer]
                                                          │
       ┌──────────────────────────────────────────────────┴───────────────────────┐
       ▼                                                  ▼                       ▼
Categorization & Landmarks                         Tech Stack Detection            Metrics & Architecture
(source, test, config, etc.)                       (manifests & tree patterns)    (languages, patterns, monorepo)
       │                                                  │                       │
       └──────────────────────────────────────────────────┬───────────────────────┘
                                                          ▼
                                              [Analysis Result Payload]
                                                          │
                                     ┌────────────────────┴───────────────────┐
                                     ▼                                        ▼
                             [PostgreSQL DB]                          [React Web Client]
                       (Idempotent Upsert & History)             (Live Exploration & Markdown)
```

---

## Engineering Decisions & Trade-Offs

| Decision | Choice & Mechanism | Trade-Off / Boundary |
| --- | --- | --- |
| **Zero-Clone Bounded Ingestion** | Fetches GitHub REST trees, manifests, and up to 20 prioritized non-test source files (`<= 128 KB`), pinning every read and Code Peek excerpt to a resolved 40-char `commitSha`. | Avoids multi-GB `git clone` disk exhaustion and host-side git hooks while bounding tree ingestion to 10,000 items. |
| **Deterministic-First, AI-Enhanced** | Per-ecosystem analyzers (`node`, `python`, `go`, `rust`), static import graphs, *Start Here* guidance, and lexical/tree search run with zero AI keys (`AI_DISABLED=true` / `'none'`). | AI explanations are strictly optional enhancements—background-queued via `ExplanationRunner`, audited by `EvidenceValidator`, and cached in `ai_explanations`. |
| **Host Sandbox Off by Default** | Execution & preview routes stay unregistered unless `ENABLE_UNSAFE_DEV_SANDBOX=yes` is explicitly opted in (`false` across all environments). | Deliberate security boundary: a stripped child-process runner lacks kernel/microVM isolation and must not execute arbitrary untrusted repository code by default. |
| **Zero-Persistence Private PATs** | Caller PATs stay in browser `sessionStorage` (or MCP env) and flow per-request via `X-GitHub-Token`, redacted by Pino and excluded from Postgres, logs, and URLs. | Cached private snapshots require live `assertRepositoryAccess` verification and return `Cache-Control: private, no-store`, trading edge cacheability for strict tenant isolation. |
| **Production Reliability Hardening** | Postgres-backed `background_jobs` recovery (marking stale `running` jobs `interrupted` on boot), single-flight analysis deduplication, configurable AI timeout budgets (`AI_PROVIDER_TIMEOUT_MS` / `AI_JOB_TIMEOUT_MS`), and `pgvector` HNSW with explicit fallbacks. | Keeps deployment single-DB without external Redis/BullMQ brokers, while clearly surfacing fallback engines (`relational_cosine`, `chunk_lexical`, `unindexed_tree`). |

---

## Tech Stack

| Layer                      | Technologies                                                                      |
| -------------------------- | --------------------------------------------------------------------------------- |
| **Frontend**               | React 18, Vite 4, Tailwind CSS, Lucide React, `react-markdown`                    |
| **Backend**                | Node.js 20+, Fastify 4, `@fastify/cors`, `postgres.js`                            |
| **Database & Vector**      | PostgreSQL 16 (`pgvector` + relational cosine fallback), Drizzle ORM, Drizzle Kit |
| **Embeddings & AI**        | `@google/genai` (`gemini-embedding-2`, `gemini-3.8-flash` / `gemini-3.6-flash`), `OpenAICompatibleProvider` (mock-HTTP verified), Mock & Disabled Providers |
| **Contracts & Validation** | Zod 3, TypeScript 5 (Strict Mode, ESM)                                            |
| **Workspace & Tooling**    | `pnpm` workspaces, Vitest, ESLint, Prettier                                       |

---

## Supported Analysis Capabilities (Current)

- **Manifest Parsing:**
  - JavaScript/TypeScript: `package.json` (dependencies, devDependencies, workspaces)
  - Rust: `Cargo.toml` (crates, runtimes, web frameworks)
  - Go: `go.mod` (modules, frameworks, ORMs)
  - Python: `pyproject.toml`, `requirements.txt`
- **File Categorization:** Automated classification into `source`, `test`, `config`, `doc`, `asset`, `ci`, and `other`.
- **Landmark & Reading Guidance Recognition:** Identifies project documentation (`README.md`, `LICENSE`), configuration manifests, and primary entrypoints (`src/index.ts`, `main.go`, `server.ts`, `App.tsx` when supported by project structure/config), generating an evidence-linked *Start Here* reading order (`readingGuidance`).
- **Monorepo Detection:** `pnpm-workspace.yaml`, `turbo.json`, `nx.json`, `lerna.json`, and npm/yarn workspaces with deduplicated workspace packages and barrel/config noise filtering.
- **Semantic, Hybrid & Lexical Code Search:** Line-aware chunk indexing with `lexical`, `semantic`, and `hybrid` modes, `pathPrefix` and `category` filtering, and graceful fallbacks.

---

## Getting Started

### Prerequisites

- **Node.js**: `>= 20.0.0`
- **pnpm**: `>= 9.0.0` (`corepack enable` recommended)
- **PostgreSQL**: `>= 15` (Docker recommended; `pgvector/pgvector:pg16` for native vector search)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/AJ-Kaarthick/ArchLens.git
cd ArchLens
pnpm install
```

### 2. Start PostgreSQL

Using Docker with native `pgvector` support (recommended, matching `docker-compose.yml` host port `5433` -> `5432`):

```bash
docker run -d \
  --name archlens-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=archlens \
  -p 127.0.0.1:5433:5432 \
  pgvector/pgvector:pg16
```

_Or with standard PostgreSQL (relational cosine fallback):_

```bash
docker run -d \
  --name archlens-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=archlens \
  -p 127.0.0.1:5433:5432 \
  postgres:16-alpine
```

### 3. Configure Environment Variables

For local development, create your local environment file:

```bash
cp apps/api/.env.example apps/api/.env
```

ArchLens automatically loads `apps/api/.env` at backend startup. In production or containerized environments, system environment variables take precedence.

The backend accepts the following optional environment variables:

| Variable                    | Description                                                                                                                | Default                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `DATABASE_URL`              | PostgreSQL connection string (matches `docker-compose.yml` host port `5433`)                                               | `postgres://postgres:postgres@localhost:5433/archlens` |
| `GITHUB_TOKEN`              | Optional GitHub Personal Access Token (server-side only) to increase REST rate limits from 60 to 5,000 req/hr              | _None_                                                 |
| `AI_DISABLED`               | Set to `'true'` to disable AI insights and embeddings regardless of API key presence                                       | `false`                                                |
| `GEMINI_API_KEY`            | Optional Google Gemini API key (server-side only). When omitted, ArchLens uses Mock providers gracefully                   | _None_                                                 |
| `AI_PROVIDER`               | AI explanation provider override (`gemini`, `openai`, `mock`, `none`). Auto-detects when blank                             | Auto-detect                                            |
| `GEMINI_MODEL`              | Primary Gemini generation model name                                                                                       | `gemini-3.8-flash`                                     |
| `GEMINI_FALLBACK_API_KEY`   | Optional secondary Gemini project API key for fallback tier                                                                | _None_                                                 |
| `GEMINI_FALLBACK_MODEL`     | Gemini fallback generation model name (reuses primary key when distinct and `GEMINI_FALLBACK_API_KEY` is unset)            | `gemini-3.6-flash`                                     |
| `GEMINI_TERTIARY_API_KEY`   | Optional tertiary Gemini project API key for third-tier fallback                                                           | _None_                                                 |
| `GEMINI_TERTIARY_MODEL`     | Optional tertiary Gemini fallback model name (blank/disabled unless explicitly configured)                                 | _Blank (disabled)_                                     |
| `GEMINI_THINKING_LEVEL`     | Thinking level for Gemini (`LOW`, `MEDIUM`, `HIGH`), or `'OFF'`, `'NONE'`, or blank to omit `thinkingConfig`               | `LOW`                                                  |
| `AI_PROVIDER_TIMEOUT_MS`    | Per-attempt timeout in milliseconds for AI providers (`1000`–`120000`)                                                    | `20000`                                                |
| `AI_JOB_TIMEOUT_MS`         | Overall AI explanation deadline in milliseconds (`5000`–`180000`, auto-clamped to `>= min(180000, providerTimeoutMs * 3)`) | `60000`                                                |
| `AI_FALLBACK_BASE_URL`      | Independent OpenAI-compatible fallback base URL (alias: `OPENAI_BASE_URL`)                                                 | `https://api.openai.com/v1`                            |
| `AI_FALLBACK_API_KEY`       | Independent OpenAI-compatible fallback API key (alias: `OPENAI_API_KEY`)                                                   | _None_                                                 |
| `AI_FALLBACK_MODEL`         | Independent OpenAI-compatible fallback model name (alias: `OPENAI_MODEL`)                                                  | `gpt-4o-mini`                                          |
| `EMBEDDING_PROVIDER`        | Embedding provider override (`gemini`, `mock`, `none`). Auto-detects when blank                                            | Auto-detect                                            |
| `GEMINI_EMBEDDING_MODEL`    | Gemini text embedding model name                                                                                           | `gemini-embedding-2`                                   |
| `ENABLE_UNSAFE_DEV_SANDBOX` | Opt-in flag for host-process sandbox execution and preview routes (disabled by default across all environments)            | `false`                                                |
| `PORT`                      | API server port                                                                                                            | `3000`                                                 |
| `HOST`                      | API server host interface                                                                                                  | `0.0.0.0`                                              |

> [!NOTE]
> `GITHUB_TOKEN`, `GEMINI_API_KEY`, `GEMINI_FALLBACK_API_KEY`, `GEMINI_TERTIARY_API_KEY`, and `AI_FALLBACK_API_KEY` are strictly consumed server-side inside `apps/api`. They are never bundled, passed, or exposed to `apps/web` or `packages/shared`. When `GEMINI_API_KEY` is omitted, ArchLens runs 100% offline with `MockAIProvider` and `MockEmbeddingProvider`; when `AI_DISABLED=true` or `AI_PROVIDER=none`, deterministic analysis, *Start Here* reading guidance, Code Peek, and lexical search continue working with AI disabled.

### 4. Run Database Migrations

Apply versioned Drizzle migrations to initialize or update PostgreSQL:

```bash
pnpm --filter @archlens/api db:migrate
```

### 5. Build Workspace Packages

```bash
pnpm -r run build
```

### 6. Run in Development Mode

Run all services concurrently:

```bash
pnpm -r run dev
```

Or run individual apps:

```bash
# Terminal 1: Start API server (port 3000)
pnpm --filter @archlens/api dev

# Terminal 2: Start Web UI (port 5173, proxies /api to port 3000)
pnpm --filter @archlens/web dev
```

Visit **`http://localhost:5173`** in your browser.

### 7. MCP Server Setup (Claude Code / Cursor / Antigravity)

Build the shared and MCP packages, ensure the ArchLens API server is running (default `http://localhost:3000`), and configure your MCP client to launch `packages/mcp/dist/index.js` over stdio:

```json
{
  "mcpServers": {
    "archlens": {
      "command": "node",
      "args": ["/path/to/ArchLens/packages/mcp/dist/index.js"],
      "env": {
        "ARCHLENS_API_URL": "http://localhost:3000",
        "ARCHLENS_GITHUB_TOKEN": "(optional read-only PAT for private repos)"
      }
    }
  }
}
```

---

## Local Production Simulation (Docker Compose)

ArchLens includes a complete local production simulation stack orchestrating PostgreSQL, one-shot migrations, the Fastify API, and the unprivileged Nginx Web client:

```bash
# 1. Validate Docker Compose configuration
docker compose config

# 2. Build production container images
docker compose build

# 3. Start services in detached mode
docker compose up -d

# 4. Check services status & health
docker compose ps

# 5. Access the Web Explorer (SPA with history routing fallback)
open http://localhost:8080

# 6. Stop simulation stack (preserves named volume archlens_pgdata)
docker compose down
```

> [!NOTE]
> `docker-compose.yml` is designed for **local production simulation and verification**, not cloud orchestration. It uses `pgvector/pgvector:pg16` (mapped to `127.0.0.1:5433->5432`), runs database migrations via a dedicated one-shot container (`migrator`) before the API starts, and keeps sandbox execution disabled by default (`ENABLE_UNSAFE_DEV_SANDBOX=false`).

---

## Verification & Code Quality

Run tests, typechecks, and code styling across all workspace packages:

```bash
# Run unit & integration tests (offline fixtures + DB tests)
pnpm -r run test

# Run TypeScript typechecks
pnpm -r run typecheck

# Run ESLint across packages
pnpm -r run lint

# Format code with Prettier
pnpm run format
```

---

## REST API Overview

All payloads and responses are validated via Zod contracts defined in `@archlens/shared`.

### `POST /api/analyze`

Synchronously ingests and analyzes a repository.

- **Payload:** `{ "url": "owner/repo", "ref": "optional-branch-tag-or-sha" }` or `{ "owner": "owner", "repo": "repo", "ref": "optional" }`
- **Headers:** Optional `X-GitHub-Token: <pat>` for private repositories.
- **Response (200):** `AnalysisResult` (metadata, tech stack, architecture, metrics, file tree)
- **Error (429):** Structured `ApiError` with rate limit reset timestamp and actionable tip.
- **Error (403):** `PrivateRepositoryNotSupported` when attempting private repository access without a valid caller `X-GitHub-Token`.
- **Error (404):** Repository or ref not found.
- **Error (400):** Repository tree exceeds 10,000 files, or invalid input.

### `GET /api/repository/latest-analysis`

Retrieves the most recent analysis record.

- **Query Parameters:** `?owner=:owner&repo=:repo` or `?url=:url`
- **Response (200):** `AnalysisResult`
- **Error (404):** No analysis found.

### `GET /api/capabilities`

Reports active optional server capabilities (`{ ai, execution, semanticIndex }`). Respects `AI_DISABLED=true`, `AI_PROVIDER=none`, `EMBEDDING_PROVIDER=none`, and `ENABLE_UNSAFE_DEV_SANDBOX`.

### `GET /api/repositories/recent`

Lists recently analyzed repositories (`?limit=10`).

### `GET /api/repositories/:owner/:repo/latest`

Path-parameter variant of latest analysis retrieval.

### `GET /api/repositories/:owner/:repo/landmark-content`

Safely reads bounded full or excerpt content for a specific repository file (e.g. `README.md` or a *Start Here* landmark), pinned to the analyzed commit SHA when passed.

- **Query Parameters:** `?path=:filePath&ref=:branchOrSha&mode=excerpt|full&startLine=1&maxLines=120`
- **Response (200):** `{ path, name, size, content, encoding, isTruncated, ref?, startLine?, endLine?, totalLines?, excerptTruncated?, isBinary?, language? }`
- **Security:** Owner/repo, git refs, and segments (`..` traversal) are validated (`400`), directories return `422`, and binary assets return `415`.

### `POST /api/repositories/:owner/:repo/explain`

Generates or retrieves a cached grounded AI explanation for an analyzed repository.

- **Payload:** `{ "topic": "overview" | "architecture" | "tech-stack" | "entrypoints", "target": "optional/target/path" }`
- **Response (200):** `ExplainResponse` (summary, markdown explanation, key takeaways, grounded evidence citations, cache status)
- **Caching:** Automatically cached in PostgreSQL; repeated requests return immediately at zero token cost.

### `GET /api/repositories/:owner/:repo/insights/:topic` & `POST .../retry`

Status-based asynchronous insight endpoint (`ready`, `pending`, `failed`, or `disabled` when AI is disabled/unconfigured) backed by in-process `ExplanationRunner`, plus explicit retry scheduling with backoff protection.

### `POST /api/repositories/:owner/:repo/search`

Executes `lexical`, `semantic`, or `hybrid` search over repository code chunks with vector, cosine, or lexical ranking.

- **Payload:**
  ```json
  {
    "query": "postgres connection pool drizzle",
    "limit": 5,
    "pathPrefix": "apps/api",
    "category": "source",
    "mode": "hybrid"
  }
  ```
- **Response (200):** `SearchResponse`
  ```json
  {
    "query": "postgres connection pool drizzle",
    "results": [
      {
        "filePath": "apps/api/src/db/index.ts",
        "chunkIndex": 0,
        "startLine": 1,
        "endLine": 15,
        "content": "...",
        "score": 0.8421,
        "language": "ts",
        "category": "source"
      }
    ],
    "totalMatches": 1,
    "durationMs": 18,
    "fallback": false,
    "engine": "pgvector_hnsw",
    "mode": "hybrid"
  }
  ```
- **Multi-Mode Fallbacks:** Supports native `pgvector_hnsw` when available, `relational_cosine` fallback when `vector` extension is absent, and `chunk_lexical` / `unindexed_tree` fallbacks when embeddings are unavailable or the repository is not yet indexed.
- **UI vs. API Capabilities:** The REST API supports `pathPrefix` filtering (e.g. `apps/api`), whereas the current web UI provides query input, category filtering (`source`, `doc`, `config`), and result limit controls (`3`, `5`, `10`, `20`).

### `POST /api/repositories/:owner/:repo/index` & `GET .../index-status`

Triggers asynchronous background chunking/embedding indexing (`202` queued or `200` already ready) and reports indexing progress (`not_indexed | indexing | ready | failed`).

### `GET /api/repositories/:owner/:repo/snapshots` & `GET .../diff`

Lists stored commit snapshots (`?limit=20`, including optional `refLabel`) and computes deterministic commit-to-commit architectural diffs (`?base=<sha>&head=<sha>`, supporting full 40-char SHAs or unique >=7-char prefixes). Private repositories require a verified `X-GitHub-Token`.

### `GET /api/jobs`

Lists PostgreSQL-backed `background_jobs` (`semantic_index`, `ai_explanation`) ordered by `updated_at DESC` (`?owner=&repo=&jobType=&status=&limit=20`). Private repo jobs are excluded globally and require matching `owner`, `repo`, and verified `X-GitHub-Token` access.

### `GET /health`, `GET /health/liveness`, `GET /health/readiness`

Standardized health probes for container orchestration and monitoring:
- `GET /health/liveness`: Process liveness check returning service status, uptime, and application version `2.0.0`.
- `GET /health/readiness`: Database readiness probe verifying PostgreSQL connectivity.
- `GET /health`: Backward-compatible health probe returning `{ status: "ok", version: "2.0.0" }`.

---

## Current Limits & Bounds

- **Tree Size Bound:** Max 10,000 items. Repositories exceeding this bound or returning a truncated tree are rejected to prevent memory pressure.
- **Landmark File Size Bound:** Max 256 KB. Files larger than 256 KB have their content truncated in previews.
- **Chunking Bounds:** Max 100 candidate files and max 500 chunks per repository snapshot. Chunks are 50 lines with 10-line overlap.
- **Execution Model:** Bounded ingestion and analysis run synchronously via REST, while AI insight polling (`ExplanationRunner`) and chunk indexing (`POST .../index`) run in bounded in-process background queues without requiring external Redis/BullMQ infrastructure.

### Semantic Retrieval & Operational Limitations

1. **Docker Compose vs. Minimal Local PostgreSQL:** `docker-compose.yml` uses `pgvector/pgvector:pg16` (supporting native `pgvector` HNSW search on host port `5433`). When running against a standard PostgreSQL instance without `pgvector` (such as `postgres:16-alpine`), ArchLens automatically falls back to relational in-memory cosine similarity (`Relational Cosine Fallback`), or to `chunk_lexical` / `unindexed_tree` lexical search if embeddings are unavailable or unindexed.
2. **Intentional Graceful Degradation:** The relational fallback is an intentional development and graceful-degradation mechanism. It must **not** be characterized as computationally or architecturally equivalent to production `pgvector` retrieval with HNSW indexing.
3. **Deterministic Mock Embeddings:** In offline development, automated CI suites, or when `GEMINI_API_KEY` is omitted, ArchLens uses `MockEmbeddingProvider`. This provider produces deterministic 768-dimensional normalized vectors via token and n-gram hashing. Its retrieval quality is **not** representative of production semantic-search quality.
4. **Known Retrieval-Quality Limitation:** Under the mock embedding provider and relational cosine fallback, low-confidence, broad, or unrelated search queries may still return results from the indexed chunk set. We make no claim of high semantic accuracy or deep language comprehension under the mock/fallback configuration.
5. **Production Evaluation Requirement:** Rigorous semantic retrieval quality evaluation requires running a PostgreSQL instance with native `pgvector` (e.g., `pgvector/pgvector:pg16`) and configuring a real embedding model (`GEMINI_API_KEY` with `gemini-embedding-2`).
6. **Deterministic Baseline Remains Source of Truth:** Phase 2 deterministic analysis (package manifests, verified git trees, entrypoints, and metrics) remains the sole authoritative source of repository facts. Semantic retrieval serves strictly as a relevance and context-augmentation mechanism—never as a source of truth.
7. **Evidence Grounding Authority:** `EvidenceValidator` remains strictly authoritative over retrieved context; citations must pass Phase 2 grounding checks before persistence or client presentation.
8. **UI Filtering Controls:** The web UI currently exposes category filtering and result-limit controls. It does **not** expose a dedicated Path Prefix input, even though `pathPrefix` is supported by the backend API.
9. **Zero Code Execution:** Repository code is never executed during semantic indexing or retrieval; chunking and vector indexing operate purely on static text slices.

---

## Roadmap

- **[x] Phase 1:** Monorepo Foundation, shared Zod contracts, strict tooling.
- **[x] Phase 2:** Bounded GitHub REST ingestion, deterministic analysis, PostgreSQL persistence, React web explorer.
- **[x] Phase 3:** Grounded AI repository understanding, provider abstraction (Gemini & Mock), deterministic evidence validation, PostgreSQL caching, and interactive AI Insights UI.
- **[x] Phase 4:** Semantic Repository Retrieval (intelligent line-aware chunking, dual-mode pgvector + relational fallback, embeddings, search API & UI).
- **[x] Phase 5:** Product UI/UX refinement, design system primitives, and accessibility hardening.
- **[x] Phase 6:** Client-agnostic sandboxed repository execution and live preview subsystem.
- **[x] Phase 7:** Productionization, URL routing, database migrations, resilience, containerization, and CI.
- **[x] Post-v1 Quality & Resilience (PRs #1–#6):** Audit hardening, independent AI failover verification (deterministic mock HTTP tests), evidence-linked *Start Here* reading order, commit-pinned Landmark Code Peek, multi-repo analyzer hardening, and Gemini model lifecycle / `404` / `AI_DISABLED` hardening.
- **[x] v1.1.0:** Interactive Architecture Map (`?tab=map`), grab-to-pan & cursor-anchored zoom, Mermaid/SVG export, unified Code Peek citations, and commit-pinned `Cache-Control` headers.
- **[x] v1.2.0:** Shared graph & `ARCHITECTURE.md` Onboarding Brief generator (`@archlens/shared`), one-click Web brief copy/download, and `@archlens/mcp` local stdio MCP server.
- **[x] v1.3.0:** Modular per-ecosystem analyzer plugins (`node`, `python`, `go`, `rust`), bounded zero-clone static import graph & hub hotspot detection, `get_import_hotspots` MCP tool, and UI/brief hotspot integration.
- **[x] v2.0.0:** Session-scoped private repo PAT support (`X-GitHub-Token`, `sessionStorage`-only, live permission verification, `Cache-Control: private, no-store`), commit-to-commit architecture diffing (`?tab=diff`, `diff_architecture`), `analyses.ref_label` snapshot labels, and PostgreSQL-persisted `background_jobs` (`GET /api/jobs`).
- **[ ] Future:** Distributed task queues (Redis/BullMQ), multi-instance shared rate limiting, and companion client integrations.

---

## Security

- **Host Execution Containment:** The host-process Node execution and live preview subsystem is strictly disabled by default (`ENABLE_UNSAFE_DEV_SANDBOX=false`). Because host-process execution lacks kernel-level sandbox isolation (cgroups, microVMs), it cannot safely execute untrusted or hostile code. Normal product deployments do not expose execution or preview routes. An unsafe development mode is available solely for local testing via `ENABLE_UNSAFE_DEV_SANDBOX=yes`. Arbitrary `inlineCode` submissions are strictly refused.
- **Private Repository Access Policy (`v2.0.0`):** Public repositories require no token. Private repositories are strictly blocked with HTTP `403 PrivateRepositoryNotSupported` unless the caller supplies an explicit session GitHub PAT via `X-GitHub-Token` (stored strictly in browser `sessionStorage` or MCP `ARCHLENS_GITHUB_TOKEN`). Server-side `GITHUB_TOKEN` never authorizes private repositories for unauthenticated callers, private snapshots are excluded from global `recent` and `jobs` queries, cached private reads re-verify live GitHub read permission, and `/landmark-content` enforces `Cache-Control: private, no-store` on private repos or PAT requests.
- **Trust Proxy & Rate Limiting:** Behind reverse proxies such as Nginx, ArchLens respects trusted private subnets (`TRUST_PROXY`) to isolate client IPs and prevent cross-client rate-limit exhaustion.
- **No Secret Leakage:** GitHub credentials (`GITHUB_TOKEN`) and AI provider keys (`GEMINI_API_KEY`) are strictly loaded server-side in `apps/api` and are never forwarded to the client or embedded in client bundles. Attempt logs redact all credentials.
- **Prompt-Injection Defense:** Untrusted repository content (README and description) is bounded to 2,000 characters, stripped of delimiter tags (`</?untrusted_content[^>]*>`), and isolated inside `<untrusted_content>` tags with strict system instructions prohibiting execution of untrusted instructions.
- **Deterministic Evidence Validation:** All AI-generated citations are audited post-generation against verified Phase 2 analysis facts by `EvidenceValidator` before persistence or client delivery.
- **Input Sanitization:** URL parsing and path parameters are validated via Zod schemas and normalized to prevent path traversal (`../`) attacks.
- **Sanitized Document Rendering:** Markdown files (`README.md`, docs) are rendered safely using React Markdown without executing embedded scripts.

---

## Contributing

Contributions are welcome! Please follow these standards:

1. Ensure all new code adheres to TypeScript strict typing.
2. Run `pnpm -r run lint` and `pnpm -r run typecheck`.
3. Add offline unit tests for new analyzer detection heuristics.
4. Format code using `pnpm run format`.

---

## License

This project is licensed under the [MIT License](LICENSE).
