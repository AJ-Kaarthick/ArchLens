import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import { ServerCapabilitiesSchema } from '@archlens/shared';
import { createCapabilitiesRoutes } from './capabilities.routes.js';
import { AIProviderFactory } from '../services/ai/provider.factory.js';
import { EmbeddingProviderFactory } from '../services/ai/embeddings/embedding-provider.factory.js';

describe('Capabilities Routes', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.ENABLE_UNSAFE_DEV_SANDBOX;
    delete process.env.ENABLE_SANDBOX;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('GET /api/capabilities returns 200 and matches ServerCapabilitiesSchema', async () => {
    const app = Fastify();
    await app.register(createCapabilitiesRoutes());

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    const parsed = ServerCapabilitiesSchema.safeParse(body);
    expect(parsed.success).toBe(true);
  });

  it('reports execution disabled by default', async () => {
    const app = Fastify();
    await app.register(createCapabilitiesRoutes());

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.execution).toBe(false);
  });

  it('reports execution enabled when enableUnsafeDevSandbox option is true', async () => {
    const app = Fastify();
    await app.register(createCapabilitiesRoutes({ enableUnsafeDevSandbox: true }));

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.execution).toBe(true);
  });

  it('reports execution enabled when ENABLE_UNSAFE_DEV_SANDBOX env var is set', async () => {
    process.env.ENABLE_UNSAFE_DEV_SANDBOX = 'yes';
    const app = Fastify();
    await app.register(createCapabilitiesRoutes());

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.execution).toBe(true);
  });

  it('reports execution disabled when explicit option is false even if env is set', async () => {
    process.env.ENABLE_UNSAFE_DEV_SANDBOX = 'yes';
    const app = Fastify();
    await app.register(createCapabilitiesRoutes({ enableUnsafeDevSandbox: false }));

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.execution).toBe(false);
  });

  it('reports ai: false and semanticIndex: false and returns disabled providers when AI_DISABLED=true', async () => {
    process.env.GEMINI_API_KEY = 'fake-gemini-key';
    process.env.AI_FALLBACK_API_KEY = 'fake-openai-key';
    process.env.AI_DISABLED = 'true';

    const app = Fastify();
    await app.register(createCapabilitiesRoutes());

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ai: false, semanticIndex: false });

    const aiProvider = AIProviderFactory.create();
    const embeddingProvider = EmbeddingProviderFactory.create();
    expect(aiProvider.name).toBe('none');
    expect(embeddingProvider.name).toBe('none');
  });

  it('honors AI_PROVIDER=none and EMBEDDING_PROVIDER=none even when keys are configured', async () => {
    process.env.GEMINI_API_KEY = 'fake-gemini-key';
    process.env.AI_FALLBACK_API_KEY = 'fake-openai-key';
    process.env.AI_PROVIDER = 'none';
    process.env.EMBEDDING_PROVIDER = 'none';

    const app = Fastify();
    await app.register(createCapabilitiesRoutes());

    const res = await app.inject({
      method: 'GET',
      url: '/api/capabilities',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ai: false, semanticIndex: false });

    const aiProvider = AIProviderFactory.create();
    const embeddingProvider = EmbeddingProviderFactory.create();
    expect(aiProvider.name).toBe('none');
    expect(embeddingProvider.name).toBe('none');
    await expect(
      aiProvider.explain({ topic: 'overview', context: 'c', repoName: 'owner/repo' })
    ).rejects.toThrow(/disabled/i);
    await expect(embeddingProvider.embedQuery('test')).rejects.toThrow(/disabled/i);
  });
});
