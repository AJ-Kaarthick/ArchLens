# API Contracts

All ArchLens API endpoints are RESTful, hosted by `apps/api` (Fastify), and strictly validated using Zod schemas defined in `packages/shared`.

Private repositories are supported via an optional per-request `X-GitHub-Token` header (never logged or persisted). Cached private repository endpoints verify live read access against GitHub and return `403 PrivateRepositoryNotSupported` if missing or unauthorized.

---

## Shared Schemas (`@archlens/shared`)

The shared package exports canonical Zod schemas and inferred TypeScript types:

- `RepoInputSchema`: Validates repository input (`url` or `owner` + `repo`, plus optional `ref` branch/tag/commit SHA) and normalizes to `{ owner, repo, ref? }`.
- `RepositoryMetadataSchema`: Canonical repository metadata (stars, forks, description, default branch, optional `isPrivate`, timestamps).
- `AnalysisSnapshotSummarySchema`, `TechStackVersionChangeSchema`, `HotspotDeltaSchema`, `LanguageDeltaSchema`, `ArchitectureDiffSchema`: Snapshot summary (`commitSha`, optional `refLabel`, counts) and deterministic commit-to-commit diff contracts.
- `BackgroundJobStatusSchema`, `BackgroundJobTypeSchema`, `BackgroundJobSchema`: Persisted `semantic_index` and `ai_explanation` background job state contracts.
- `ReadingGuidanceRoleSchema`, `ReadingGuidanceEvidenceSourceSchema`, `ReadingGuidanceItemSchema`: Grounded *Start Here* reading order steps with `evidence` and `evidenceSource` (`'manifest' | 'structure' | 'convention'`).
- `LandmarkSelectionSchema`: Interactive landmark / Code Peek selection metadata including optional reading step and highlight bounds.
- `AnalysisResultSchema`: Complete analysis result including metadata, `commitSha`, tech stack detections, architectural overview (with `readingGuidance`), structural metrics, and file tree items.
- `RecentRepositorySchema`: Summary entry returned by `GET /api/repositories/recent`.
- `LandmarkContentSchema`: Bounded full or excerpt file preview (`path`, `name`, `size`, `content`, `encoding`, `isTruncated`, plus `ref`, `startLine`, `endLine`, `totalLines`, `excerptTruncated`, `isBinary`, `language`).
- `EvidenceTypeSchema`: Supported grounding evidence categories (`file`, `manifest`, `entrypoint`, `dependency`, `metric`, `pattern`).
- `EvidenceCitationSchema`: Individual evidence item (`type`, `label`, `reference`, `description`).
- `ExplainTopicSchema`: Valid AI explanation topics (`overview`, `architecture`, `tech-stack`, `entrypoints`).
- `ExplainRequestSchema`: Request payload for synchronous AI explanations (`topic`, optional `target`).
- `ExplainResponseSchema`: Complete grounded AI explanation payload with key takeaways, markdown explanation, citations, cache metadata, and provider info.
- `InsightQuerySchema`, `InsightRetryBodySchema`, `InsightStatusSchema` (`'ready' | 'pending' | 'failed' | 'disabled'`), `InsightResponseSchema`: Asynchronous insight polling and retry contracts.
- `SearchModeSchema` (`'lexical' | 'semantic' | 'hybrid'`), `SearchQuerySchema`: Request payload for search (`query`, `limit`, optional `pathPrefix`, optional `category`, `mode`, `forceReindex`).
- `SearchResultItemSchema`: Single ranked chunk search result (`filePath`, `chunkIndex`, `startLine`, `endLine`, `content`, `score`, `language`, `category`).
- `RetrievalEngineSchema`, `FallbackReasonSchema`, `SearchResponseSchema`: Complete search response (`query`, `results`, `totalMatches`, `durationMs`, `fallback`, `engine`, `fallbackReason`, `mode`).
- `IndexStatusSchema`, `IndexStatusResponseSchema`, `IndexRequestSchema`: Background chunk indexing status and trigger payloads.
- `ServerCapabilitiesSchema`: Server feature capability flags (`{ ai, execution, semanticIndex }`).
- `ExecutionProfileSchema`: Supported sandboxed execution profiles (`'node-script'`, `'static-web'`).
- `ExecutionStatusSchema`: Sandbox execution status (`'success'`, `'failed'`, `'timeout'`, `'refused'`, `'error'`).
- `RefusalReasonSchema`: Structured execution refusal taxonomy (`'unsupported_runtime'`, `'missing_entrypoint'`, `'unsafe_project'`, `'exceeded_bounds'`, `'timeout'`, `'disabled'`).
- `ExecutionRequestSchema`: Request payload for sandboxed execution (`entrypoint?`, `profile?`, `args?`, `timeoutMs?`, `inlineCode?`).
- `ExecutionResultSchema`: Comprehensive execution result (`executionId`, `status`, `exitCode`, `stdout`, `stderr`, `durationMs`, `profile`, `refusalReason?`, `refusalMessage?`, `preview?`, `timestamp`).
- `ExecutionEligibilitySchema`: Sandbox eligibility determination (`eligible`, `recommendedProfile`, `detectedEntrypoints`, `supportedProfiles`, `refusalReason?`, `reasonMessage?`, `warnings`).
- `PreviewInfoSchema`: Live static web preview metadata (`type`, `entrypoint`, `previewUrl`).
- `ApiErrorSchema`: Standardized error envelope (`error`, `message`, `isRateLimit`, `suggestedAction`).

