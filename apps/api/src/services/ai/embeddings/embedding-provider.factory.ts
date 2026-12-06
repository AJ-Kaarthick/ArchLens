import type { IEmbeddingProvider } from './embedding.interface.js';
import { MockEmbeddingProvider } from './mock-embedding.provider.js';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider.js';

export interface EmbeddingProviderFactoryOptions {
  providerType?: 'gemini' | 'mock' | 'none' | string;
  geminiApiKey?: string;
  model?: string;
  timeoutMs?: number;
}

export class DisabledEmbeddingProvider implements IEmbeddingProvider {
  readonly name = 'none';
  readonly dimension = 768;
  readonly model = 'none';

  async embed(_texts: string[]): Promise<number[][]> {
    throw new Error('Embedding provider is disabled by server configuration.');
  }

  async embedQuery(_text: string): Promise<number[]> {
    throw new Error('Embedding provider is disabled by server configuration.');
  }
}

export class EmbeddingProviderFactory {
  static isConfigured(): boolean {
    const aiDisabled = process.env.AI_DISABLED?.trim().toLowerCase() === 'true';
    const embeddingProvider = process.env.EMBEDDING_PROVIDER?.trim().toLowerCase();
    if (aiDisabled || embeddingProvider === 'none') {
      return false;
    }
    return Boolean(process.env.GEMINI_API_KEY);
  }

  static create(options: EmbeddingProviderFactoryOptions = {}): IEmbeddingProvider {
    const aiDisabled = process.env.AI_DISABLED?.trim().toLowerCase() === 'true';
    const requestedType = (options.providerType ?? process.env.EMBEDDING_PROVIDER)
      ?.trim()
      .toLowerCase();

    if (aiDisabled || requestedType === 'none') {
      return new DisabledEmbeddingProvider();
    }

    if (requestedType === 'mock') {
      return new MockEmbeddingProvider();
    }

    const geminiKey = options.geminiApiKey || process.env.GEMINI_API_KEY;

    if (requestedType === 'gemini') {
      if (!geminiKey) {
        throw new Error(
          'GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini is explicitly configured.'
        );
      }
      return new GeminiEmbeddingProvider({
        apiKey: geminiKey,
        model: options.model,
        timeoutMs: options.timeoutMs,
      });
    }

    // Default heuristic: If GEMINI_API_KEY is set, use Gemini. Otherwise fallback to Mock.
    if (geminiKey) {
      return new GeminiEmbeddingProvider({
        apiKey: geminiKey,
        model: options.model,
        timeoutMs: options.timeoutMs,
      });
    }

    return new MockEmbeddingProvider();
  }
}
