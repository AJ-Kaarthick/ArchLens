import type {
  AnalysisResult,
  ArchitectureDiff,
  EcosystemId,
  HotspotDelta,
  ImportGraphSummary,
  LanguageDelta,
  ModuleImportEdge,
  TechStackDetection,
  TechStackVersionChange,
} from '../contracts/repository.js';

const FILE_SAMPLE_LIMIT = 25;
const HOTSPOT_DELTA_LIMIT = 15;

function diffSortedStringLists(
  baseItems: string[],
  headItems: string[]
): { added: string[]; removed: string[] } {
  const baseSet = new Set(baseItems);
  const headSet = new Set(headItems);

  const added = Array.from(headSet)
    .filter((item) => !baseSet.has(item))
    .sort((a, b) => a.localeCompare(b));

  const removed = Array.from(baseSet)
    .filter((item) => !headSet.has(item))
    .sort((a, b) => a.localeCompare(b));

  return { added, removed };
}

function buildHotspotCountsMap(
  summary?: ImportGraphSummary
): Map<string, { inbound: number; outbound: number; ecosystem: EcosystemId }> {
  const map = new Map<string, { inbound: number; outbound: number; ecosystem: EcosystemId }>();
  if (!summary) return map;

  for (const edge of summary.edges) {
    const fromEntry = map.get(edge.from) ?? {
      inbound: 0,
      outbound: 0,
      ecosystem: edge.ecosystem,
    };
    fromEntry.outbound += 1;
    map.set(edge.from, fromEntry);

    const toEntry = map.get(edge.to) ?? {
      inbound: 0,
      outbound: 0,
      ecosystem: edge.ecosystem,
    };
    toEntry.inbound += 1;
    map.set(edge.to, toEntry);
  }

  for (const spot of summary.hotspots) {
    map.set(spot.path, {
      inbound: spot.inboundCount,
      outbound: spot.outboundCount,
      ecosystem: spot.ecosystem,
    });
  }

  return map;
}

function sortEdges(edges: ModuleImportEdge[]): ModuleImportEdge[] {
  return [...edges].sort((a, b) => {
    const fromCmp = a.from.localeCompare(b.from);
    if (fromCmp !== 0) return fromCmp;
    return a.to.localeCompare(b.to);
  });
}