---

## Endpoints

### 1. `POST /api/analyze`

Ingests a repository via the GitHub REST API and performs synchronous deterministic analysis.

- **Request Body:**

  ```json
  {
    "url": "facebook/react",
    "ref": "v18.3.0"
  }
  ```

  _(Accepts optional `"ref"` branch/tag/commit SHA; also accepts full URLs like `"https://github.com/facebook/react"` or separate `"owner"` and `"repo"` fields. Send `X-GitHub-Token` header when analyzing private repositories.)_

- **Success Response (`200 OK`):**
  Returns `AnalysisResult`:

  ```json
  {
    "repository": {
      "id": "1",
      "owner": "facebook",
      "name": "react",
      "url": "https://github.com/facebook/react",
      "defaultBranch": "main",
      "description": "The library for web and native user interfaces.",
      "stars": 230000,
      "forks": 46000,
      "primaryLanguage": "JavaScript",
      "createdAt": "2013-05-24T16:15:54Z",
      "updatedAt": "2026-09-10T12:00:00Z"
    },
    "commitSha": "e4f8c...",
    "techStack": [
      {
        "category": "framework",
        "name": "React",
        "version": "18.3.0",
        "confidence": "high",
        "evidence": "package.json -> react"
      }
    ],
    "architecture": {
      "isMonorepo": true,
      "monorepoTool": "npm/yarn workspaces",
      "workspaces": ["packages/*"],
      "detectedPatterns": ["Monorepo Architecture", "Client-Server Separation"],
      "primaryEntrypoints": ["packages/react/index.js"],
      "keyLandmarks": [
        {
          "path": "README.md",
          "name": "README.md",
          "type": "doc",
          "description": "Primary repository documentation"
        }
      ]
    },
    "metrics": {
      "totalFiles": 1420,
      "totalBytes": 12450000,
      "languages": {
        "JavaScript": { "bytes": 9500000, "percentage": 76.3, "fileCount": 980 }
      },
      "categories": {
        "source": { "bytes": 9800000, "percentage": 78.7, "fileCount": 1020 }
      },
      "largestFiles": [{ "path": "build/react.js", "size": 125000 }]
    },
    "tree": [
      {
        "path": "README.md",
        "name": "README.md",
        "type": "file",
        "size": 4500,
        "extension": ".md",
        "category": "doc",
        "isLandmark": true
      }
    ],
    "analyzedAt": "2026-09-10T12:05:00.000Z"
  }
  ```

