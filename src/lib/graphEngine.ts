import type {
  AiMemoryRecord,
  FileIntelligenceRecord,
  FolderRecord,
  VaultFileRecord,
  WorkspaceRecord,
} from './types';

export type GraphNodeKind =
  | 'file'
  | 'folder'
  | 'document'
  | 'person'
  | 'organization'
  | 'topic'
  | 'project'
  | 'location'
  | 'entity'
  | 'ai_relation';

export type GraphEdgeKind =
  | 'contains'
  | 'mentions'
  | 'references'
  | 'about'
  | 'shared_topic'
  | 'semantic_link'
  | 'project_link'
  | 'location';

export type GraphLayoutMode = 'force' | 'radial' | 'hierarchical' | 'cluster' | 'free';

export interface GraphNode3D {
  id: string;
  label: string;
  kind: GraphNodeKind;
  description: string;
  category?: string;
  fileId?: string;
  folderId?: string;
  sizeBytes?: number;
  summary?: string;
  degree: number;
  communityId: number;
  isOrphan: boolean;
  isRecent: boolean;
  x: number;
  y: number;
  z: number;
}

export interface GraphEdge3D {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  label: string;
  weight: number;
}

export interface GraphAnalytics {
  totalNodes: number;
  totalEdges: number;
  connectedDocuments: number;
  clusterCount: number;
  orphanFiles: GraphNode3D[];
  topHubs: GraphNode3D[];
  recentKnowledgeCount: number;
  density: number;
}

export interface BuiltKnowledgeGraph {
  nodes: GraphNode3D[];
  edges: GraphEdge3D[];
  analytics: GraphAnalytics;
}

export const NODE_STYLE: Record<GraphNodeKind, { color: string; label: string; size: number }> = {
  file: { color: '#38bdf8', label: 'Files', size: 1.05 },
  document: { color: '#0ea5e9', label: 'Documents', size: 1.12 },
  folder: { color: '#6366f1', label: 'Folders', size: 1.25 },
  project: { color: '#8b5cf6', label: 'Projects', size: 1.35 },
  person: { color: '#10b981', label: 'People', size: 0.88 },
  organization: { color: '#f59e0b', label: 'Organizations', size: 0.96 },
  topic: { color: '#ec4899', label: 'Topics', size: 0.86 },
  location: { color: '#a78bfa', label: 'Locations', size: 0.82 },
  entity: { color: '#22d3ee', label: 'Entities', size: 0.78 },
  ai_relation: { color: '#c084fc', label: 'AI Memory', size: 0.9 },
};

export const EDGE_STYLE: Record<GraphEdgeKind, { color: string; label: string }> = {
  contains: { color: '#6366f1', label: 'Folder / Workspace' },
  mentions: { color: '#10b981', label: 'People Mention' },
  references: { color: '#f59e0b', label: 'Org Reference' },
  about: { color: '#ec4899', label: 'Topic Link' },
  shared_topic: { color: '#38bdf8', label: 'Shared Topic' },
  semantic_link: { color: '#a855f7', label: 'AI Semantic' },
  project_link: { color: '#818cf8', label: 'Project Link' },
  location: { color: '#a78bfa', label: 'Location' },
};

function toMillis(val: { toDate?: () => Date } | Date | string | null | undefined): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && typeof val.toDate === 'function') return val.toDate().getTime();
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Pure TypeScript 3D Knowledge Graph builder with real community detection,
 * orphan discovery, hub ranking, and 5 deterministic 3D layouts.
 */
