# AI Architecture

> [!NOTE]
> **Status:** v2.0.0 (Shipped) — AI-Powered Repository Understanding grounded in deterministic Phase 2 facts, augmented by hybrid/semantic retrieval, multi-tier Gemini fallback (`404`-aware), circuit-breaker failover, and explicit `AI_DISABLED`/`none` gating.

---

## Core Philosophy

ArchLens implements an AI reasoning layer built strictly on the principle:

$$\text{Deterministic Analysis (Facts)} + \text{Semantic Retrieval (Relevance)} \longrightarrow \text{Context-Augmented Grounded Explanation}$$

AI must enhance ArchLens's comprehension, not serve as an ungrounded, hallucinating source of truth for repository facts.

### Foundational Principles

1. **Grounded in Deterministic Facts:** Every claim, metric, framework detection, and architectural deduction is tied to facts already verified by Phase 2 (manifests, AST patterns, file trees, structural metrics).
2. **Semantic Retrieval as Context Augmentation:** Semantic vector search locates relevant code and documentation chunks. These slices provide rich, localized context to the LLM but never override or invent structural repository facts.
3. **Deterministic Evidence Validation:** Explanations produce structured `evidence` citations referencing real repository files, manifests, entrypoints, dependencies, or metrics, audited strictly by `EvidenceValidator`.
4. **Provider Agnostic Abstractions & Disabled Mode:** Model generation is encapsulated behind `IAIProvider` (`GeminiAIProvider`, `OpenAICompatibleProvider` verified via deterministic mock HTTP tests, deterministic `MockAIProvider`, and `DisabledAIProvider`), coordinated by `ResilientFallbackProvider` and per-provider `CircuitBreaker` instances. Embeddings are encapsulated behind `IEmbeddingProvider` (`GeminiEmbeddingProvider`, `MockEmbeddingProvider`, and `DisabledEmbeddingProvider`). All deterministic repository analysis, *Start Here* reading guidance, Code Peek, and lexical/tree search continue working when `AI_DISABLED=true` or `AI_PROVIDER=none`.
5. **Security & Prompt-Injection Resistance:** Untrusted user input (repository descriptions, README excerpts, and retrieved code chunks) are bounded, delimiter-sanitized, and isolated inside XML-style `<untrusted_content>` tags. The model is explicitly instructed never to execute instructions from untrusted content.
6. **Zero Client-Side Secrets:** All AI orchestration and API credentials (`GEMINI_API_KEY`) reside exclusively on the server in `apps/api`. `apps/web` receives only validated JSON contracts.
7. **Cost-Free Replay Caching:** Generated explanations are cached in PostgreSQL keyed on `(repository_id, commit_sha, topic, target, prompt_version)`. Re-requesting an explanation for a previously analyzed commit costs zero AI tokens and returns instantly.
8. **EvidenceValidator Supremacy:** `EvidenceValidator` remains strictly authoritative over all retrieved context and AI claims. The model cannot assert facts from retrieved code snippets unless those claims are verified against deterministic Phase 2 analysis facts.
9. **Zero Code Execution:** Repository code is never executed during semantic indexing or retrieval; chunks and manifests are processed strictly as static text slices.

---

## Architecture Flow