- **Error Responses:**
  - **`400 Bad Request`**: Validation error or repository exceeds the 10,000-file bound.
    ```json
    {
      "error": "TreeTooLarge",
      "message": "Repository tree has 14500 items, exceeding the maximum bounded limit of 10000 items.",
      "isRateLimit": false,
      "suggestedAction": "Repository exceeds bounded limit of 10,000 files."
    }
    ```
  - **`404 Not Found`**: Repository does not exist or is private.
    ```json
    {
      "error": "NotFound",
      "message": "GitHub repository 'foo/bar' was not found or is private.",
      "isRateLimit": false,
      "suggestedAction": "Ensure the repository exists, is public, and the name is spelled correctly."
    }
    ```
  - **`429 Too Many Requests`**: GitHub REST API rate limit reached.
    ```json
    {
      "error": "RateLimitExceeded",
      "message": "API rate limit exceeded.",
      "isRateLimit": true,
      "suggestedAction": "GitHub API rate limit exceeded for unauthenticated requests. Set GITHUB_TOKEN on the server or retry at 5:36:35 pm."
    }
    ```

---

### 2. `GET /api/repository/latest-analysis`

Retrieves the latest cached analysis for a given repository.

- **Query Parameters:**
  - `owner` & `repo` (e.g. `?owner=facebook&repo=react`)
  - OR `url` (e.g. `?url=facebook/react` or `?url=https://github.com/facebook/react`)
- **Success Response (`200 OK`):** `AnalysisResult`
- **Error Response (`404 Not Found`):** If no analysis exists yet for the given repository.

---

### 3. `GET /api/repositories/:owner/:repo/latest`

Route-parameter variant of latest analysis retrieval.

- **Parameters:**
  - `:owner`: Repository owner login
  - `:repo`: Repository name
- **Success Response (`200 OK`):** `AnalysisResult`

---

### `GET /api/capabilities`

Reports currently active optional subsystems:

```json
{
  "ai": true,
  "execution": false,
  "semanticIndex": true
}
```

- `ai` reflects `AIProviderFactory.isConfigured()` (`false` when `AI_DISABLED=true`, `AI_PROVIDER=none`, or no keys configured).
- `semanticIndex` reflects `EmbeddingProviderFactory.isConfigured()` (`false` when `AI_DISABLED=true`, `EMBEDDING_PROVIDER=none`, or `GEMINI_API_KEY` is unset).
- `execution` reflects `isUnsafeDevSandboxEnabled()` (`false` unless `ENABLE_UNSAFE_DEV_SANDBOX=yes`).

---

### `GET /api/repositories/recent`

Lists recently analyzed repositories (`?limit=10`), returning `RecentRepository[]`.

---

### 4. `GET /api/repositories/:owner/:repo/landmark-content`

Fetches bounded full content or a bounded line-range excerpt for a specific landmark file (e.g. `README.md`, `package.json`), commit-pinned when `ref` is provided.

- **Parameters:**
  - `:owner`: Repository owner login
  - `:repo`: Repository name
- **Query Parameters:**
  - `path` (required): Relative path within repository
  - `ref` (optional): Git commit SHA or branch name (validates via `validateGitRef`)
  - `mode` (optional): `'excerpt'` or `'full'`
  - `startLine` (optional): 1-based line offset for bounded Code Peek
  - `maxLines` (optional): Maximum number of lines to return in excerpt mode
- **Success Response (`200 OK`):**
  ```json
  {
    "path": "src/server.ts",
    "name": "server.ts",
    "size": 4200,
    "content": "import Fastify from 'fastify';\n...",
    "encoding": "utf-8",
    "isTruncated": false,
    "ref": "a1b2c3d...",
    "startLine": 1,
    "endLine": 120,
    "totalLines": 240,
    "excerptTruncated": true,
    "isBinary": false,
    "language": "typescript"
  }
  ```
- **Error Responses:**
  - `400 Bad Request`: Invalid owner/repo, invalid `ref`, or directory traversal (`..`) rejected (`ValidationError`).
  - `415 Unsupported Media Type`: Binary or compiled asset rejected (`BinaryFileNotSupported`).
  - `422 Unprocessable Entity`: Target path resolves to a directory rather than a file (`NotAFile`).