export function buildKnowledgeGraph(params: {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  memories?: AiMemoryRecord[];
  workspaces?: WorkspaceRecord[];
  layout?: GraphLayoutMode;
  maxFiles?: number;
}): BuiltKnowledgeGraph {
  const {
    files,
    folders,
    intelligenceRecords,
    memories = [],
    workspaces = [],
    layout = 'force',
    maxFiles = 80,
  } = params;

  const activeFiles = files.filter((f) => !f.isTrashed).slice(0, maxFiles);
  const activeFolders = folders.filter((d) => !d.isTrashed);
  const folderMap = new Map(activeFolders.map((d) => [d.id, d]));
  const intelMap = new Map(intelligenceRecords.map((r) => [r.fileId, r]));
  const sevenDaysAgo = Date.now() - 7 * 86_400_000;

  const nodeMap = new Map<string, GraphNode3D>();
  const edgeMap = new Map<string, GraphEdge3D>();

  const upsertNode = (n: Omit<GraphNode3D, 'degree' | 'communityId' | 'isOrphan' | 'x' | 'y' | 'z'>) => {
    if (!nodeMap.has(n.id)) {
      nodeMap.set(n.id, {
        ...n,
        degree: 0,
        communityId: 0,
        isOrphan: false,
        x: 0,
        y: 0,
        z: 0,
      });
    }
  };

  const addEdge = (source: string, target: string, kind: GraphEdgeKind, label: string, weight = 0.6) => {
    if (source === target || !nodeMap.has(source) || !nodeMap.has(target)) return;
    const key = source < target ? `${source}|${target}|${kind}` : `${target}|${source}|${kind}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight = Math.min(1, existing.weight + 0.15);
      return;
    }
    edgeMap.set(key, { id: key, source, target, kind, label, weight });
  };

  // Track topic -> fileIds for real cross-document semantic clustering
  const topicFiles = new Map<string, string[]>();

  for (const file of activeFiles) {
    const isDoc = file.category === 'document' || file.category === 'spreadsheet' || file.category === 'presentation';
    const intel = intelMap.get(file.id);
    const fNodeId = `file:${file.id}`;
    const updatedMs = toMillis(file.updatedAt) || toMillis(file.createdAt);

    upsertNode({
      id: fNodeId,
      label: file.name,
      kind: isDoc ? 'document' : 'file',
      description: intel?.documentType || `${file.category} file`,
      category: file.category,
      fileId: file.id,
      folderId: file.folderId,
      sizeBytes: file.sizeBytes,
      summary: intel?.summary || file.aiSummary || file.extractedTextPreview?.slice(0, 240) || '',
      isRecent: updatedMs >= sevenDaysAgo,
    });

    const folder = folderMap.get(file.folderId);
    if (folder) {
      const fldId = `folder:${folder.id}`;
      upsertNode({
        id: fldId,
        label: folder.name,
        kind: 'folder',
        description: 'Cloud storage folder',
        folderId: folder.id,
        isRecent: toMillis(folder.updatedAt) >= sevenDaysAgo,
      });
      addEdge(fldId, fNodeId, 'contains', 'contains', 0.85);
    }

    if (intel) {
      intel.people.slice(0, 5).forEach((p) => {
        const clean = p.trim();
        if (!clean) return;
        const id = `person:${clean.toLowerCase()}`;
        upsertNode({ id, label: clean, kind: 'person', description: 'Person entity extracted by AI', isRecent: false });
        addEdge(fNodeId, id, 'mentions', 'mentions person', 0.72);
      });
      intel.organizations.slice(0, 5).forEach((o) => {
        const clean = o.trim();
        if (!clean) return;
        const id = `org:${clean.toLowerCase()}`;
        upsertNode({ id, label: clean, kind: 'organization', description: 'Organization entity', isRecent: false });
        addEdge(fNodeId, id, 'references', 'references org', 0.72);
      });
      intel.topics.slice(0, 4).forEach((t) => {
        const clean = t.trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        const id = `topic:${key}`;
        upsertNode({ id, label: clean, kind: 'topic', description: 'Document topic', isRecent: false });
        addEdge(fNodeId, id, 'about', 'about topic', 0.8);
        const list = topicFiles.get(key) || [];
        list.push(fNodeId);
        topicFiles.set(key, list);
      });
      intel.locations.slice(0, 3).forEach((l) => {
        const clean = l.trim();
        if (!clean) return;
        const id = `loc:${clean.toLowerCase()}`;
        upsertNode({ id, label: clean, kind: 'location', description: 'Location entity', isRecent: false });
        addEdge(fNodeId, id, 'location', 'location', 0.6);
      });
      intel.tags.slice(0, 3).forEach((tag) => {
        const clean = tag.trim();
        if (!clean) return;
        const id = `entity:${clean.toLowerCase()}`;
        upsertNode({ id, label: clean, kind: 'entity', description: 'Extracted tag / entity', isRecent: false });
        addEdge(fNodeId, id, 'semantic_link', 'tagged', 0.45);
      });
    } else {
      file.aiKeywords.slice(0, 3).forEach((kw) => {
        const clean = kw.trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        const id = `topic:${key}`;
        upsertNode({ id, label: clean, kind: 'topic', description: 'Keyword topic', isRecent: false });
        addEdge(fNodeId, id, 'about', 'keyword', 0.55);
        const list = topicFiles.get(key) || [];
        list.push(fNodeId);
        topicFiles.set(key, list);
      });
    }
  }

  // Cross-document similarity links from shared topics
  let sharedEdgeBudget = 48;
  for (const [topic, fIds] of topicFiles.entries()) {
    if (fIds.length < 2 || sharedEdgeBudget <= 0) continue;
    for (let i = 0; i < fIds.length && sharedEdgeBudget > 0; i++) {
      for (let j = i + 1; j < fIds.length && sharedEdgeBudget > 0; j++) {
        addEdge(fIds[i], fIds[j], 'shared_topic', `shared: ${topic}`, 0.65);
        sharedEdgeBudget--;
      }
    }
  }

  // Workspaces as project nodes
  workspaces.slice(0, 16).forEach((ws) => {
    const pId = `project:${ws.id}`;
    upsertNode({
      id: pId,
      label: ws.name,
      kind: 'project',
      description: ws.description || `Project workspace (${ws.memberEmails.length} members)`,
      isRecent: toMillis(ws.updatedAt) >= sevenDaysAgo,
    });
    ws.fileIds.forEach((fid) => {
      addEdge(pId, `file:${fid}`, 'project_link', 'workspace file', 0.9);
    });
  });

  // Active AI Memory facts as ai_relation nodes
  memories
    .filter((m) => m.status === 'active')
    .slice(0, 24)
    .forEach((m) => {
      const mId = `mem:${m.id}`;
      upsertNode({
        id: mId,
        label: m.fact.length > 36 ? `${m.fact.slice(0, 34)}…` : m.fact,
        kind: 'ai_relation',
        description: `AI Memory (${m.topic})`,
        summary: m.fact,
        fileId: m.sourceFileId || undefined,
        isRecent: toMillis(m.updatedAt) >= sevenDaysAgo,
      });
      if (m.sourceFileId) addEdge(mId, `file:${m.sourceFileId}`, 'semantic_link', 'source memory', 0.78);
      if (m.topic) {
        const tKey = m.topic.toLowerCase();
        const tId = `topic:${tKey}`;
        if (nodeMap.has(tId)) addEdge(mId, tId, 'about', 'memory topic', 0.6);
      }
    });

  const nodes = Array.from(nodeMap.values());
  const edges = Array.from(edgeMap.values());

  // Compute degree & adjacency
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    const a = nodeMap.get(e.source);
    const b = nodeMap.get(e.target);
    if (a && b) {
      a.degree += 1;
      b.degree += 1;
      adj.get(a.id)!.push(b.id);
      adj.get(b.id)!.push(a.id);
    }
  });

  // Community detection via connected-component BFS + size capping
  const visited = new Set<string>();
  let nextComm = 1;
  for (const n of nodes) {
    if (n.degree === 0) {
      n.isOrphan = n.kind === 'file' || n.kind === 'document';
      n.communityId = 0;
      continue;
    }
    if (visited.has(n.id)) continue;
    const queue = [n.id];
    visited.add(n.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currNode = nodeMap.get(curr);
      if (currNode) currNode.communityId = nextComm;
      for (const nb of adj.get(curr) || []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    nextComm++;
  }

  // Apply chosen 3D layout
  applyLayout(nodes, edges, layout);

  const fileOrDocNodes = nodes.filter((n) => n.kind === 'file' || n.kind === 'document');
  const orphanFiles = fileOrDocNodes.filter((n) => n.isOrphan);
  const connectedDocuments = fileOrDocNodes.length - orphanFiles.length;
  const clusterIds = new Set(nodes.filter((n) => n.communityId > 0).map((n) => n.communityId));
  const topHubs = [...nodes].sort((a, b) => b.degree - a.degree).slice(0, 6);
  const nLen = nodes.length;
  const density = nLen > 1 ? Number(((2 * edges.length) / (nLen * (nLen - 1))).toFixed(3)) : 0;

  return {
    nodes,
    edges,
    analytics: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      connectedDocuments,
      clusterCount: clusterIds.size,
      orphanFiles,
      topHubs,
      recentKnowledgeCount: nodes.filter((n) => n.isRecent).length,
      density,
    },
  };
}

function applyLayout(nodes: GraphNode3D[], edges: GraphEdge3D[], mode: GraphLayoutMode) {
  if (nodes.length === 0) return;

  // Deterministic initial spherical seed
  nodes.forEach((n, idx) => {
    const h = deterministicHash(n.id);
    const phi = Math.acos(1 - (2 * (idx + 0.5)) / Math.max(1, nodes.length));
    const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
    const baseR = n.kind === 'folder' || n.kind === 'project' ? 10 : n.kind === 'file' || n.kind === 'document' ? 16 : 24;
    n.x = baseR * Math.sin(phi) * Math.cos(theta) + ((h % 100) / 100 - 0.5) * 1.5;
    n.y = baseR * Math.cos(phi) * 0.72;
    n.z = baseR * Math.sin(phi) * Math.sin(theta) + (((h >> 4) % 100) / 100 - 0.5) * 1.5;
  });

  if (mode === 'radial') {
    const inner = nodes.filter((n) => n.kind === 'folder' || n.kind === 'project');
    const mid = nodes.filter((n) => n.kind === 'file' || n.kind === 'document');
    const outer = nodes.filter((n) => !['folder', 'project', 'file', 'document'].includes(n.kind));
    const ring = (arr: GraphNode3D[], r: number, yAmp: number) => {
      arr.forEach((n, i) => {
        const a = (i / Math.max(1, arr.length)) * Math.PI * 2;
        n.x = Math.cos(a) * r;
        n.z = Math.sin(a) * r;
        n.y = Math.sin(a * 2 + i) * yAmp;
      });
    };
    ring(inner, 8, 2);
    ring(mid, 17, 4.5);
    ring(outer, 27, 7);
    return;
  }

  if (mode === 'hierarchical') {
    const tiers: GraphNode3D[][] = [[], [], []];
    nodes.forEach((n) => {
      if (n.kind === 'project' || n.kind === 'folder') tiers[0].push(n);
      else if (n.kind === 'file' || n.kind === 'document') tiers[1].push(n);
      else tiers[2].push(n);
    });
    const yLevels = [13, 0, -12];
    tiers.forEach((tier, tIdx) => {
      const cols = Math.max(1, Math.ceil(Math.sqrt(tier.length)));
      tier.forEach((n, i) => {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const rows = Math.ceil(tier.length / cols);
        n.x = (col - (cols - 1) / 2) * 7.2;
        n.y = yLevels[tIdx];
        n.z = (row - (rows - 1) / 2) * 7.2;
      });
    });
    return;
  }

  if (mode === 'cluster') {
    const groups = new Map<number, GraphNode3D[]>();
    nodes.forEach((n) => {
      const g = groups.get(n.communityId) || [];
      g.push(n);
      groups.set(n.communityId, g);
    });
    const entries = Array.from(groups.entries());
    entries.forEach(([commId, list], gIdx) => {
      const angle = (gIdx / Math.max(1, entries.length)) * Math.PI * 2;
      const clusterR = commId === 0 ? 28 : entries.length === 1 ? 0 : 18;
      const cx = Math.cos(angle) * clusterR;
      const cz = Math.sin(angle) * clusterR;
      const cy = Math.sin(gIdx * 1.7) * 5;
      list.forEach((n, i) => {
        const a = (i / Math.max(1, list.length)) * Math.PI * 2;
        const localR = list.length === 1 ? 0 : Math.min(9.5, 2.8 + Math.sqrt(list.length) * 1.6);
        n.x = cx + Math.cos(a) * localR;
        n.y = cy + Math.sin(i * 2.1) * 3.2;
        n.z = cz + Math.sin(a) * localR;
      });
    });
    return;
  }

  if (mode === 'free') {
    nodes.forEach((n, i) => {
      const h = deterministicHash(`${n.id}-free`);
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, nodes.length));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i * 1.3;
      const r = 10 + (h % 20);
      n.x = r * Math.sin(phi) * Math.cos(theta);
      n.y = r * Math.cos(phi) * 0.8;
      n.z = r * Math.sin(phi) * Math.sin(theta);
    });
    return;
  }

  // Default: bounded 3D force-directed layout (capped iterations for integrated GPUs)
  const indexById = new Map(nodes.map((n, i) => [n.id, i]));
  const vx = new Float32Array(nodes.length);
  const vy = new Float32Array(nodes.length);
  const vz = new Float32Array(nodes.length);
  const iters = nodes.length > 140 ? 24 : 42;
  const repulsion = 22;

  for (let step = 0; step < iters; step++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        const distSq = dx * dx + dy * dy + dz * dz + 0.8;
        if (distSq > 900) continue;
        const f = repulsion / distSq;
        const inv = f / Math.sqrt(distSq);
        vx[i] += dx * inv;
        vy[i] += dy * inv;
        vz[i] += dz * inv;
        vx[j] -= dx * inv;
        vy[j] -= dy * inv;
        vz[j] -= dz * inv;
      }
    }

    for (const e of edges) {
      const ia = indexById.get(e.source);
      const ib = indexById.get(e.target);
      if (ia === undefined || ib === undefined) continue;
      const a = nodes[ia];
      const b = nodes[ib];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.001;
      const targetLen = 6.5 + (1 - e.weight) * 5;
      const pull = (dist - targetLen) * 0.06 * e.weight;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      const fz = (dz / dist) * pull;
      vx[ia] += fx;
      vy[ia] += fy;
      vz[ia] += fz;
      vx[ib] -= fx;
      vy[ib] -= fy;
      vz[ib] -= fz;
    }

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      // Gentle center gravity
      vx[i] = (vx[i] - n.x * 0.012) * 0.72;
      vy[i] = (vy[i] - n.y * 0.016) * 0.72;
      vz[i] = (vz[i] - n.z * 0.012) * 0.72;
      n.x = Math.max(-36, Math.min(36, n.x + vx[i]));
      n.y = Math.max(-24, Math.min(24, n.y + vy[i]));
      n.z = Math.max(-36, Math.min(36, n.z + vz[i]));
    }
  }
}

export function getConnectedNodeIds(nodeId: string, edges: GraphEdge3D[]): Set<string> {
  const s = new Set<string>([nodeId]);
  for (const e of edges) {
    if (e.source === nodeId) s.add(e.target);
    if (e.target === nodeId) s.add(e.source);
  }
  return s;
}

export function expandSelectionIds(current: Set<string>, edges: GraphEdge3D[]): Set<string> {
  const next = new Set(current);
  for (const e of edges) {
    if (current.has(e.source)) next.add(e.target);
    if (current.has(e.target)) next.add(e.source);
  }
  return next;
}