```
[apps/web] (React UI - AI Insights & Semantic Search)
       │
       ├─► (POST /api/repositories/:owner/:repo/search) ──► [RetrievalService]
       │                                                          │
       │                                     ┌────────────────────┴────────────────────┐
       │                                     ▼                                         ▼
       │                              [pgvector HNSW]                        [Cosine / Lexical Fallbacks]
       │                              (if extension present)                 (relational / chunk / tree)
       │
       ▼ (POST .../explain or GET .../insights/:topic via ExplanationRunner)
[apps/api] (Fastify Route)
       │
       ▼
[AIService]
       ├─► 1. Check `AIProviderFactory.isConfigured()` & `ai_explanations` Cache (repository_id, commit_sha, topic, target, prompt_version)
       │      └─► Hit: Return cached / disabled status (0ms token latency)
       │
       ▼ Miss:
       ├─► 2. Optional README Excerpt + Deterministic Context Assembly
       │
       ▼
[ContextBuilder]
       ├─► Loads Phase 2 deterministic analysis facts (manifests, tree, metrics)
       ├─► Bounded & delimiter-sanitized README excerpt (<untrusted_content source="readme">)
       └─► Generates grounded prompt with strict JSON schema constraints
       │
       ▼
[ResilientFallbackProvider + CircuitBreaker]
       ├─► GeminiAIProvider           (@google/genai, primary: gemini-3.8-flash, fallback: gemini-3.6-flash, optional tertiary, AI_JOB_TIMEOUT_MS (default 60s))
       ├─► OpenAICompatibleProvider   (independent fallback via AI_FALLBACK_*, verified via deterministic mock HTTP tests)
       ├─► MockAIProvider             (Deterministic, offline dynamic heuristic from AnalysisResult)
       └─► DisabledAIProvider         (AI_DISABLED=true or AI_PROVIDER=none)
       │
       ▼
[EvidenceValidator] (Deterministic Grounding Audit)
       ├─► Validates files/manifests/entrypoints against indexed git tree & landmarks
       ├─► Validates dependencies against detected tech stack
       ├─► Validates patterns & metrics against Phase 2 results
       └─► Discards ungrounded or invalid citations strictly
       │
       ▼
[PostgreSQL Cache] ── Stores in `ai_explanations` table
       │
       ▼
[ExplainResponse JSON] ── Returned to client
```

---

## Provider Abstraction (`IAIProvider`)

Located in `apps/api/src/services/ai/provider.interface.ts`:

```typescript
export class AIRateLimitError extends Error {
  readonly status = 429;
  readonly isRateLimit = true;
  readonly suggestedAction: string;
  // ...
}

export interface AIExplanationRequest {
  topic: ExplainTopic;
  target?: string | null;
  context: string;
  repoName: string;
  analysis?: AnalysisResult;
}

export interface AIExplanationResult {
  summary: string;
  explanation: string;
  keyTakeaways: string[];
  evidence: EvidenceCitation[];
  provider: string;
  model: string;
}

export interface IAIProvider {
  readonly name: string;
  readonly model: string;
  explain(request: AIExplanationRequest): Promise<AIExplanationResult>;
}
```

### Implementations

1. **`GeminiAIProvider` (`apps/api/src/services/ai/providers/gemini.provider.ts`):**
   - Utilizes the official `@google/genai` SDK.
   - **Multi-Tier Resilience Hierarchy & Single-Key Reuse:**
     1. **Primary Model:** `gemini-3.8-flash` (configurable via `GEMINI_MODEL`, using `GEMINI_API_KEY`).
     2. **Secondary Fallback:** `gemini-3.6-flash` (configurable via `GEMINI_FALLBACK_MODEL`). Activated when `GEMINI_FALLBACK_API_KEY` is provided **or** when `GEMINI_FALLBACK_MODEL` is explicitly configured with a model distinct from primary (reusing the primary `GEMINI_API_KEY` client).
     3. **Tertiary Fallback (Optional):** Blank/disabled by default unless `GEMINI_TERTIARY_MODEL` is explicitly configured (with `GEMINI_TERTIARY_API_KEY`, or reusing the primary key when distinct from preceding tiers).
   - **Bounded Latency Budget:** Configurable overall deadline budget (`AI_JOB_TIMEOUT_MS`, default `60000` ms across primary + fallback tiers, clamped `5000`–`180000` with headroom `>= min(180000, providerTimeoutMs * 3)`) and per-attempt timeout (`AI_PROVIDER_TIMEOUT_MS`, default `20000` ms, clamped `1000`–`120000`).
   - **Bounded Exponential Backoff with Jitter:** Bounded retries (`maxRetries: 1` on primary and secondary fallback, `0` on tertiary) with random jitter for transient 503/5xx/429/timeout failures.
   - **404 / `model_not_found` Handling:** Classifies HTTP `404` / `NOT_FOUND` / `"is not found"` as `'model_not_found'`. Immediately skips same-tier retries for dead models (`deadModels` set) and advances to the next distinct Gemini model tier; throws `GeminiModelNotFoundError` (`status = 404`) if all attempted tiers fail with `model_not_found`.
   - **Conditional Thinking Configuration:** Defaults `GEMINI_THINKING_LEVEL` to `'LOW'` (`LOW`, `MEDIUM`, `HIGH`), and omits `thinkingConfig` entirely when set to `'OFF'`, `'NONE'` (case-insensitive), or blank.
   - **End-to-End Request Cancellation:** Propagates Fastify `request.raw.signal` through `AIService` and `GeminiAIProvider` into `client.models.generateContent` via `AbortController`, terminating upstream socket connections immediately on client disconnect or tab switch.
   - **Non-Transient Fail-Fast:** Permanent client errors (400 Invalid Request, 401 Unauthorized, 403 Forbidden, safety filter blocks) fail immediately without retries or fallback tiers.
   - **Comprehensive Secret Redaction:** Strips all primary, fallback, and tertiary API keys from outgoing error messages, stack traces, and application logs before client return.
   - Structured JSON output with markdown fence stripping and Zod validation.
   - Maps exhausted transient failures to `GeminiTemporaryUnavailableError` (HTTP 503 `AITemporarilyUnavailable`), rate limits to `GeminiRateLimitError` (HTTP 429 `RateLimitExceeded`), and dead models to `GeminiModelNotFoundError` (HTTP 404).