- **Truncation:** Full files exceeding 256 KB have `isTruncated: true` with bounded content.

### 5. `POST /api/repositories/:owner/:repo/explain`

Generates or retrieves a cached grounded AI explanation for a previously analyzed repository.

- **Parameters:**
  - `:owner`: Repository owner login
  - `:repo`: Repository name
- **Request Body (optional):**

  ```json
  {
    "topic": "overview",
    "target": "apps/api"
  }
  ```

  _(`topic` defaults to `"overview"`. Valid topics: `"overview"`, `"architecture"`, `"tech-stack"`, `"entrypoints"`. `target` is optional.)_

- **Success Response (`200 OK`):**
  Returns `ExplainResponse`:

  ```json
  {
    "topic": "overview",
    "target": null,
    "summary": "High-level summary of the repository architecture.",
    "explanation": "### Architectural Overview\n\nDetailed markdown walkthrough...",
    "keyTakeaways": [
      "Modular monorepo architecture",
      "Strict type boundaries across layers",
      "PostgreSQL persistence with Drizzle ORM"
    ],
    "evidence": [
      {
        "type": "manifest",
        "label": "Root Manifest",
        "reference": "package.json",
        "description": "Declares workspace packages and dependencies"
      },
      {
        "type": "entrypoint",
        "label": "Backend Entrypoint",
        "reference": "apps/api/src/server.ts",
        "description": "Primary Fastify server bootstrap"
      }
    ],
    "generatedAt": "2026-09-11T00:30:00.000Z",
    "provider": "gemini",
    "model": "gemini-3.8-flash",

    "cached": true
  }
  ```

- **Error Responses:**
  - `400 Bad Request`: When `topic` is invalid or request body fails schema validation (`InvalidAIRequest`).
  - `401 Unauthorized`: When server-side AI provider authentication fails (`AIAuthenticationError`).
  - `403 Forbidden`: When AI provider rejects the request or content is blocked by safety filters (`AIPermissionError`).
  - `404 Not Found`: When the repository has not been analyzed yet via `POST /api/analyze`.
  - `429 Too Many Requests`: When the configured AI provider rate limit or quota is exceeded across primary and fallback (`RateLimitExceeded` with `isRateLimit: true`).
  - `503 Service Unavailable`: When upstream AI provider encounters transient outages (UNAVAILABLE/5xx) and retries/fallbacks are exhausted (`AITemporarilyUnavailable` with `isRateLimit: false`).
  - `500 Internal Server Error`: Returns a sanitized user-facing error message (`"An internal error occurred while generating the AI explanation."`) to prevent exposing internal exception details, stack traces, or credentials.

---

### 5b. `GET /api/repositories/:owner/:repo/insights/:topic`

Status-polled asynchronous AI insight endpoint backed by `ExplanationRunner`. Returns immediately (`200 OK`) with `InsightResponse` (`status: 'ready' | 'pending' | 'failed' | 'disabled'`, optional stale prior-commit `result`, `retryAt`, `error`, and `promptVersion`).

- **Query Parameters:** `target` (optional, max 200 chars), `promptVersion` (1–5, default `1`), `forceRetry` (`'true' | 'false'`).

### 5c. `POST /api/repositories/:owner/:repo/insights/:topic/retry`

Schedules an immediate retry (`forceRetry=true`, respecting cooldown/backoff) and returns `InsightResponse`.

- **Request Body:** `{ "target": "optional", "promptVersion": 1 }`.

---

### 6. `POST /api/repositories/:owner/:repo/search`

Executes `lexical`, `semantic`, or `hybrid` search over repository code chunks (or unindexed tree/landmarks) for an analyzed repository. Strictly read-only; never triggers indexing.

- **Path Parameters:**
  - `owner`: Repository owner login.
  - `repo`: Repository name.

- **Request Body:**

  ```json
  {
    "query": "drizzle connection pool postgres",
    "limit": 5,
    "pathPrefix": "apps/api",
    "category": "source",
    "mode": "hybrid"
  }
  ```