function sortTechDetections(items: TechStackDetection[]): TechStackDetection[] {
  return [...items].sort((a, b) => {
    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) return catCmp;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
}

/**
 * Deterministically compares two `AnalysisResult` snapshots (`base` -> `head`)
 * across tech stack, architecture topology, import hotspots, metrics, and file tree.
 */
export function diffAnalyses(base: AnalysisResult, head: AnalysisResult): ArchitectureDiff {
  const baseSha = base.commitSha ?? 'unknown';
  const headSha = head.commitSha ?? 'unknown';
  const isSameCommit =
    base.commitSha !== null && head.commitSha !== null && base.commitSha === head.commitSha;

  // 1. Tech Stack deltas
  const baseTechMap = new Map<string, TechStackDetection>();
  for (const item of base.techStack) {
    baseTechMap.set(`${item.category}:${item.name.toLowerCase()}`, item);
  }
  const headTechMap = new Map<string, TechStackDetection>();
  for (const item of head.techStack) {
    headTechMap.set(`${item.category}:${item.name.toLowerCase()}`, item);
  }

  const techAdded: TechStackDetection[] = [];
  const techRemoved: TechStackDetection[] = [];
  const versionChanged: TechStackVersionChange[] = [];

  for (const [key, headItem] of headTechMap.entries()) {
    const baseItem = baseTechMap.get(key);
    if (!baseItem) {
      techAdded.push(headItem);
    } else if ((baseItem.version ?? null) !== (headItem.version ?? null)) {
      versionChanged.push({
        name: headItem.name,
        category: headItem.category,
        fromVersion: baseItem.version ?? null,
        toVersion: headItem.version ?? null,
      });
    }
  }

  for (const [key, baseItem] of baseTechMap.entries()) {
    if (!headTechMap.has(key)) {
      techRemoved.push(baseItem);
    }
  }

  versionChanged.sort((a, b) => {
    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) return catCmp;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });

  // 2. Architecture topology deltas
  const workspacesDiff = diffSortedStringLists(
    base.architecture.workspaces,
    head.architecture.workspaces
  );
  const patternsDiff = diffSortedStringLists(
    base.architecture.detectedPatterns,
    head.architecture.detectedPatterns
  );
  const entrypointsDiff = diffSortedStringLists(
    base.architecture.primaryEntrypoints,
    head.architecture.primaryEntrypoints
  );
  const landmarksDiff = diffSortedStringLists(
    base.architecture.keyLandmarks.map((l) => l.path),
    head.architecture.keyLandmarks.map((l) => l.path)
  );

  // 3. Static Import Graph & Hotspot deltas (gracefully handles snapshots without importGraph)
  const baseImportGraph = base.architecture.importGraph;
  const headImportGraph = head.architecture.importGraph;
  const importGraphAvailable = Boolean(baseImportGraph || headImportGraph);

  const baseEdges = baseImportGraph?.edges ?? [];
  const headEdges = headImportGraph?.edges ?? [];
  const baseEdgeMap = new Map<string, ModuleImportEdge>();
  for (const edge of baseEdges) {
    baseEdgeMap.set(`${edge.from}=>${edge.to}`, edge);
  }
  const headEdgeMap = new Map<string, ModuleImportEdge>();
  for (const edge of headEdges) {
    headEdgeMap.set(`${edge.from}=>${edge.to}`, edge);
  }

  const addedEdges: ModuleImportEdge[] = [];
  const removedEdges: ModuleImportEdge[] = [];
  for (const [key, edge] of headEdgeMap.entries()) {
    if (!baseEdgeMap.has(key)) addedEdges.push(edge);
  }
  for (const [key, edge] of baseEdgeMap.entries()) {
    if (!headEdgeMap.has(key)) removedEdges.push(edge);
  }

  const baseCounts = buildHotspotCountsMap(baseImportGraph);
  const headCounts = buildHotspotCountsMap(headImportGraph);
  const allHotspotPaths = new Set<string>([...baseCounts.keys(), ...headCounts.keys()]);

  const hotspotDeltas: HotspotDelta[] = [];
  for (const filePath of allHotspotPaths) {
    const b = baseCounts.get(filePath);
    const h = headCounts.get(filePath);
    const baseInbound = b?.inbound ?? 0;
    const headInbound = h?.inbound ?? 0;
    const baseOutbound = b?.outbound ?? 0;
    const headOutbound = h?.outbound ?? 0;
    const inboundDelta = headInbound - baseInbound;
    const outboundDelta = headOutbound - baseOutbound;

    if (inboundDelta === 0 && outboundDelta === 0) continue;

    hotspotDeltas.push({
      path: filePath,
      ecosystem: h?.ecosystem ?? b!.ecosystem,
      baseInbound,
      headInbound,
      inboundDelta,
      baseOutbound,
      headOutbound,
      outboundDelta,
    });
  }

  hotspotDeltas.sort((a, b) => {
    const inDiff = Math.abs(b.inboundDelta) - Math.abs(a.inboundDelta);
    if (inDiff !== 0) return inDiff;
    const outDiff = Math.abs(b.outboundDelta) - Math.abs(a.outboundDelta);
    if (outDiff !== 0) return outDiff;
    return a.path.localeCompare(b.path);
  });

  // 4. Metrics & Language deltas
  const allLanguages = new Set<string>([
    ...Object.keys(base.metrics.languages),
    ...Object.keys(head.metrics.languages),
  ]);
  const languageDeltas: LanguageDelta[] = [];
  for (const language of allLanguages) {
    const b = base.metrics.languages[language];
    const h = head.metrics.languages[language];
    const baseFiles = b?.fileCount ?? 0;
    const headFiles = h?.fileCount ?? 0;
    const baseBytes = b?.bytes ?? 0;
    const headBytes = h?.bytes ?? 0;
    const fileDelta = headFiles - baseFiles;
    const byteDelta = headBytes - baseBytes;

    if (fileDelta === 0 && byteDelta === 0) continue;

    languageDeltas.push({
      language,
      baseFiles,
      headFiles,
      fileDelta,
      baseBytes,
      headBytes,
      byteDelta,
    });
  }
  languageDeltas.sort((a, b) => {
    const byteDiff = Math.abs(b.byteDelta) - Math.abs(a.byteDelta);
    if (byteDiff !== 0) return byteDiff;
    return a.language.localeCompare(b.language);
  });

  // 5. File tree deltas (blobs/files only, capped sample lists)
  const fileDiff = diffSortedStringLists(
    base.tree.filter((item) => item.type === 'file').map((item) => item.path),
    head.tree.filter((item) => item.type === 'file').map((item) => item.path)
  );

  return {
    repository: {
      owner: head.repository.owner,
      name: head.repository.name,
    },
    base: {
      commitSha: baseSha,
      analyzedAt: base.analyzedAt,
    },
    head: {
      commitSha: headSha,
      analyzedAt: head.analyzedAt,
    },
    isSameCommit,
    techStack: {
      added: sortTechDetections(techAdded),
      removed: sortTechDetections(techRemoved),
      versionChanged,
    },
    architecture: {
      workspacesAdded: workspacesDiff.added,
      workspacesRemoved: workspacesDiff.removed,
      patternsAdded: patternsDiff.added,
      patternsRemoved: patternsDiff.removed,
      entrypointsAdded: entrypointsDiff.added,
      entrypointsRemoved: entrypointsDiff.removed,
      landmarksAdded: landmarksDiff.added,
      landmarksRemoved: landmarksDiff.removed,
      importGraph: {
        available: importGraphAvailable,
        edgeCountDelta:
          (headImportGraph?.totalEdges ?? headEdges.length) -
          (baseImportGraph?.totalEdges ?? baseEdges.length),
        addedEdges: sortEdges(addedEdges),
        removedEdges: sortEdges(removedEdges),
        hotspotDeltas: hotspotDeltas.slice(0, HOTSPOT_DELTA_LIMIT),
      },
    },
    metrics: {
      totalFilesDelta: head.metrics.totalFiles - base.metrics.totalFiles,
      totalBytesDelta: head.metrics.totalBytes - base.metrics.totalBytes,
      languageDeltas,
    },
    files: {
      addedCount: fileDiff.added.length,
      removedCount: fileDiff.removed.length,
      addedSample: fileDiff.added.slice(0, FILE_SAMPLE_LIMIT),
      removedSample: fileDiff.removed.slice(0, FILE_SAMPLE_LIMIT),
      truncated:
        fileDiff.added.length > FILE_SAMPLE_LIMIT || fileDiff.removed.length > FILE_SAMPLE_LIMIT,
    },
  };
}