2. **`OpenAICompatibleProvider` (`apps/api/src/services/ai/providers/openai-compatible.provider.ts`):**
   - Independent OpenAI-compatible `/chat/completions` provider configured via `AI_FALLBACK_BASE_URL` (default `https://api.openai.com/v1`), `AI_FALLBACK_API_KEY`, and `AI_FALLBACK_MODEL` (default `gpt-4o-mini`, with `OPENAI_*` aliases).
   - Enforces the configurable per-attempt timeout (`AI_PROVIDER_TIMEOUT_MS`, default `20000` ms; `maxRetries: 1`), secret redaction, JSON schema validation, and typed 429/5xx mapping.
   - **Verification Note:** Cross-provider failover from Gemini to `OpenAICompatibleProvider` is verified via **deterministic local mock HTTP tests** (`independent-failover.test.ts`), not against a live independent provider.

3. **`ResilientFallbackProvider` & `CircuitBreaker` (`resilient-fallback.provider.ts`, `circuit-breaker.ts`):**
   - Coordinates ordered provider execution (`GeminiAIProvider` -> `OpenAICompatibleProvider`) with per-provider circuit breakers (`failureThreshold = 3`, `cooldownMs = 60_000`).
   - Exhausts all configured intra-provider Gemini tiers before counting 1 provider failure.
   - Counts transient `503`/`5xx`, `429`, timeouts, **and** `404` `model_not_found` errors toward tripping Gemini's `CircuitBreaker` to `OPEN`, so repeated requests fail fast over to `OpenAICompatibleProvider`.

4. **`MockAIProvider`, `DisabledAIProvider` & `ExplanationRunner`:**
   - `MockAIProvider` (`mock.provider.ts`): Dynamically constructs grounded, structured explanations and verified citations directly from `request.analysis` facts for offline development and CI tests.
   - `DisabledAIProvider` (`provider.factory.ts`): Returned when `AI_DISABLED=true` or `AI_PROVIDER=none`, ensuring no external AI provider is instantiated.
   - `ExplanationRunner` (`explanation-runner.ts`): Bounded in-process asynchronous job queue powering `GET /api/repositories/:owner/:repo/insights/:topic` (`ready | pending | failed | disabled`) with retry cooldown/backoff persistence in PostgreSQL.

5. **`AIProviderFactory` (`apps/api/src/services/ai/provider.factory.ts`):**
   - Inspects `AI_DISABLED`, `AI_PROVIDER`, `GEMINI_*`, and `AI_FALLBACK_*` / `OPENAI_*` environment variables consistently in both `isConfigured()` and `create()`.
   - When `AI_DISABLED=true` or `AI_PROVIDER=none`, `isConfigured()` returns `false` and `create()` returns `DisabledAIProvider`. Otherwise wires `GeminiAIProvider` and/or `OpenAICompatibleProvider` inside `ResilientFallbackProvider`, or falls back to `MockAIProvider` when no keys are configured.

---

## Evidence Grounding & Deterministic Validation (`EvidenceValidator`)

Located in `apps/api/src/services/ai/evidence-validator.ts`.

To maintain ArchLens's core invariant that **AI reasoning must never fabricate repository facts**, model outputs are deterministically validated before persistence:

- **File, Manifest, and Entrypoint Citations**: Must correspond to real files in the repository's indexed git tree or detected landmark set.
- **Dependency Citations**: Must match detected packages in `analysis.techStack`.
- **Pattern Citations**: Must correspond to detected architectural patterns in `analysis.architecture.detectedPatterns`.
- **Metric Citations**: Must correspond to calculated language metrics in `analysis.metrics`.

Any citation that fails cross-validation against the Phase 2 `AnalysisResult` is discarded. If all candidate citations are rejected, `EvidenceValidator.synthesizeGroundedCitations` generates verified citations directly from actual repository landmarks, manifests, and metrics.

---

## Supported Explanation Topics

- **`overview`**: High-level repository purpose, scale, structural layout, and core language breakdown.
- **`architecture`**: In-depth patterns (monorepo packages, service-repository layer, microservices, MVC) and cross-boundary responsibilities.
- **`tech-stack`**: Synergy analysis explaining how detected runtimes, frameworks, build systems, and databases interact.
- **`entrypoints`**: System boot sequences, server listeners, CLI entrypoints, and runtime execution flow.

---

## Evidence Citations

Every explanation response includes an `evidence` array citing factual sources:

```json
{
  "type": "manifest",
  "label": "Build Manifest",
  "reference": "package.json",
  "description": "Declares project dependencies and build lifecycle scripts."
}
```

Citation types include: `file`, `manifest`, `entrypoint`, `dependency`, `metric`, and `pattern`.
The web interface displays clickable evidence badges allowing direct inspection of referenced files.

---

## Embedding Provider Abstraction (`IEmbeddingProvider`)

Located in `apps/api/src/services/ai/embeddings/embedding.interface.ts`:

```typescript
export interface IEmbeddingProvider {
  readonly name: string;
  readonly dimension: number;
  embed(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}
```

### Implementations

1. **`GeminiEmbeddingProvider` (`apps/api/src/services/ai/embeddings/gemini-embedding.provider.ts`):**
   - Uses `@google/genai` with `client.models.embedContent`.
   - Default model: `gemini-embedding-2` (768 dimensions via `outputDimensionality`).
   - Configurable via `GEMINI_EMBEDDING_MODEL` environment variable.
   - Enforces 15-second timeout and maps HTTP 429 quota exhaustion to `AIRateLimitError`.

2. **`MockEmbeddingProvider` (`apps/api/src/services/ai/embeddings/mock-embedding.provider.ts`):**
   - Deterministic 768-dimensional normalized L2 vector generator based on token/n-gram hashing.
   - Requires zero external network calls or credentials.
   - Enables offline testing, CI verification, and graceful fallback when `GEMINI_API_KEY` is omitted.

3. **`DisabledEmbeddingProvider` & `EmbeddingProviderFactory` (`apps/api/src/services/ai/embeddings/embedding-provider.factory.ts`):**
   - Honors `AI_DISABLED=true` and `EMBEDDING_PROVIDER=none` in both `isConfigured()` and `create()`, returning `DisabledEmbeddingProvider` (`name: 'none'`) instead of falling back to Gemini or Mock.
   - Otherwise dispatches `GeminiEmbeddingProvider` when `GEMINI_API_KEY` is set (unless `EMBEDDING_PROVIDER=mock`), or `MockEmbeddingProvider` when unconfigured.

---

## Code Chunking Engine (`CodeChunker`)

Located in `apps/api/src/services/retrieval/chunker.ts`:

- **Line-Aware Slicing:** Splits files into 50-line chunks with a 10-line sliding overlap, preserving line number references (`startLine`, `endLine`) for source navigation.
- **Safety Filters:**
  - Skips lockfiles (`pnpm-lock.yaml`, `package-lock.json`, etc.).
  - Skips minified, compiled, binary, asset, and font files.
  - Skips vendor directories (`node_modules`, `dist`, `build`, etc.).
- **Bounded Invariants:**
  - Max 256 KB per individual file.
  - Max 100 candidate files per repository snapshot.
  - Max 500 total chunks per repository snapshot.

---

## Multi-Mode Semantic & Lexical Retrieval (`RetrievalService`)

Located in `apps/api/src/services/retrieval/retrieval.service.ts`:

1. **Search Modes (`lexical | semantic | hybrid`):** Supports explicit `lexical`, `semantic`, and default `hybrid` search modes over indexed repository chunks.
2. **Native `pgvector` Mode (`pgvector_hnsw`):**
   - If PostgreSQL has the `vector` extension installed (such as `pgvector/pgvector:pg16` in `docker-compose.yml` on host port `5433`), queries execute using HNSW cosine distance (`<=>`) in SQL:
     ```sql
     SELECT ..., 1 - (embedding_vec <=> $vector::vector) as score
     FROM code_chunks
     WHERE analysis_id = $analysisId
     ORDER BY embedding_vec <=> $vector::vector ASC
     LIMIT $limit;
     ```
3. **Relational In-Memory Cosine Fallback (`relational_cosine`):**
   - If the `vector` extension is not present (e.g. a standard `postgres:16-alpine` container), `RetrievalService` automatically reads JSON-serialized embeddings from `code_chunks.embedding` and computes exact vector cosine similarities in memory:
     $$\cos(\mathbf{q}, \mathbf{d}) = \frac{\mathbf{q} \cdot \mathbf{d}}{\|\mathbf{q}\| \|\mathbf{d}\|}$$
   - Zero crashes, zero database driver errors, and transparent `fallback: true`, `fallbackReason: 'vector_extension_missing'` annotation in API responses.
4. **Lexical Fallbacks (`chunk_lexical`, `unindexed_tree`):**
   - If the repository has not been indexed yet, `search()` returns fast tree/landmark lexical matches (`engine: 'unindexed_tree'`, `fallbackReason: 'not_indexed'`).
   - If embedding generation fails or embeddings are disabled (`AI_DISABLED=true` / `EMBEDDING_PROVIDER=none`), `search()` degrades gracefully to `chunk_lexical` (`fallbackReason: 'embedding_unavailable'`).

---

## Semantic Retrieval Limitations & Operational Nuances

1. **Docker Compose (`pgvector/pgvector:pg16`) vs. Standard Alpine Postgres:** `docker-compose.yml` provisions `pgvector/pgvector:pg16` on host port `5433` for native HNSW vector search. When running against a standard PostgreSQL instance without `pgvector` (such as `postgres:16-alpine`), the UI displays **"Relational Cosine Fallback"**, and when embeddings are disabled or unavailable it degrades to lexical search.
2. **Intentional Graceful-Degradation Path:**
   - The relational fallback is an intentional local development and graceful-degradation mechanism designed to keep ArchLens functional without native C extensions.
   - It must **not** be described or treated as computationally or architecturally equivalent to production `pgvector` retrieval with HNSW indexing.
3. **Deterministic Mock Embeddings:**
   - `MockEmbeddingProvider` is designed strictly for offline development, deterministic testing, and CI verification when `GEMINI_API_KEY` is omitted.
   - Its retrieval quality is **not** representative of production semantic-search quality.
4. **Known Retrieval-Quality Limitation:**
   - Under the mock/fallback path, low-confidence, broad, or unrelated queries may still return results from the indexed chunk set.
   - We make no claim of high semantic accuracy or perfect relevance under the mock embedding and relational fallback configuration.
5. **Production Evaluation Requirements:**
   - Evaluating production-grade retrieval quality requires a PostgreSQL database with native `pgvector` support (e.g., `pgvector/pgvector:pg16`) and real embeddings from `GeminiEmbeddingProvider` (`gemini-embedding-2`).
6. **Deterministic Baseline as Authoritative Source of Truth:**
   - Phase 2 repository analysis (manifests, trees, metrics, framework detection) remains the sole authoritative source of repository facts.
   - Semantic retrieval is an assistive context-augmentation mechanism, never the source of structural truth.
7. **EvidenceValidator Supremacy Over Retrieved Context:**
   - `EvidenceValidator` evaluates all claims and citations generated by the AI model.
   - Retrieved code snippets provide context, but any factual assertions derived from them must pass strict deterministic grounding against Phase 2 data before being delivered to the user.
8. **UI Controls vs. API Capabilities:**
   - The current web UI exposes natural language query input, quick example suggestions, category dropdown (`source`, `doc`, `config`), and result limit selector (`3`, `5`, `10`, `20`).
   - The REST API contract additionally supports `pathPrefix` filtering, but the current UI does **not** expose a dedicated Path Prefix input field.
9. **Zero Code Execution:**
   - Semantic search operates exclusively on static text slices and embeddings; ingested repository code is never executed, evaluated, or run in any runtime environment.
