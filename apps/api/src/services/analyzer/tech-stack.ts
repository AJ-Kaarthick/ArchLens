import type { TechStackDetection } from '@archlens/shared';
import type { RawGitTreeItem } from '../github.service.js';
import { ECOSYSTEM_PLUGINS } from './ecosystems/index.js';

export function detectTechStack(
  tree: RawGitTreeItem[],
  manifestContents: Record<string, string> = {}
): TechStackDetection[] {
  const detections: TechStackDetection[] = [];
  const added = new Set<string>();

  const addDetection = (det: TechStackDetection) => {
    const key = `${det.category}:${det.name.toLowerCase()}`;
    if (!added.has(key)) {
      added.add(key);
      detections.push(det);
    }
  };

  for (const [filePath, content] of Object.entries(manifestContents)) {
    for (const plugin of ECOSYSTEM_PLUGINS) {
      plugin.detectTechStack(filePath, content, addDetection);
    }

    // Java pom.xml
    if (filePath.endsWith('pom.xml')) {
      addDetection({
        category: 'language',
        name: 'Java',
        version: null,
        confidence: 'high',
        evidence: filePath,
      });

      if (content.includes('spring-boot')) {
        addDetection({
          category: 'framework',
          name: 'Spring Boot',
          version: null,
          confidence: 'high',
          evidence: `${filePath} -> spring-boot`,
        });
      }
      if (content.includes('quarkus')) {
        addDetection({
          category: 'framework',
          name: 'Quarkus',
          version: null,
          confidence: 'high',
          evidence: `${filePath} -> quarkus`,
        });
      }
      if (content.includes('junit')) {
        addDetection({
          category: 'testing',
          name: 'JUnit',
          version: null,
          confidence: 'high',
          evidence: `${filePath} -> junit`,
        });
      }
    }

    // 7. Gradle build.gradle / build.gradle.kts
    if (filePath.endsWith('build.gradle') || filePath.endsWith('build.gradle.kts')) {
      addDetection({
        category: 'language',
        name: 'Java',
        version: null,
        confidence: 'high',
        evidence: filePath,
      });

      if (content.includes('spring-boot') || content.includes('org.springframework.boot')) {
        addDetection({
          category: 'framework',
          name: 'Spring Boot',
          version: null,
          confidence: 'high',
          evidence: `${filePath} -> spring-boot`,
        });
      }
    }

    // 8. Dockerfile
    if (filePath.endsWith('Dockerfile') || filePath.includes('Dockerfile')) {
      addDetection({
        category: 'build',
        name: 'Docker',
        version: null,
        confidence: 'high',
        evidence: filePath,
      });

      const fromMatch = content.match(/FROM\s+([a-zA-Z0-9_./-]+)(?::([a-zA-Z0-9_.-]+))?/i);
      if (fromMatch) {
        const image = fromMatch[1].toLowerCase();
        const tag = fromMatch[2] || null;
        const normalizedFrom = fromMatch[0].replace(/\s+/g, ' ');

        if (image.includes('node')) {
          addDetection({
            category: 'runtime',
            name: 'Node.js',
            version: tag,
            confidence: 'high',
            evidence: `${filePath} -> ${normalizedFrom}`,
          });
        } else if (image.includes('python')) {
          addDetection({
            category: 'runtime',
            name: 'Python',
            version: tag,
            confidence: 'high',
            evidence: `${filePath} -> ${normalizedFrom}`,
          });
        } else if (image.includes('golang') || image.includes('go')) {
          addDetection({
            category: 'runtime',
            name: 'Go',
            version: tag,
            confidence: 'high',
            evidence: `${filePath} -> ${normalizedFrom}`,
          });
        }
      }
    }
  }

  // 9. Tree-level detections (CI, Docker Compose, monorepo tools)
  const paths = tree.map((t) => t.path);

  if (paths.some((p) => p.startsWith('.github/workflows/'))) {
    addDetection({
      category: 'ci',
      name: 'GitHub Actions',
      version: null,
      confidence: 'high',
      evidence: '.github/workflows/',
    });
  }

  if (paths.some((p) => /(^|\/)docker-compose(\.[a-zA-Z0-9]+)?\.ya?ml$/i.test(p))) {
    addDetection({
      category: 'build',
      name: 'Docker Compose',
      version: null,
      confidence: 'high',
      evidence: 'docker-compose configuration detected',
    });
  }

  if (paths.some((p) => /(^|\/)Dockerfile$/i.test(p))) {
    addDetection({
      category: 'build',
      name: 'Docker',
      version: null,
      confidence: 'high',
      evidence: 'Dockerfile detected',
    });
  }

  if (paths.some((p) => p === 'pnpm-workspace.yaml')) {
    addDetection({
      category: 'build',
      name: 'pnpm workspaces',
      version: null,
      confidence: 'high',
      evidence: 'pnpm-workspace.yaml',
    });
  }

  if (paths.some((p) => p === 'turbo.json')) {
    addDetection({
      category: 'build',
      name: 'Turborepo',
      version: null,
      confidence: 'high',
      evidence: 'turbo.json',
    });
  }

  // Fallback language detections from file extensions
  const extCounts: Record<string, number> = {};
  for (const item of tree) {
    if (item.type === 'blob') {
      const ext = item.path.split('.').pop()?.toLowerCase() || '';
      extCounts[ext] = (extCounts[ext] || 0) + 1;
    }
  }

  if ((extCounts['ts'] || 0) + (extCounts['tsx'] || 0) > 0) {
    addDetection({
      category: 'language',
      name: 'TypeScript',
      version: null,
      confidence: 'high',
      evidence: `Found ${(extCounts['ts'] || 0) + (extCounts['tsx'] || 0)} TypeScript files`,
    });
  }

  if ((extCounts['js'] || 0) + (extCounts['jsx'] || 0) > 0 && !added.has('language:javascript')) {
    addDetection({
      category: 'language',
      name: 'JavaScript',
      version: null,
      confidence: 'high',
      evidence: `Found ${(extCounts['js'] || 0) + (extCounts['jsx'] || 0)} JavaScript files`,
    });
  }

  if ((extCounts['py'] || 0) > 0 && !added.has('language:python')) {
    addDetection({
      category: 'language',
      name: 'Python',
      version: null,
      confidence: 'high',
      evidence: `Found ${extCounts['py']} Python files`,
    });
  }

  if ((extCounts['go'] || 0) > 0 && !added.has('language:go')) {
    addDetection({
      category: 'language',
      name: 'Go',
      version: null,
      confidence: 'high',
      evidence: `Found ${extCounts['go']} Go files`,
    });
  }

  if ((extCounts['rs'] || 0) > 0 && !added.has('language:rust')) {
    addDetection({
      category: 'language',
      name: 'Rust',
      version: null,
      confidence: 'high',
      evidence: `Found ${extCounts['rs']} Rust files`,
    });
  }

  return detections;
}
