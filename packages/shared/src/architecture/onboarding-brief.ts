import type { AnalysisResult } from '../contracts/repository.js';
import { buildArchitectureGraph, serializeGraphToMermaid } from './graph.js';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, exp);
  return `${exp === 0 ? Math.round(value) : value.toFixed(1)} ${units[exp]}`;
}

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

/**
 * Generates a deterministic, copy-paste-ready `ARCHITECTURE.md` onboarding brief
 * strictly from verified Phase 2 analysis facts and Mermaid graph serialization.
 */
export function buildOnboardingBrief(analysis: AnalysisResult): string {
  const { repository, commitSha, architecture, techStack, metrics } = analysis;
  const fullName = `${repository.owner}/${repository.name}`;
  const lines: string[] = [];

  lines.push(`# Architecture Brief: ${fullName}`);
  lines.push('');

  if (repository.description) {
    lines.push(`> ${repository.description.replace(/\r?\n/g, ' ').trim()}`);
    lines.push('');
  }

  lines.push(`- **Repository:** ${repository.url}`);
  lines.push(`- **Default Branch:** \`${repository.defaultBranch}\``);
  if (commitSha) {
    lines.push(`- **Analyzed Commit:** \`${commitSha}\``);
  }
  lines.push(`- **Primary Language:** ${repository.primaryLanguage ?? 'Unknown'}`);
  lines.push(
    `- **Structure:** ${
      architecture.isMonorepo
        ? `Monorepo${architecture.monorepoTool ? ` (${architecture.monorepoTool})` : ''}`
        : 'Standard Single Repository'
    }`
  );
  if (architecture.detectedPatterns.length > 0) {
    lines.push(`- **Detected Patterns:** ${architecture.detectedPatterns.join(', ')}`);
  }

  if (architecture.isMonorepo && architecture.workspaces.length > 0) {
    lines.push('');
    lines.push('## Workspaces / Packages');
    lines.push('');
    for (const ws of architecture.workspaces) {
      lines.push(`- \`${ws}\``);
    }
  }

  lines.push('');
  lines.push('## Start Here: Recommended Reading Order');
  lines.push('');
  if (architecture.readingGuidance && architecture.readingGuidance.length > 0) {
    const orderedGuidance = [...architecture.readingGuidance].sort((a, b) => a.step - b.step);
    for (const item of orderedGuidance) {
      const evidenceNote = item.evidence
        ? ` _(evidence (${item.evidenceSource ?? 'verified'}): \`${item.evidence}\`)_`
        : '';
      lines.push(
        `${item.step}. \`${item.path}\` (**${item.role}**) — ${item.rationale}${evidenceNote}`
      );
    }
  } else {
    lines.push('_No reading guidance steps detected for this repository._');
  }

  lines.push('');
  lines.push('## Primary Runtime Entrypoints');
  lines.push('');
  if (architecture.primaryEntrypoints.length > 0) {
    for (const entry of architecture.primaryEntrypoints) {
      lines.push(`- \`${entry}\``);
    }
  } else {
    lines.push('_No primary runtime entrypoints detected._');
  }

  lines.push('');
  lines.push('## Key Landmarks');
  lines.push('');
  if (architecture.keyLandmarks.length > 0) {
    for (const lm of architecture.keyLandmarks) {
      const desc = lm.description ? ` — ${lm.description}` : '';
      lines.push(`- \`${lm.path}\` (${lm.type})${desc}`);
    }
  } else {
    lines.push('_No key landmarks detected._');
  }

  lines.push('');
  lines.push('## Tech Stack');
  lines.push('');
  if (techStack.length > 0) {
    lines.push('| Technology | Category | Confidence | Evidence |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const item of techStack) {
      const label = item.version ? `${item.name} (${item.version})` : item.name;
      lines.push(
        `| ${escapeTableCell(label)} | ${escapeTableCell(item.category)} | ${escapeTableCell(
          item.confidence
        )} | \`${escapeTableCell(item.evidence)}\` |`
      );
    }
  } else {
    lines.push('_No frameworks, runtimes, or build tools detected from manifests._');
  }

  lines.push('');
  lines.push('## Structural Metrics');
  lines.push('');
  lines.push(`- **Total Files Analyzed:** ${metrics.totalFiles.toLocaleString('en-US')}`);
  lines.push(`- **Total Size:** ${formatBytes(metrics.totalBytes)}`);
  const topLanguages = Object.entries(metrics.languages)
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .slice(0, 6);
  if (topLanguages.length > 0) {
    const langSummary = topLanguages
      .map(
        ([lang, stat]) =>
          `${lang} (${stat.percentage.toFixed(1)}%, ${stat.fileCount} ${
            stat.fileCount === 1 ? 'file' : 'files'
          })`
      )
      .join(', ');
    lines.push(`- **Top Languages:** ${langSummary}`);
  }

  if (
    architecture.importGraph &&
    (architecture.importGraph.hotspots.length > 0 || architecture.importGraph.edges.length > 0)
  ) {
    const ig = architecture.importGraph;
    lines.push('');
    lines.push('## Module Hotspots & Static Imports');
    lines.push('');
    lines.push(
      `- **Analyzed Source Files:** ${ig.analyzedFiles} (${
        ig.truncated ? 'bounded sample' : 'complete match'
      })`
    );
    lines.push(`- **Resolved Internal Import Edges:** ${ig.totalEdges}`);

    if (ig.hotspots.length > 0) {
      lines.push('');
      lines.push('| File | Inbound | Outbound | Ecosystem |');
      lines.push('| :--- | ---: | ---: | :--- |');
      for (const spot of ig.hotspots.slice(0, 10)) {
        lines.push(
          `| \`${escapeTableCell(spot.path)}\` | ${spot.inboundCount} | ${
            spot.outboundCount
          } | ${escapeTableCell(spot.ecosystem)} |`
        );
      }
    }

    if (ig.edges.length > 0) {
      lines.push('');
      lines.push('**Resolved Module Imports (sample):**');
      lines.push('');
      for (const edge of ig.edges.slice(0, 15)) {
        lines.push(`- \`${edge.from}\` -> \`${edge.to}\` (\`${edge.specifier}\`)`);
      }
    }
  }

  lines.push('');
  lines.push('## Architecture Map');
  lines.push('');
  lines.push('```mermaid');
  lines.push(serializeGraphToMermaid(buildArchitectureGraph(analysis)));
  lines.push('```');
  lines.push('');

  return lines.join('\n');
}