- **Query Options:**
  - `query` (required, string, 2–300 chars): Search term or semantic description.
  - `limit` (optional, integer, 1–20, default: 5): Maximum number of top matches to return.
  - `pathPrefix` (optional, string): Filter results strictly to files matching this path prefix (e.g. `apps/web/src/`).
  - `category` (optional, enum): Filter by file category (`source`, `test`, `config`, `doc`, `ci`, `asset`, `other`).
  - `mode` (optional, enum): `'lexical' | 'semantic' | 'hybrid'` (defaults to `'hybrid'`).
  - `forceReindex` (optional, boolean): Accepted by schema for client hint compatibility.

- **Success Response (`200 OK`):**
  Returns `SearchResponse`:

  ```json
  {
    "query": "drizzle connection pool postgres",
    "results": [
      {
        "filePath": "apps/api/src/db/index.ts",
        "chunkIndex": 0,
        "startLine": 1,
        "endLine": 15,
        "content": "import postgres from 'postgres';\nimport { drizzle } from 'drizzle-orm/postgres-js';...",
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

- **Multi-Mode Search & Fallback Semantics:**
  - `engine: 'pgvector_hnsw'` (`fallback: false`): Ranked using native `pgvector` HNSW vector cosine distance (`<=>`), provided by `pgvector/pgvector:pg16` in `docker-compose.yml`.
  - `engine: 'relational_cosine'` (`fallback: true`, `fallbackReason: 'vector_extension_missing'`): Exact in-memory cosine similarity ranking when `vector` extension is absent (e.g. `postgres:16-alpine`).
  - `engine: 'chunk_lexical'` (`fallbackReason: 'embedding_unavailable'` on semantic/hybrid): Lexical chunk search when embedding generation fails or embeddings are disabled (`AI_DISABLED=true` / `EMBEDDING_PROVIDER=none`).
  - `engine: 'unindexed_tree'` (`fallback: true`, `fallbackReason: 'not_indexed'`): Fast tree/landmark lexical search when no chunks are indexed yet.
- **UI vs. API Capabilities:** The REST API accepts optional `pathPrefix` filtering (e.g. `"apps/api"`). The current web UI exposes controls for `query`, `category`, and `limit`, but does not currently expose a dedicated Path Prefix input.
- **Zero Code Execution:** Semantic search operates purely on indexed static text slices and embeddings. Repository code is never executed.

- **Error Responses:**
  - `400 Bad Request`: When `query` is invalid, empty, or exceeds 300 characters.
  - `404 Not Found`: When the repository has not been analyzed yet via `POST /api/analyze`.
  - `429 Too Many Requests`: When the embedding provider rate limit is exceeded.
  - `500 Internal Server Error`: Sanitized error message on unexpected server failures.

### 6b. `POST /api/repositories/:owner/:repo/index` & `GET .../index-status`

- **`POST .../index`:** Enqueues asynchronous chunking & embedding indexing (`{ "force": false }` optional). Returns `202 Accepted` (`status: 'indexing'`) or `200 OK` (`status: 'ready'`).
- **`GET .../index-status`:** Returns `IndexStatusResponse` (`{ status: 'not_indexed' | 'indexing' | 'ready' | 'failed', indexedChunks, error?, updatedAt? }`).

---

### 7. `GET /api/repositories/:owner/:repo/eligibility`

Evaluates whether a repository is eligible for sandboxed execution and returns recommended profiles and candidate entrypoints.

- **Success Response (`200 OK`):**
  Returns `ExecutionEligibility`:
  ```json
  {
    "eligible": true,
    "recommendedProfile": "node-script",
    "detectedEntrypoints": ["index.js", "cli.js"],
    "supportedProfiles": ["node-script"],
    "warnings": []
  }
  ```
- **Refusal Response (`200 OK` with `eligible: false`):**
  ```json
  {
    "eligible": false,
    "recommendedProfile": null,
    "detectedEntrypoints": [],
    "supportedProfiles": [],
    "refusalReason": "unsupported_runtime",
    "reasonMessage": "Repository is identified as a Python project. ArchLens Phase 6 sandbox currently supports Node.js scripts (node-script) and static web previews (static-web).",
    "warnings": []
  }
  ```

---

### 8. `POST /api/repositories/:owner/:repo/execute`

Executes an eligible entrypoint in an ephemeral, isolated sandbox environment or prepares a live static preview workspace. _(Registered only when `ENABLE_UNSAFE_DEV_SANDBOX=yes`; disabled by default across all environments.)_

- **Request Body:**
  ```json
  {
    "profile": "node-script",
    "entrypoint": "index.js",
    "args": ["--help"],
    "timeoutMs": 5000
  }
  ```
  _(Note: `inlineCode` exists in `ExecutionRequestSchema` only so arbitrary inline code submissions are explicitly refused by execution policy.)_
- **Success Response (`200 OK`):**
  Returns `ExecutionResult`:
  ```json
  {
    "executionId": "exec_1789199711033_f4030879",
    "status": "success",
    "exitCode": 0,
    "stdout": "Hello\n",
    "stderr": "",
    "durationMs": 67,
    "profile": "node-script",
    "timestamp": "2026-09-12T07:55:11.112Z"
  }
  ```
- **Live Preview Response (`200 OK` for `static-web`):**
  ```json
  {
    "executionId": "exec_1789199711122_fe4a2295",
    "status": "success",
    "exitCode": 0,
    "stdout": "Static web preview prepared successfully with entrypoint: index.html",
    "stderr": "",
    "durationMs": 8,
    "profile": "static-web",
    "preview": {
      "type": "static-html",
      "entrypoint": "index.html",
      "previewUrl": "/api/preview/exec_1789199711122_fe4a2295/index.html"
    },
    "timestamp": "2026-09-12T07:55:11.130Z"
  }
  ```

---

### 9. `GET /api/preview/:executionId/*`

Serves static assets for a registered preview workspace with strict Content Security Policy headers, MIME type mapping, and directory traversal defense.

- **Headers Enforced:**
  - `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: SAMEORIGIN`
  - `Cache-Control: no-cache, no-store, must-revalidate`
- **Error Responses:**
  - `404 Not Found`: When the workspace has expired or a directory traversal attempt (`..`) is detected.

---

### 10. `GET /api/repositories/:owner/:repo/snapshots` & `GET /api/repositories/:owner/:repo/diff`

- **`GET .../snapshots`:** Lists stored commit snapshots ordered descending (`?limit=20`, max `50`), returning `{ snapshots: AnalysisSnapshotSummary[] }` with `commitSha`, `refLabel`, `analyzedAt`, `totalFiles`, `totalBytes`, `primaryLanguage`, `techStackCount`, and `hasImportGraph`.
- **`GET .../diff`:** Computes deterministic `ArchitectureDiff` between two stored snapshots (`?base=<sha-or-prefix>&head=<sha-or-prefix>`, >=7-char prefixes or full 40-char SHAs). Returns `400 ValidationError` on invalid/ambiguous prefixes, `404 NotFound` when missing, and `403 PrivateRepositoryNotSupported` if a private repository lacks valid `X-GitHub-Token` access.

### 11. `GET /api/jobs`

Lists persisted background jobs (`?owner=&repo=&jobType=semantic_index|ai_explanation&status=queued|running|completed|failed|interrupted&limit=20`), returning `{ jobs: BackgroundJob[] }`. Excludes private repositories unless `owner` and `repo` are both provided with a verified `X-GitHub-Token`.

---

### 12. `GET /health`, `GET /health/liveness`, `GET /health/readiness`

Liveness, database readiness, and backward-compatible health probes (rate limiting disabled).

- **`GET /health/liveness` (`200 OK`):** `{ "status": "ok", "check": "liveness", "version": "2.0.0", "uptime": ... }`
- **`GET /health/readiness` (`200 OK` / `503`):** Executes `SELECT 1`; returns `{ "status": "ready", "check": "readiness", "database": "connected", "version": "2.0.0" }` or `503` when unreachable.
- **`GET /health` (`200 OK`):**
  ```json
  {
    "status": "ok",
    "version": "2.0.0"
  }
  ```
