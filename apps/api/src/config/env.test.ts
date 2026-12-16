import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadEnv, getAITimeoutConfig, AI_TIMEOUT_DEFAULTS } from './env.js';

describe('Environment Configuration Loader (loadEnv)', () => {
  const testVarKey = 'ARCHLENS_TEST_VAR_123';
  const testPrecedenceKey = 'ARCHLENS_PRECEDENCE_KEY';
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'archlens-env-test-'));
    delete process.env[testVarKey];
    delete process.env[testPrecedenceKey];
  });

  afterEach(() => {
    delete process.env[testVarKey];
    delete process.env[testPrecedenceKey];
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('loads variables from specified env file into process.env', () => {
    const envFile = path.join(tempDir, '.env');
    fs.writeFileSync(envFile, `${testVarKey}=loaded_successfully\n`, 'utf-8');

    expect(process.env[testVarKey]).toBeUndefined();
    loadEnv(envFile);
    expect(process.env[testVarKey]).toBe('loaded_successfully');
  });

  it('preserves existing environment variables (does not overwrite)', () => {
    process.env[testPrecedenceKey] = 'existing_value';

    const envFile = path.join(tempDir, '.env');
    fs.writeFileSync(envFile, `${testPrecedenceKey}=new_file_value\n`, 'utf-8');

    loadEnv(envFile);
    expect(process.env[testPrecedenceKey]).toBe('existing_value');
  });

  it('gracefully handles missing env file without throwing', () => {
    const nonExistentPath = path.join(tempDir, 'does-not-exist.env');
    expect(() => loadEnv(nonExistentPath)).not.toThrow();
  });

  describe('getAITimeoutConfig', () => {
    it('returns default 20000ms provider timeout and 60000ms job timeout when unset', () => {
      const cfg = getAITimeoutConfig({});
      expect(cfg.providerTimeoutMs).toBe(AI_TIMEOUT_DEFAULTS.providerTimeoutMs);
      expect(cfg.providerTimeoutMs).toBe(20_000);
      expect(cfg.jobTimeoutMs).toBe(AI_TIMEOUT_DEFAULTS.jobTimeoutMs);
      expect(cfg.jobTimeoutMs).toBe(60_000);
    });

    it('clamps out-of-range values and falls back on non-numeric or non-positive inputs', () => {
      expect(getAITimeoutConfig({ AI_PROVIDER_TIMEOUT_MS: '200', AI_JOB_TIMEOUT_MS: '1000' })).toEqual({
        providerTimeoutMs: 1_000,
        jobTimeoutMs: 5_000,
      });
      expect(
        getAITimeoutConfig({ AI_PROVIDER_TIMEOUT_MS: '999999', AI_JOB_TIMEOUT_MS: '999999' })
      ).toEqual({
        providerTimeoutMs: 120_000,
        jobTimeoutMs: 180_000,
      });
      expect(
        getAITimeoutConfig({ AI_PROVIDER_TIMEOUT_MS: 'invalid', AI_JOB_TIMEOUT_MS: '-50' })
      ).toEqual({
        providerTimeoutMs: 20_000,
        jobTimeoutMs: 60_000,
      });
    });

    it('guarantees jobTimeoutMs headroom for primary retry + fallback when providerTimeoutMs increases', () => {
      const cfg = getAITimeoutConfig({
        AI_PROVIDER_TIMEOUT_MS: '35000',
        AI_JOB_TIMEOUT_MS: '50000',
      });
      expect(cfg.providerTimeoutMs).toBe(35_000);
      expect(cfg.jobTimeoutMs).toBe(105_000);
    });
  });
});
