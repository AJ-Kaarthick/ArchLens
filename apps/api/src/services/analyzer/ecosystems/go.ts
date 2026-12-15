import type { TechStackDetection } from '@archlens/shared';
import type { EcosystemPlugin } from './types.js';

const GO_MODULES: Record<string, { name: string; category: TechStackDetection['category'] }> = {
  'github.com/gin-gonic/gin': { name: 'Gin', category: 'framework' },
  'github.com/labstack/echo': { name: 'Echo', category: 'framework' },
  'gorm.io/gorm': { name: 'GORM', category: 'database' },
  'github.com/gorilla/mux': { name: 'Gorilla Mux', category: 'framework' },
  'github.com/go-chi/chi': { name: 'Chi', category: 'framework' },
  'github.com/spf13/cobra': { name: 'Cobra', category: 'framework' },
};

export function parseGoModMetadata(content: string): { module?: string; goVersion?: string } {
  const lines = content.split('\n');
  let module: string | undefined;
  let goVersion: string | undefined;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('module ')) {
      module = trimmed.substring(7).trim();
    } else if (trimmed.startsWith('go ')) {
      goVersion = trimmed.substring(3).trim();
    }
  }
  return { module, goVersion };
}

export const goEcosystem: EcosystemPlugin = {
  id: 'go',

  detectTechStack(filePath, content, addDetection) {
    if (!filePath.endsWith('go.mod')) return;

    addDetection({
      category: 'language',
      name: 'Go',
      version: null,
      confidence: 'high',
      evidence: filePath,
    });

    const lines = content.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      for (const [modPrefix, def] of Object.entries(GO_MODULES)) {
        if (trimmed.includes(modPrefix)) {
          const parts = trimmed.split(/\s+/);
          const version = parts.find((p) => /^v\d+/.test(p)) || null;
          addDetection({
            category: def.category,
            name: def.name,
            version: version ? version.replace(/^v/, '') : null,
            confidence: 'high',
            evidence: `${filePath} -> ${def.name} (${version || 'unspecified'})`,
          });
        }
      }
    }
  },

  detectWorkspaces(paths, manifestContents) {
    if (!paths.some((p) => p === 'go.work')) return null;

    const declaredWorkspaces: string[] = [];
    const workContent = manifestContents['go.work'] || '';
    const workLines = workContent.split('\n');
    let inUse = false;

    for (const line of workLines) {
      const noComment = line.replace(/\/\/.*$/, '').trim();
      if (!noComment) continue;
      if (/^use\s*\($/.test(noComment)) {
        inUse = true;
        continue;
      }
      if (inUse) {
        if (noComment.startsWith(')')) {
          inUse = false;
          continue;
        }
        const cleaned = noComment
          .replace(/^["']|["']$/g, '')
          .replace(/^\.\//, '')
          .replace(/\/+$/, '');
        if (cleaned) declaredWorkspaces.push(cleaned);
        continue;
      }
      const singleUseMatch = noComment.match(/^use\s+["']?([^"'\s]+)["']?$/);
      if (singleUseMatch) {
        const cleaned = singleUseMatch[1].replace(/^\.\//, '').replace(/\/+$/, '');
        if (cleaned) declaredWorkspaces.push(cleaned);
      }
    }

    return { isMonorepo: true, monorepoTool: 'Go workspaces', declaredWorkspaces };
  },

  getWorkspaceEntrypointCandidates(wsPrefix) {
    return [`${wsPrefix}main.go`];
  },

  getIdiomaticEntrypoints() {
    return ['main.go', 'cmd/main.go'];
  },

  getDynamicEntrypointPatterns() {
    return [/(^|\/)cmd\/[^/]+\/main\.go$/];
  },
};
