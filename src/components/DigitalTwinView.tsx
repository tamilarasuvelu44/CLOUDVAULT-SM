import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  SlidersHorizontal,
  GitBranch,
  Star,
  Search,
  Sparkles,
  Send,
  ChevronDown,
  ChevronUp,
  X,
  FileText,
  Folder,
  Activity as ActivityIcon,
  ShieldCheck,
  ShieldAlert,
  HardDrive,
  DatabaseBackup,
  ExternalLink,
  Network,
  RotateCcw,
  Maximize2,
  Minimize2,
  Orbit,
  BarChart3,
  FolderTree,
  Loader2,
  ArrowLeft,
  Info,
} from 'lucide-react';
import type {
  ActivityRecord,
  BackupRecord,
  FileIntelligenceRecord,
  FolderRecord,
  SecurityScanRecord,
  UserProfile,
  VaultFileRecord,
} from '../lib/types';
import { db } from '../lib/firebase';
import {
  createStarfield,
  detectSoftwareWebGL,
  disposeSceneTree,
  isWebGLAvailable,
  scheduleAfterDraw,
  type QualityMode,
} from './three/sceneUtils';
import { authedFetch } from '../lib/apiClient';
import { formatBytes } from '../lib/validation';

export type TwinMode = 'galaxy' | 'blocks' | 'folders' | 'activity';

interface DigitalTwinViewProps {
  userId?: string;
  profile?: UserProfile | null;
  files: VaultFileRecord[];
  folders: FolderRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  securityScans?: SecurityScanRecord[];
  backups?: BackupRecord[];
  activities?: ActivityRecord[];
  focusFileId?: string | null;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onNavigateFolder: (folderId: string) => void;
  onExploreInKnowledgeGraph?: (fileId: string) => void;
  onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type TwinSelection =
  | { kind: 'file'; file: VaultFileRecord }
  | { kind: 'folder'; folder: FolderRecord }
  | { kind: 'activity'; activity: ActivityRecord };

interface ConstellationNode {
  id: string;
  label: string;
  sublabel: string;
  kind: 'file' | 'folder';
  color: string;
  pos: THREE.Vector3;
  size: number;
  degree: number;
  file?: VaultFileRecord;
  folder?: FolderRecord;
}

interface ConstellationEdge {
  source: string;
  target: string;
  color: string;
  kind: 'folder' | 'topic' | 'security';
}

interface AiChatItem {
  role: 'assistant' | 'user';
  content: string;
  matchedFileIds?: string[];
}

const CATEGORY_COLORS: Record<string, string> = {
  document: '#38bdf8',
  image: '#34d399',
  spreadsheet: '#22c55e',
  presentation: '#f59e0b',
  audio: '#e879f9',
  video: '#fb7185',
  archive: '#a78bfa',
  code: '#67e8f9',
  other: '#94a3b8',
};

const ACTION_COLORS: Record<string, string> = {
  upload: '#38bdf8',
  download: '#34d399',
  share: '#a78bfa',
  revoke: '#fb923c',
  delete: '#fb7185',
  restore: '#22c55e',
  rename: '#60a5fa',
  move: '#818cf8',
  version: '#2dd4bf',
  ai_search: '#c084fc',
  ai_summary: '#e879f9',
};

const MODE_OPTIONS: Array<{ id: TwinMode; label: string; icon: typeof Orbit }> = [
  { id: 'galaxy', label: 'Constellation', icon: Orbit },
  { id: 'blocks', label: 'Storage', icon: BarChart3 },
  { id: 'folders', label: 'Folders', icon: FolderTree },
  { id: 'activity', label: 'Activity', icon: ActivityIcon },
];

const FILE_CATEGORIES = [
  'all',
  'document',
  'image',
  'spreadsheet',
  'presentation',
  'code',
  'archive',
  'audio',
  'video',
  'other',
];

const AI_QUICK_PROMPTS = [
  'Summarize my largest files',
  'Which files lack backups or encryption?',
  'Analyze my vault storage health',
];

function toMillis(val: { toDate?: () => Date } | Date | string | null | undefined): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && typeof val.toDate === 'function') return val.toDate().getTime();
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDateShort(val: { toDate?: () => Date } | Date | string | null | undefined): string {
  const ms = toMillis(val);
  if (!ms) return 'Unknown';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
 * Generates a crisp starburst diffraction-spike sprite texture matching the
 * luminous hub flares (core glow + concentric halo ring + 8 radial rays).
 */
function createStarburstFlareTexture(hexColor: string, isHub: boolean): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const mid = size / 2;

  // Soft outer radial halo
  const grad = ctx.createRadialGradient(mid, mid, 0, mid, mid, mid);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.1, `${hexColor}ff`);
  grad.addColorStop(0.28, `${hexColor}77`);
  grad.addColorStop(0.55, `${hexColor}1e`);
  grad.addColorStop(1, `${hexColor}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (isHub) {
    // Crisp concentric radar ring
    ctx.strokeStyle = `${hexColor}55`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mid, mid, mid * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    // 8 delicate starburst diffraction spikes
    ctx.save();
    ctx.translate(mid, mid);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      const spikeGrad = ctx.createLinearGradient(0, 0, mid * 0.88, 0);
      spikeGrad.addColorStop(0, `${hexColor}cc`);
      spikeGrad.addColorStop(0.5, `${hexColor}44`);
      spikeGrad.addColorStop(1, `${hexColor}00`);
      ctx.strokeStyle = spikeGrad;
      ctx.lineWidth = i % 2 === 0 ? 4.2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(mid * (i % 2 === 0 ? 0.88 : 0.62), 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Clean bold floating white micro-label (zero heavy box) matching the constellation screenshot.
 */
function createConstellationLabel(text: string, isPrimary = false): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const maxLen = isPrimary ? 24 : 18;
  const display = text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
  const fontSize = isPrimary ? 24 : 18;
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const w = Math.min(512, Math.max(72, Math.ceil(ctx.measureText(display).width + 20)));
  const h = fontSize + 14;
  canvas.width = w;
  canvas.height = h;

  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = isPrimary ? '#ffffff' : '#dbeafe';
  ctx.shadowColor = 'rgba(2, 2, 10, 0.96)';
  ctx.shadowBlur = 7;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, w / 2, h / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    opacity: isPrimary ? 1 : 0.86,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = isPrimary ? 28 : 20;
  const sc = isPrimary ? 0.044 : 0.036;
  sprite.scale.set(w * sc, h * sc, 1);
  return sprite;
}

/**
 * Creates a thick luminous 3D ray cylinder between two points (so highlighted beams
 * actually render bold and dramatic on ANGLE / Windows / integrated WebGL).
 */
function createBeamCylinder(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  colorHex: string,
  opacity = 0.88,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, 6, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/**
 * Shortest BFS path across constellation edges for the interactive Path Finder tool.
 */
function findShortestPath(
  startId: string,
  endId: string,
  edges: ConstellationEdge[],
): string[] {
  if (startId === endId) return [startId];
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }
  const visited = new Set<string>([startId]);
  const parent = new Map<string, string>();
  const queue: string[] = [startId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nb of adj.get(curr) || []) {
      if (visited.has(nb)) continue;
      visited.add(nb);
      parent.set(nb, curr);
      if (nb === endId) {
        const path: string[] = [endId];
        let step = curr;
        while (step) {
          path.unshift(step);
          step = parent.get(step) || '';
          if (step === startId) {
            path.unshift(startId);
            break;
          }
        }
        return path;
      }
      queue.push(nb);
    }
  }
  return [];
}

export function DigitalTwinView({
  userId,
  profile,
  files: propFiles,
  folders: propFolders,
  intelligenceRecords,
  securityScans = [],
  backups = [],
  activities: propActivities = [],
  focusFileId,
  onSelectFileDetail,
  onNavigateFolder,
  onExploreInKnowledgeGraph,
  onToast,
}: DigitalTwinViewProps) {
  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(webglSupported ? '3d' : '2d');
  const [quality, setQuality] = useState<QualityMode>(() =>
    webglSupported && detectSoftwareWebGL() ? 'low' : 'balanced',
  );
  const [mode, setMode] = useState<TwinMode>('galaxy');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [folderDrillId, setFolderDrillId] = useState<string>('root');

  // Floating popovers matching top-left pill bar
  const [activePopover, setActivePopover] = useState<'filters' | 'path' | 'watchlist' | null>(null);
  const [pathStartId, setPathStartId] = useState('');
  const [pathEndId, setPathEndId] = useState('');
  const [highlightedPath, setHighlightedPath] = useState<string[]>([]);

  // Bottom-left detail card & bottom-right Vault AI card
  const [selection, setSelection] = useState<TwinSelection | null>(null);
  const [detailOpen, setDetailOpen] = useState(true);
  const [detailCollapsed, setDetailCollapsed] = useState(false);
  const [aiOpen, setAiOpen] = useState(true);
  const [aiCollapsed, setAiCollapsed] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiSending, setAiSending] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiChatItem[]>([
    {
      role: 'assistant',
      content:
        'Hello! I can analyze your vault topology, file relationships, encryption coverage, and storage health. Ask anything about your real files!',
    },
  ]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveSynced, setLiveSynced] = useState(false);
  const [liveFiles, setLiveFiles] = useState<VaultFileRecord[] | null>(null);
  const [liveFolders, setLiveFolders] = useState<FolderRecord[] | null>(null);
  const [liveActivities, setLiveActivities] = useState<ActivityRecord[] | null>(null);

  const [hoveredMeta, setHoveredMeta] = useState<{
    title: string;
    subtitle: string;
    color: string;
    x: number;
    y: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneGroupRef = useRef<THREE.Group | null>(null);
  const pickablesRef = useRef<THREE.Object3D[]>([]);
  const posMapRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const targetGoalRef = useRef<THREE.Vector3 | null>(null);
  const camGoalRef = useRef<THREE.Vector3 | null>(null);
  const texCacheRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const qualityRef = useRef<QualityMode>(quality);
  const onPickRef = useRef<(sel: TwinSelection | null) => void>(() => {});
  const onHoverRef = useRef<typeof setHoveredMeta>(() => {});
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Bounded real-time Firestore listeners (zero mock polling/events)
  useEffect(() => {
    if (!userId) return;
    const unsubFiles = onSnapshot(
      query(collection(db, 'users', userId, 'files'), where('ownerId', '==', userId), limit(120)),
      (snap) => {
        setLiveFiles(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VaultFileRecord, 'id'>) })),
        );
        setLiveSynced(true);
      },
      () => setLiveFiles(null),
    );
    const unsubFolders = onSnapshot(
      query(collection(db, 'users', userId, 'folders'), where('ownerId', '==', userId), limit(60)),
      (snap) => {
        setLiveFolders(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FolderRecord, 'id'>) })),
        );
      },
      () => setLiveFolders(null),
    );
    const unsubActivity = onSnapshot(
      query(collection(db, 'users', userId, 'activity'), where('ownerId', '==', userId), limit(60)),
      (snap) => {
        setLiveActivities(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityRecord, 'id'>) }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
        );
      },
      () => setLiveActivities(null),
    );
    return () => {
      unsubFiles();
      unsubFolders();
      unsubActivity();
    };
  }, [userId]);

  const files = useMemo(
    () => (liveFiles ?? propFiles).filter((f) => !f.isTrashed),
    [liveFiles, propFiles],
  );
  const folders = useMemo(
    () => (liveFolders ?? propFolders).filter((d) => !d.isTrashed),
    [liveFolders, propFolders],
  );
  const activities = useMemo(() => {
    const src = liveActivities ?? propActivities;
    return [...src].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)).slice(0, 48);
  }, [liveActivities, propActivities]);

  const scanMap = useMemo(() => new Map(securityScans.map((s) => [s.fileId, s])), [securityScans]);
  const backupSet = useMemo(
    () => new Set(backups.filter((b) => b.status === 'verified').map((b) => b.sourceFileId)),
    [backups],
  );
  const intelMap = useMemo(
    () => new Map(intelligenceRecords.map((r) => [r.fileId, r])),
    [intelligenceRecords],
  );
  const folderMap = useMemo(() => new Map(folders.map((d) => [d.id, d])), [folders]);
  const fileMap = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (intelMap.get(f.id)?.topics || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [files, categoryFilter, searchQuery, intelMap]);

  // Build luminous constellation graph from real files, folders, and shared AI topics
  const constellation = useMemo(() => {
    const nodes: ConstellationNode[] = [];
    const edges: ConstellationEdge[] = [];
    const nodeMap = new Map<string, ConstellationNode>();
    const edgeKeys = new Set<string>();

    const addEdge = (source: string, target: string, color: string, kind: ConstellationEdge['kind']) => {
      if (source === target || !nodeMap.has(source) || !nodeMap.has(target)) return;
      const key = source < target ? `${source}|${target}` : `${target}|${source}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push({ source, target, color, kind });
    };

    const topicGroups = new Map<string, string[]>();
    const maxSize = Math.max(1024, ...filteredFiles.map((f) => f.sizeBytes || 0));

    // Place folders as anchor hub stars
    folders.forEach((fld, i) => {
      const h = deterministicHash(fld.id);
      const a = (i / Math.max(1, folders.length)) * Math.PI * 2 + 0.4;
      const r = 13 + (h % 9);
      const y = ((h % 14) - 7) * 0.9;
      const node: ConstellationNode = {
        id: `folder:${fld.id}`,
        label: fld.name,
        sublabel: 'Folder hub',
        kind: 'folder',
        color: fld.color || '#38bdf8',
        pos: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r * 0.72),
        size: 1.0,
        degree: 0,
        folder: fld,
      };
      nodes.push(node);
      nodeMap.set(node.id, node);
    });

    // Place files across a spacious constellation field (center hero file = largest/most connected)
    const orderedFiles = [...filteredFiles].sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
    orderedFiles.forEach((f, idx) => {
      const h = deterministicHash(f.id);
      const scan = scanMap.get(f.id);
      const isWarn =
        scan && (scan.status === 'high_risk' || scan.status === 'quarantined' || scan.status === 'suspicious');
      const color =
        idx === 0
          ? '#f59e0b'
          : isWarn
            ? '#fb7185'
            : CATEGORY_COLORS[f.category] || '#38bdf8';

      let pos: THREE.Vector3;
      if (idx === 0) {
        pos = new THREE.Vector3(0, 0, 0);
      } else {
        const phi = Math.acos(1 - (2 * (idx + 0.5)) / Math.max(1, orderedFiles.length));
        const theta = Math.PI * (1 + Math.sqrt(5)) * idx + ((h % 100) / 100) * 0.5;
        const r = 9.5 + (idx % 5) * 4.2 + (h % 5);
        pos = new THREE.Vector3(
          r * Math.sin(phi) * Math.cos(theta) * 1.15,
          r * Math.cos(phi) * 0.75,
          r * Math.sin(phi) * Math.sin(theta) * 0.85,
        );
      }

      const size = idx === 0 ? 1.05 : 0.42 + Math.sqrt((f.sizeBytes || 1024) / maxSize) * 0.52;
      const node: ConstellationNode = {
        id: `file:${f.id}`,
        label: f.name,
        sublabel: `${formatBytes(f.sizeBytes)} · ${f.category}`,
        kind: 'file',
        color,
        pos,
        size,
        degree: 0,
        file: f,
      };
      nodes.push(node);
      nodeMap.set(node.id, node);

      if (f.folderId && nodeMap.has(`folder:${f.folderId}`)) {
        addEdge(`folder:${f.folderId}`, node.id, color, 'folder');
      }

      const topics = intelMap.get(f.id)?.topics || f.aiKeywords || [];
      topics.slice(0, 3).forEach((t) => {
        const key = t.trim().toLowerCase();
        if (!key) return;
        const list = topicGroups.get(key) || [];
        list.push(node.id);
        topicGroups.set(key, list);
      });
    });

    // Cross-file topic/keyword beams (orange/cyan/emerald/silver)
    for (const ids of topicGroups.values()) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < Math.min(ids.length, i + 4); j++) {
          const a = nodeMap.get(ids[i]);
          addEdge(ids[i], ids[j], a?.color || '#7dd3fc', 'topic');
        }
      }
    }

    // Ensure largest center file radiates gracefully to top peers in same vault
    if (orderedFiles.length > 1) {
      const heroId = `file:${orderedFiles[0].id}`;
      orderedFiles.slice(1, Math.min(9, orderedFiles.length)).forEach((peer, i) => {
        addEdge(heroId, `file:${peer.id}`, i % 2 === 0 ? '#f59e0b' : '#94a3b8', 'security');
      });
    }

    // Compute real degrees
    for (const e of edges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (a) a.degree++;
      if (b) b.degree++;
    }

    return { nodes, edges, nodeMap };
  }, [filteredFiles, folders, intelMap, scanMap]);

  // Select the top/center node by default so the signature bottom-left inspector shines right away
  useEffect(() => {
    if (!selection && constellation.nodes.length > 0) {
      const firstFile = constellation.nodes.find((n) => n.kind === 'file');
      if (firstFile?.file) setSelection({ kind: 'file', file: firstFile.file });
    }
  }, [constellation.nodes, selection]);

  // Real-data vault summary insights
  const vaultStats = useMemo(() => {
    const totalUsed = files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
    const quota = profile?.storageQuotaBytes || 5 * 1024 * 1024 * 1024;
    const quotaPct = Math.min(100, Number(((totalUsed / Math.max(1, quota)) * 100).toFixed(2)));
    const encryptedCount = files.filter((f) => f.isEncrypted).length;
    const backedCount = files.filter((f) => backupSet.has(f.id)).length;
    const highRiskCount = files.filter((f) => {
      const sc = scanMap.get(f.id);
      return sc && (sc.status === 'high_risk' || sc.status === 'quarantined');
    }).length;
    return { totalUsed, quota, quotaPct, encryptedCount, backedCount, highRiskCount };
  }, [files, profile, backupSet, scanMap]);

  const activeFilterCount =
    (categoryFilter !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (mode !== 'galaxy' ? 1 : 0) +
    (highlightedPath.length > 0 ? 1 : 0);

  const selectedNodeKey = selection
    ? selection.kind === 'file'
      ? `file:${selection.file.id}`
      : selection.kind === 'folder'
        ? `folder:${selection.folder.id}`
        : ''
    : '';

  const selectedNodeDegree = useMemo(() => {
    if (!selectedNodeKey) return 0;
    return constellation.edges.filter(
      (e) => e.source === selectedNodeKey || e.target === selectedNodeKey,
    ).length;
  }, [constellation.edges, selectedNodeKey]);

  const focusCameraAt = useCallback((pos: THREE.Vector3, distance = 18) => {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return;
    targetGoalRef.current = pos.clone();
    const dir = cam.position.clone().sub(controls.target).normalize();
    if (dir.lengthSq() < 0.001) dir.set(0.25, 0.25, 1).normalize();
    camGoalRef.current = pos.clone().addScaledVector(dir, distance);
  }, []);

  const resetCamera = useCallback(() => {
    targetGoalRef.current = new THREE.Vector3(0, 0, 0);
    if (mode === 'blocks') camGoalRef.current = new THREE.Vector3(24, 24, 34);
    else if (mode === 'folders') camGoalRef.current = new THREE.Vector3(0, 22, 38);
    else if (mode === 'activity') camGoalRef.current = new THREE.Vector3(0, 26, 36);
    else camGoalRef.current = new THREE.Vector3(0, 8, 46);
  }, [mode]);

  useEffect(() => {
    qualityRef.current = quality;
  }, [quality]);

  useEffect(() => {
    onPickRef.current = (sel) => {
      if (!sel) return;
      if (sel.kind === 'folder' && mode === 'folders') setFolderDrillId(sel.folder.id);
      setSelection(sel);
      setDetailOpen(true);
      setDetailCollapsed(false);
    };
    onHoverRef.current = setHoveredMeta;
  }, [mode]);

  useEffect(() => {
    if (!focusFileId) return;
    const found = fileMap.get(focusFileId);
    if (found) {
      setSelection({ kind: 'file', file: found });
      setDetailOpen(true);
      setDetailCollapsed(false);
      setTimeout(() => {
        const p = posMapRef.current.get(`file:${found.id}`);
        if (p) focusCameraAt(p, 16);
      }, 150);
    }
  }, [focusFileId, fileMap, focusCameraAt]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages, aiSending]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await containerRef.current.requestFullscreen();
    } catch {
      onToast?.('Fullscreen is blocked by this browser window.', 'info');
    }
  };

  // One-time Three.js scene initialization (deep-space obsidian-violet void)
  useEffect(() => {
    if (viewMode !== '3d' || !mountRef.current || !webglSupported) return;
    const mountEl = mountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = mountEl.clientWidth || 900;
    const height = mountEl.clientHeight || 620;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && qualityRef.current === 'balanced',
      powerPreference: 'default',
    });
    renderer.setPixelRatio(
      isSoftwareGl || qualityRef.current === 'low' ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setClearColor(0x03030a, 1);
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x03030a);
    scene.fog = new THREE.FogExp2(0x03030a, 0.0055);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 340);
    camera.position.set(0, 8, 46);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxDistance = 120;
    controls.minDistance = 8;
    controlsRef.current = controls;
    controls.addEventListener('start', () => {
      targetGoalRef.current = null;
      camGoalRef.current = null;
    });

    scene.add(new THREE.HemisphereLight('#c4b5fd', '#0f172a', 0.8));
    const keyLight = new THREE.DirectionalLight('#fff4e6', 1.7);
    keyLight.position.set(24, 32, 22);
    scene.add(keyLight);

    const stars = createStarfield(isSoftwareGl ? 140 : 320, 140);
    scene.add(stars);

    const sceneGroup = new THREE.Group();
    scene.add(sceneGroup);
    sceneGroupRef.current = sceneGroup;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown = { x: 0, y: 0 };
    let lastRaycast = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDown = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - pointerDown.x, ev.clientY - pointerDown.y) > 5) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickablesRef.current, false);
      if (hits.length > 0) {
        const sel = hits[0].object.userData.twinSelection as TwinSelection | undefined;
        if (sel) onPickRef.current(sel);
      }
    };
    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycast < 50) return;
      lastRaycast = now;
      const rect = updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickablesRef.current, false);
      if (hits.length > 0) {
        const meta = hits[0].object.userData.hoverMeta as
          | { title: string; subtitle: string; color: string }
          | undefined;
        if (meta) {
          renderer.domElement.style.cursor = 'pointer';
          onHoverRef.current({ ...meta, x: ev.clientX - rect.left, y: ev.clientY - rect.top });
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        onHoverRef.current(null);
      }
    };
    const onPointerLeave = () => onHoverRef.current(null);

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const resizeObs = new ResizeObserver(() => {
      const w = mountEl.clientWidth || 900;
      const h = mountEl.clientHeight || 620;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(mountEl);

    let disposed = false;
    let rafId = 0;
    const timers: number[] = [];
    const clock = new THREE.Clock();

    const animate = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;

      if (targetGoalRef.current && camGoalRef.current) {
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetGoalRef.current.x, 5.2, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetGoalRef.current.y, 5.2, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetGoalRef.current.z, 5.2, dt);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, camGoalRef.current.x, 4.6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoalRef.current.y, 4.6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoalRef.current.z, 4.6, dt);
        if (
          controls.target.distanceTo(targetGoalRef.current) < 0.08 &&
          camera.position.distanceTo(camGoalRef.current) < 0.12
        ) {
          targetGoalRef.current = null;
          camGoalRef.current = null;
        }
      }

      controls.update();
      stars.rotation.y = elapsed * 0.004;
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        scheduleAfterDraw(
          renderer,
          () => {
            rafId = requestAnimationFrame(animate);
          },
          (id) => timers.push(id),
        );
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      timers.forEach((t) => window.clearTimeout(t));
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      texCacheRef.current.forEach((t) => t.dispose());
      texCacheRef.current.clear();
      disposeSceneTree(scene);
      renderer.dispose();
      sceneGroupRef.current = null;
      pickablesRef.current = [];
    };
  }, [viewMode, webglSupported]);

  // Rebuild active 3D mode geometry
  useEffect(() => {
    const group = sceneGroupRef.current;
    if (!group || viewMode !== '3d') return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeSceneTree(child);
    }
    pickablesRef.current = [];
    posMapRef.current.clear();

    const getFlareTex = (hex: string, isHub: boolean) => {
      const key = `${hex}:${isHub ? 'h' : 's'}`;
      let tex = texCacheRef.current.get(key);
      if (!tex) {
        tex = createStarburstFlareTexture(hex, isHub);
        texCacheRef.current.set(key, tex);
      }
      return tex;
    };

    const pathEdgeSet = new Set<string>();
    for (let i = 0; i < highlightedPath.length - 1; i++) {
      const a = highlightedPath[i];
      const b = highlightedPath[i + 1];
      pathEdgeSet.add(a < b ? `${a}|${b}` : `${b}|${a}`);
    }

    // ------------------------------------------------------------
    // MODE 1: CONSTELLATION (Default — exact reference aesthetic!)
    // ------------------------------------------------------------
    if (mode === 'galaxy') {
      const { nodes, edges, nodeMap } = constellation;

      // Ambient thin background constellation filaments
      if (edges.length > 0) {
        const bgPos: number[] = [];
        const bgCol: number[] = [];
        const cTmp = new THREE.Color();

        for (const e of edges) {
          const a = nodeMap.get(e.source);
          const b = nodeMap.get(e.target);
          if (!a || !b) continue;
          const isSelectedBeam =
            selectedNodeKey && (e.source === selectedNodeKey || e.target === selectedNodeKey);
          const key = e.source < e.target ? `${e.source}|${e.target}` : `${e.target}|${e.source}`;
          const isPathBeam = pathEdgeSet.has(key);

          if (isSelectedBeam || isPathBeam) {
            // Bold luminous orange/silver/cyan beam cylinder
            const beamColor = isPathBeam
              ? '#fbbf24'
              : e.kind === 'folder'
                ? '#f59e0b'
                : '#94a3b8';
            group.add(createBeamCylinder(a.pos, b.pos, isPathBeam ? 0.14 : 0.1, beamColor, 0.85));
          } else {
            cTmp.set(e.color).multiplyScalar(0.45);
            bgPos.push(a.pos.x, a.pos.y, a.pos.z, b.pos.x, b.pos.y, b.pos.z);
            bgCol.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r * 0.65, cTmp.g * 0.65, cTmp.b * 0.65);
          }
        }

        if (bgPos.length > 0) {
          const lGeo = new THREE.BufferGeometry();
          lGeo.setAttribute('position', new THREE.Float32BufferAttribute(bgPos, 3));
          lGeo.setAttribute('color', new THREE.Float32BufferAttribute(bgCol, 3));
          group.add(
            new THREE.LineSegments(
              lGeo,
              new THREE.LineBasicMaterial({
                vertexColors: true,
                transparent: true,
                opacity: 0.55,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
              }),
            ),
          );
        }
      }

      // Starburst diffraction-flare nodes + crisp floating white labels
      const coreGeo = new THREE.SphereGeometry(1, 14, 12);
      const topHubIds = new Set(
        [...nodes].sort((a, b) => b.degree - a.degree).slice(0, 7).map((n) => n.id),
      );

      nodes.forEach((n) => {
        const isSel = n.id === selectedNodeKey;
        const isInPath = highlightedPath.includes(n.id);
        const isHub = isSel || isInPath || topHubIds.has(n.id) || n.kind === 'folder';
        const col = isSel ? '#fbbf24' : n.color;

        const mesh = new THREE.Mesh(
          coreGeo,
          new THREE.MeshBasicMaterial({ color: isHub ? '#fffdf5' : col }),
        );
        mesh.position.copy(n.pos);
        mesh.scale.setScalar(n.size * (isSel ? 0.56 : 0.38));
        mesh.userData = {
          twinSelection:
            n.kind === 'file' && n.file
              ? ({ kind: 'file', file: n.file } satisfies TwinSelection)
              : n.folder
                ? ({ kind: 'folder', folder: n.folder } satisfies TwinSelection)
                : undefined,
          hoverMeta: { title: n.label, subtitle: n.sublabel, color: col },
        };
        group.add(mesh);
        pickablesRef.current.push(mesh);
        posMapRef.current.set(n.id, n.pos.clone());

        // Starburst diffraction sprite flare
        const flare = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getFlareTex(col, isHub && quality === 'balanced'),
            transparent: true,
            opacity: isSel ? 1 : isHub ? 0.9 : 0.65,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        flare.position.copy(n.pos);
        const flareScale = n.size * (isSel ? 9.5 : isHub ? 7.2 : 3.4);
        flare.scale.set(flareScale, flareScale, 1);
        group.add(flare);

        // Crisp floating white label for hub/selected nodes
        if (isHub) {
          const lbl = createConstellationLabel(n.label, isSel);
          lbl.position.set(n.pos.x, n.pos.y + n.size * 1.45 + 1.15, n.pos.z);
          group.add(lbl);
        }
      });
      return;
    }

    // ------------------------------------------------------------
    // MODE 2: STORAGE BLOCKS (3D capacity towers sized by real bytes)
    // ------------------------------------------------------------
    if (mode === 'blocks') {
      const sorted = [...filteredFiles].sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0)).slice(0, 64);
      const cols = Math.max(1, Math.ceil(Math.sqrt(sorted.length)));
      const rows = Math.ceil(sorted.length / cols);
      const maxSize = Math.max(1024, ...sorted.map((f) => f.sizeBytes || 0));

      sorted.forEach((f, idx) => {
        const x = ((idx % cols) - (cols - 1) / 2) * 4.1;
        const z = (Math.floor(idx / cols) - (rows - 1) / 2) * 4.1;
        const h = Math.max(0.8, Math.sqrt((f.sizeBytes || 0) / maxSize) * 14);
        const col = CATEGORY_COLORS[f.category] || '#38bdf8';
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.5, h, 2.5),
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.35,
            metalness: 0.45,
            roughness: 0.25,
          }),
        );
        mesh.position.set(x, h / 2 - 2.5, z);
        mesh.userData = {
          twinSelection: { kind: 'file', file: f } satisfies TwinSelection,
          hoverMeta: { title: f.name, subtitle: formatBytes(f.sizeBytes), color: col },
        };
        group.add(mesh);
        pickablesRef.current.push(mesh);
        posMapRef.current.set(`file:${f.id}`, mesh.position.clone());
      });
      return;
    }

    // ------------------------------------------------------------
    // MODE 3: NESTED FOLDERS
    // ------------------------------------------------------------
    if (mode === 'folders') {
      const childFolders = folders.filter((d) => (d.parentId || 'root') === folderDrillId);
      const localFiles = filteredFiles.filter((f) => (f.folderId || 'root') === folderDrillId);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(7, 7.6, 0.8, 8),
        new THREE.MeshStandardMaterial({ color: '#14122b', metalness: 0.72, roughness: 0.3 }),
      );
      base.position.y = -2;
      group.add(base);

      childFolders.forEach((fld, i) => {
        const a = (i / Math.max(1, childFolders.length)) * Math.PI * 2;
        const x = Math.cos(a) * 15.5;
        const z = Math.sin(a) * 15.5;
        const col = fld.color || '#8b5cf6';
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(3.2, 3.6, 1.3, 6),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.32 }),
        );
        mesh.position.set(x, -1.6, z);
        mesh.userData = {
          twinSelection: { kind: 'folder', folder: fld } satisfies TwinSelection,
          hoverMeta: { title: fld.name, subtitle: 'Click to open folder', color: col },
        };
        group.add(mesh);
        pickablesRef.current.push(mesh);
        const lbl = createConstellationLabel(fld.name);
        lbl.position.set(x, 1.1, z);
        group.add(lbl);
      });

      localFiles.slice(0, 32).forEach((f, i) => {
        const cols = Math.max(1, Math.ceil(Math.sqrt(Math.min(32, localFiles.length))));
        const x = ((i % cols) - (cols - 1) / 2) * 2.2;
        const z = (Math.floor(i / cols) - (Math.ceil(Math.min(32, localFiles.length) / cols) - 1) / 2) * 2.2;
        const col = CATEGORY_COLORS[f.category] || '#38bdf8';
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.8, 0.5),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4 }),
        );
        slab.position.set(x, -0.6, z);
        slab.userData = {
          twinSelection: { kind: 'file', file: f } satisfies TwinSelection,
          hoverMeta: { title: f.name, subtitle: formatBytes(f.sizeBytes), color: col },
        };
        group.add(slab);
        pickablesRef.current.push(slab);
      });
      return;
    }

    // ------------------------------------------------------------
    // MODE 4: ACTIVITY TIMELINE RINGS
    // ------------------------------------------------------------
    [8, 15, 22, 29].forEach((r) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.06, 8, 64),
        new THREE.MeshBasicMaterial({ color: '#3b2d7a', transparent: true, opacity: 0.55 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -2.4;
      group.add(ring);
    });

    activities.forEach((act, idx) => {
      const rIdx = Math.min(3, Math.floor(idx / 12));
      const radius = [8, 15, 22, 29][rIdx];
      const angle = ((idx % 12) / 12) * Math.PI * 2 + rIdx * 0.3;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const h = 1.6 + Math.max(0, 4 - rIdx) * 0.85;
      const col = ACTION_COLORS[act.action] || '#8b5cf6';
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.52, h, 8),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.72 }),
      );
      beacon.position.set(x, h / 2 - 2.4, z);
      beacon.userData = {
        twinSelection: { kind: 'activity', activity: act } satisfies TwinSelection,
        hoverMeta: {
          title: act.targetName || act.action,
          subtitle: `${act.action.replace('_', ' ')} · ${formatDateShort(act.createdAt)}`,
          color: col,
        },
      };
      group.add(beacon);
      pickablesRef.current.push(beacon);
    });
  }, [
    mode,
    constellation,
    filteredFiles,
    folders,
    activities,
    folderDrillId,
    selectedNodeKey,
    highlightedPath,
    quality,
    viewMode,
  ]);

  const handleRunPathFinder = () => {
    if (!pathStartId || !pathEndId) return;
    const found = findShortestPath(pathStartId, pathEndId, constellation.edges);
    if (found.length === 0) {
      setHighlightedPath([]);
      onToast?.('No direct or indirect link connects those two items.', 'info');
    } else {
      setHighlightedPath(found);
      onToast?.(`Path found (${found.length - 1} hop${found.length > 2 ? 's' : ''})!`, 'success');
    }
  };

  const handleSendAi = async (promptOverride?: string) => {
    const text = (promptOverride ?? aiInput).trim();
    if (!text || aiSending) return;
    if (!profile?.aiConsent) {
      setAiMessages((prev) => [
        ...prev,
        { role: 'user', content: text },
        {
          role: 'assistant',
          content: 'Enable AI processing in Settings to ask live questions about your vault files.',
        },
      ]);
      setAiInput('');
      return;
    }
    setAiInput('');
    setAiMessages((prev) => [...prev, { role: 'user', content: text }]);
    setAiSending(true);
    try {
      const res = await authedFetch('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          files: files.slice(0, 40).map((f) => ({
            id: f.id,
            name: f.name,
            category: f.category,
            sizeBytes: f.sizeBytes,
            isEncrypted: f.isEncrypted,
            summary: (intelMap.get(f.id)?.summary || f.aiSummary || '').slice(0, 180),
          })),
          storage: {
            usedBytes: vaultStats.totalUsed,
            quotaBytes: vaultStats.quota,
            fileCount: files.length,
            folderCount: folders.length,
            encryptedCount: vaultStats.encryptedCount,
          },
          securitySummary: securityScans.slice(0, 20).map((s) => ({
            fileId: s.fileId,
            filename: s.filename,
            status: s.status,
            riskScore: s.riskScore,
          })),
          history: aiMessages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI request failed.');
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply || 'Analysis complete.',
          matchedFileIds: Array.isArray(data.matchedFileIds) ? data.matchedFileIds : [],
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to reach AI assistant.',
        },
      ]);
    } finally {
      setAiSending(false);
    }
  };

  const selectedFile = selection?.kind === 'file' ? selection.file : null;
  const selectedFileScan = selectedFile ? scanMap.get(selectedFile.id) : undefined;
  const selectedFileIntel = selectedFile ? intelMap.get(selectedFile.id) : undefined;
  const selectedFileBacked = selectedFile ? backupSet.has(selectedFile.id) : false;
  const starredFiles = useMemo(() => files.filter((f) => f.isStarred).slice(0, 10), [files]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-[calc(100vh-122px)] min-h-[640px] rounded-2xl overflow-hidden border border-[#232140] bg-[#03030a] text-slate-100 select-none"
    >
      {/* FULL-BLEED 3D CONSTELLATION OR 2D FALLBACK */}
      {viewMode === '3d' ? (
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      ) : (
        <div className="w-full h-full bg-[#03030a] flex items-center justify-center">
          <svg viewBox="-40 -28 80 56" className="w-full h-full">
            {constellation.edges.map((e, i) => {
              const a = constellation.nodeMap.get(e.source);
              const b = constellation.nodeMap.get(e.target);
              if (!a || !b) return null;
              const isSel =
                selectedNodeKey && (e.source === selectedNodeKey || e.target === selectedNodeKey);
              return (
                <line
                  key={i}
                  x1={a.pos.x}
                  y1={-a.pos.y * 0.8}
                  x2={b.pos.x}
                  y2={-b.pos.y * 0.8}
                  stroke={isSel ? '#f59e0b' : e.color}
                  strokeWidth={isSel ? 0.35 : 0.12}
                  strokeOpacity={isSel ? 0.85 : 0.32}
                />
              );
            })}
            {constellation.nodes.map((n) => (
              <g
                key={n.id}
                className="cursor-pointer"
                onClick={() => {
                  if (n.kind === 'file' && n.file) setSelection({ kind: 'file', file: n.file });
                  else if (n.folder) setSelection({ kind: 'folder', folder: n.folder });
                  setDetailOpen(true);
                  setDetailCollapsed(false);
                }}
              >
                <circle
                  cx={n.pos.x}
                  cy={-n.pos.y * 0.8}
                  r={n.id === selectedNodeKey ? 1.5 : 0.75}
                  fill={n.id === selectedNodeKey ? '#fbbf24' : n.color}
                />
                {(n.degree >= 2 || n.id === selectedNodeKey) && (
                  <text
                    x={n.pos.x}
                    y={-n.pos.y * 0.8 - 1.5}
                    fill="#f8fafc"
                    fontSize="1.5"
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {n.label.slice(0, 16)}
                  </text>
                )}
              </g>
            ))}
          </svg>
        </div>
      )}

      {/* 1. TOP-LEFT FLOATING ACTION PILL DOCK (Filters · Path Finder · Watchlist) */}
      <div className="absolute top-4 left-4 z-20 flex flex-col gap-2">
        <div className="flex items-center gap-1 rounded-2xl bg-[#0e0d1d]/95 border border-[#2a2748] p-1.5 shadow-2xl">
          <button
            type="button"
            onClick={() => setActivePopover((p) => (p === 'filters' ? null : 'filters'))}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl cursor-pointer transition text-left ${
              activePopover === 'filters'
                ? 'bg-violet-600/25 border border-violet-500/50 text-white'
                : 'border border-transparent hover:bg-[#191731] text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-slate-300 shrink-0" />
            <div>
              <p className="text-xs font-semibold leading-none">Filters</p>
              <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                {activeFilterCount > 0 ? `${activeFilterCount} active` : `${files.length} files`}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActivePopover((p) => (p === 'path' ? null : 'path'))}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl cursor-pointer transition text-left ${
              activePopover === 'path'
                ? 'bg-violet-600/25 border border-violet-500/50 text-white'
                : 'border border-transparent hover:bg-[#191731] text-slate-200'
            }`}
          >
            <GitBranch className="w-4 h-4 text-slate-300 shrink-0" />
            <div>
              <p className="text-xs font-semibold leading-none">Path Finder</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Find connections</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActivePopover((p) => (p === 'watchlist' ? null : 'watchlist'))}
            className={`hidden sm:flex items-center gap-2.5 px-3 py-1.5 rounded-xl cursor-pointer transition text-left ${
              activePopover === 'watchlist'
                ? 'bg-violet-600/25 border border-violet-500/50 text-white'
                : 'border border-transparent hover:bg-[#191731] text-slate-200'
            }`}
          >
            <Star className="w-4 h-4 text-slate-300 shrink-0" />
            <div>
              <p className="text-xs font-semibold leading-none">Watchlist</p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {starredFiles.length} pinned
              </p>
            </div>
          </button>
        </div>

        {/* Dropdown Popovers */}
        {activePopover === 'filters' && (
          <div className="w-[310px] rounded-2xl bg-[#0e0d1d]/96 border border-[#2f2c52] p-3.5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">Twin View & Filters</span>
              {liveSynced && (
                <span className="text-[10px] text-emerald-400 font-medium">Live Sync</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setMode(opt.id);
                      setTimeout(() => resetCamera(), 40);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer ${
                      mode === opt.id
                        ? 'bg-violet-600/25 border-violet-500/60 text-white'
                        : 'bg-[#16152b] border-[#292646] text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Category</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg bg-[#16152b] border border-[#2e2b4d] px-2 py-1 text-[11px] text-white"
              >
                {FILE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c === 'all' ? 'All types' : c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[#232140]">
              <div className="flex items-center gap-1">
                {webglSupported && (
                  <button
                    type="button"
                    onClick={() => setViewMode((v) => (v === '3d' ? '2d' : '3d'))}
                    className="px-2 py-1 rounded-lg bg-[#16152b] border border-[#2e2b4d] text-[10px] text-slate-200 cursor-pointer"
                  >
                    {viewMode === '3d' ? '3D WebGL' : '2D SVG'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQuality((q) => (q === 'balanced' ? 'low' : 'balanced'))}
                  className="px-2 py-1 rounded-lg bg-[#16152b] border border-[#2e2b4d] text-[10px] text-slate-200 cursor-pointer"
                >
                  {quality === 'balanced' ? 'Balanced' : 'Low GFX'}
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={resetCamera}
                  className="p-1.5 rounded-lg bg-[#16152b] border border-[#2e2b4d] text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Reset camera"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="p-1.5 rounded-lg bg-[#16152b] border border-[#2e2b4d] text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Fullscreen"
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}

        {activePopover === 'path' && (
          <div className="w-[310px] rounded-2xl bg-[#0e0d1d]/96 border border-[#2f2c52] p-3.5 shadow-2xl space-y-2.5 text-xs">
            <p className="font-semibold text-white">Find Relationship Path</p>
            <select
              value={pathStartId}
              onChange={(e) => setPathStartId(e.target.value)}
              className="w-full rounded-lg bg-[#16152b] border border-[#2e2b4d] px-2.5 py-1.5 text-[11px] text-white"
            >
              <option value="">Select starting file / folder…</option>
              {constellation.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
            <select
              value={pathEndId}
              onChange={(e) => setPathEndId(e.target.value)}
              className="w-full rounded-lg bg-[#16152b] border border-[#2e2b4d] px-2.5 py-1.5 text-[11px] text-white"
            >
              <option value="">Select destination file / folder…</option>
              {constellation.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={handleRunPathFinder}
                className="flex-1 rounded-xl bg-violet-600 hover:bg-violet-500 text-white py-1.5 text-xs font-semibold cursor-pointer"
              >
                Highlight Path
              </button>
              {highlightedPath.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHighlightedPath([])}
                  className="px-3 rounded-xl bg-[#16152b] border border-[#2e2b4d] text-slate-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {activePopover === 'watchlist' && (
          <div className="w-[300px] rounded-2xl bg-[#0e0d1d]/96 border border-[#2f2c52] p-3 shadow-2xl space-y-2 text-xs">
            <p className="font-semibold text-white">Pinned Files</p>
            {starredFiles.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                Star any file in My Files to pin it here for quick constellation focus.
              </p>
            ) : (
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {starredFiles.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelection({ kind: 'file', file: f });
                      setDetailOpen(true);
                      setDetailCollapsed(false);
                      const p = posMapRef.current.get(`file:${f.id}`);
                      if (p) focusCameraAt(p, 16);
                    }}
                    className="w-full flex items-center justify-between rounded-lg bg-[#16152b] hover:bg-[#1f1e3b] px-2.5 py-1.5 text-left cursor-pointer"
                  >
                    <span className="truncate text-[11px] text-white">{f.name}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0 ml-2">
                      {formatBytes(f.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'folders' && folderDrillId !== 'root' && (
          <button
            type="button"
            onClick={() => setFolderDrillId(folderMap.get(folderDrillId)?.parentId || 'root')}
            className="w-fit inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0e0d1d]/95 border border-violet-500/50 text-xs text-violet-200 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to parent folder
          </button>
        )}
      </div>

      {/* 2. TOP-CENTER FLOATING SEARCH PILL */}
      <div className="hidden md:flex absolute top-4 left-1/2 -translate-x-1/2 z-20 w-[min(420px,36vw)] items-center gap-2.5 rounded-2xl bg-[#111022]/95 border border-[#2e2b4d] px-4 py-2.5 shadow-2xl">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filteredFiles[0]) {
              const first = filteredFiles[0];
              setSelection({ kind: 'file', file: first });
              setDetailOpen(true);
              setDetailCollapsed(false);
              const p = posMapRef.current.get(`file:${first.id}`);
              if (p) focusCameraAt(p, 16);
            }
          }}
          placeholder="Search files, folders, topics…"
          className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none min-w-0"
        />
        <span className="px-2.5 py-0.5 rounded-lg bg-violet-600/25 border border-violet-500/40 text-[11px] font-medium text-violet-200 tabular-nums shrink-0">
          {filteredFiles.length} found
        </span>
      </div>

      {/* HOVER TOOLTIP */}
      {hoveredMeta && (
        <div
          style={{
            left: Math.min(hoveredMeta.x + 14, (containerRef.current?.clientWidth || 720) - 220),
            top: Math.max(70, hoveredMeta.y - 12),
          }}
          className="pointer-events-none absolute z-30 w-52 rounded-xl bg-[#0e0d1d]/96 border border-violet-500/40 px-3 py-2 shadow-2xl"
        >
          <p className="text-xs font-semibold text-white truncate">{hoveredMeta.title}</p>
          <p className="text-[11px] mt-0.5 truncate" style={{ color: hoveredMeta.color }}>
            {hoveredMeta.subtitle}
          </p>
        </div>
      )}

      {/* 3. BOTTOM-LEFT FLOATING DETAIL INSPECTOR CARD (Violet Top Accent) */}
      {detailOpen ? (
        <aside className="absolute bottom-0 left-0 sm:left-4 z-20 w-full sm:w-[340px] max-w-full rounded-t-2xl bg-[#0e0d1d]/97 border border-b-0 border-[#2d294d] border-t-2 border-t-violet-500 shadow-2xl overflow-hidden">
          <div className="w-10 h-1 rounded-full bg-slate-600/70 mx-auto mt-2" />

          <div className="flex items-center justify-between px-4 py-3 gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-violet-600/25 border border-violet-500/40 flex items-center justify-center shrink-0">
                {selection?.kind === 'folder' ? (
                  <Folder className="w-4 h-4 text-violet-300" />
                ) : selection?.kind === 'activity' ? (
                  <ActivityIcon className="w-4 h-4 text-violet-300" />
                ) : (
                  <FileText className="w-4 h-4 text-violet-300" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white truncate">
                  {selectedFile
                    ? selectedFile.name
                    : selection?.kind === 'folder'
                      ? selection.folder.name
                      : selection?.kind === 'activity'
                        ? selection.activity.targetName || selection.activity.action
                        : 'Vault Twin'}
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="px-2 py-0.5 rounded-md bg-violet-600/25 border border-violet-500/40 text-[10px] font-semibold uppercase tracking-wide text-violet-200">
                    {selectedFile
                      ? selectedFile.category
                      : selection?.kind === 'folder'
                        ? 'folder'
                        : selection?.kind === 'activity'
                          ? 'event'
                          : 'vault'}
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {selectedNodeDegree} connection{selectedNodeDegree === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDetailCollapsed((v) => !v)}
                className="p-1.5 rounded-lg bg-[#18162e] hover:bg-[#221f3f] text-slate-300 cursor-pointer"
                aria-label="Toggle detail card"
              >
                {detailCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="p-1.5 rounded-lg bg-[#18162e] hover:bg-[#221f3f] text-slate-300 cursor-pointer"
                aria-label="Close detail card"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!detailCollapsed && (
            <div className="px-4 pb-4 space-y-3 max-h-[380px] overflow-y-auto">
              {/* ABOUT Box */}
              <div className="rounded-xl bg-[#151428] border border-[#2a2748] p-3 space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5 font-medium">
                  <Info className="w-3 h-3" /> About
                </p>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {selectedFile
                    ? selectedFileIntel?.summary ||
                      selectedFile.aiSummary ||
                      `${selectedFile.category} file stored in ${folderMap.get(selectedFile.folderId)?.name || 'My Files'}.`
                    : selection?.kind === 'folder'
                      ? `Folder cluster containing ${files.filter((f) => f.folderId === selection.folder.id).length} active file(s).`
                      : selection?.kind === 'activity'
                        ? `Logged ${selection.activity.action.replace('_', ' ')} event at ${formatDateShort(selection.activity.createdAt)}.`
                        : `${files.length} active files using ${formatBytes(vaultStats.totalUsed)} of ${formatBytes(vaultStats.quota)}.`}
                </p>
              </div>

              {/* 3 Stacked Telemetry Cards (Matching Price / Change / Volume layout!) */}
              <div className="space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                  Vault Metrics
                </p>

                <div className="flex items-center justify-between rounded-xl bg-[#151428] border border-[#2a2748] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-[#232145] flex items-center justify-center">
                      <HardDrive className="w-3.5 h-3.5 text-slate-300" />
                    </span>
                    <span className="text-xs text-slate-300">
                      {selectedFile ? 'File Size' : 'Storage Used'}
                    </span>
                  </div>
                  <span className="text-sm font-bold text-white tabular-nums">
                    {selectedFile ? formatBytes(selectedFile.sizeBytes) : `${vaultStats.quotaPct}%`}
                  </span>
                </div>

                {/* Emerald/Rose Tinted Health Card */}
                {(() => {
                  const isRisk =
                    selectedFileScan &&
                    (selectedFileScan.status === 'high_risk' ||
                      selectedFileScan.status === 'quarantined' ||
                      selectedFileScan.status === 'suspicious');
                  return (
                    <div
                      className={`flex items-center justify-between rounded-xl px-3 py-2.5 border ${
                        isRisk
                          ? 'bg-[#26121b] border-[#522031]'
                          : 'bg-[#0f221d] border-[#1f493d]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                            isRisk ? 'bg-rose-500/20' : 'bg-emerald-500/20'
                          }`}
                        >
                          {isRisk ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </span>
                        <span className="text-xs text-slate-200">Security</span>
                      </div>
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          isRisk ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {selectedFile
                          ? selectedFileScan
                            ? selectedFileScan.status === 'safe'
                              ? 'Verified'
                              : selectedFileScan.status.replace('_', ' ')
                            : selectedFile.isEncrypted
                              ? 'AES-256'
                              : 'Unscanned'
                          : `${vaultStats.encryptedCount} Encrypted`}
                      </span>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between rounded-xl bg-[#151428] border border-[#2a2748] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-[#232145] flex items-center justify-center">
                      <DatabaseBackup className="w-3.5 h-3.5 text-violet-300" />
                    </span>
                    <span className="text-xs text-slate-300">Backup</span>
                  </div>
                  <span className="text-sm font-bold text-white tabular-nums">
                    {selectedFile
                      ? selectedFileBacked
                        ? 'Snapshot'
                        : `v${selectedFile.versionNumber}`
                      : `${vaultStats.backedCount} / ${files.length}`}
                  </span>
                </div>
              </div>

              {/* Vibrant Purple Primary Action Button */}
              {selectedFile ? (
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onSelectFileDetail(selectedFile)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-purple-500 hover:from-violet-500 hover:to-purple-400 text-white py-2.5 text-xs font-bold shadow-lg shadow-violet-700/30 cursor-pointer transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open {selectedFile.name.slice(0, 18)}
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    {onExploreInKnowledgeGraph && (
                      <button
                        type="button"
                        onClick={() => onExploreInKnowledgeGraph(selectedFile.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#16152b] hover:bg-[#211f3f] border border-[#2e2b4d] py-1.5 text-[11px] text-sky-200 cursor-pointer"
                      >
                        <Network className="w-3 h-3" /> Graph View
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigateFolder(selectedFile.folderId || 'root')}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#16152b] hover:bg-[#211f3f] border border-[#2e2b4d] py-1.5 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <Folder className="w-3 h-3" /> Open Folder
                    </button>
                  </div>
                </div>
              ) : selection?.kind === 'folder' ? (
                <button
                  type="button"
                  onClick={() => onNavigateFolder(selection.folder.id)}
                  className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-purple-500 hover:from-violet-500 hover:to-purple-400 text-white py-2.5 text-xs font-bold cursor-pointer"
                >
                  Open Folder in My Files
                </button>
              ) : null}
            </div>
          )}
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setDetailOpen(true)}
          className="absolute bottom-4 left-4 z-20 inline-flex items-center gap-2 rounded-xl bg-[#0e0d1d]/95 border border-violet-500/40 px-3.5 py-2 text-xs font-medium text-white shadow-xl cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5 text-violet-400" /> Inspector
        </button>
      )}

      {/* 4. BOTTOM-RIGHT FLOATING AI CARD ("Vault AI" matching Orbit AI) */}
      {aiOpen ? (
        <aside className="hidden sm:flex flex-col absolute bottom-0 right-4 z-20 w-[330px] max-w-[calc(100%-32px)] rounded-t-2xl bg-[#0e0d1d]/97 border border-b-0 border-[#2d294d] border-t-2 border-t-violet-500 shadow-2xl overflow-hidden">
          <div className="w-10 h-1 rounded-full bg-slate-600/70 mx-auto mt-2" />

          <div className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-lg shadow-violet-600/30">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div>
                <p className="text-sm font-bold text-white leading-none">Vault AI</p>
                <p className="text-[10px] text-emerald-400 mt-0.5">Ready to analyze</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAiCollapsed((v) => !v)}
              className="p-1.5 rounded-lg bg-[#18162e] hover:bg-[#221f3f] text-slate-300 cursor-pointer"
              aria-label="Toggle Vault AI"
            >
              {aiCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {!aiCollapsed && (
            <>
              <div className="px-4 pb-3 space-y-2.5 max-h-[250px] overflow-y-auto text-xs">
                {aiMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={`rounded-xl px-3 py-2 leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-violet-600/30 border border-violet-500/40 text-white ml-6'
                        : 'bg-[#151428] border border-[#2a2748] text-slate-200'
                    }`}
                  >
                    <p>{msg.content}</p>
                    {msg.matchedFileIds && msg.matchedFileIds.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {msg.matchedFileIds.slice(0, 3).map((fid) => {
                          const f = fileMap.get(fid);
                          if (!f) return null;
                          return (
                            <button
                              key={fid}
                              type="button"
                              onClick={() => {
                                setSelection({ kind: 'file', file: f });
                                setDetailOpen(true);
                                setDetailCollapsed(false);
                                const p = posMapRef.current.get(`file:${f.id}`);
                                if (p) focusCameraAt(p, 16);
                              }}
                              className="px-2 py-0.5 rounded-md bg-violet-500/20 border border-violet-400/40 text-[10px] text-violet-200 hover:bg-violet-500/30 cursor-pointer truncate max-w-[160px]"
                            >
                              {f.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}

                {aiSending && (
                  <div className="flex items-center gap-2 text-[11px] text-violet-300 px-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Analyzing vault…
                  </div>
                )}

                {aiMessages.length <= 1 && (
                  <div className="space-y-1.5 pt-1">
                    {AI_QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleSendAi(q)}
                        className="block w-fit text-left px-3 py-1.5 rounded-full bg-[#191636] hover:bg-[#24204c] border border-violet-500/35 text-[11px] text-violet-200 cursor-pointer transition"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="p-3 border-t border-[#232140] bg-[#0b0a17]">
                <div className="flex items-center gap-2 rounded-xl bg-[#151428] border border-[#2d294d] px-3 py-2">
                  <input
                    type="text"
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleSendAi()}
                    placeholder="Ask about files or storage…"
                    className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 outline-none min-w-0"
                  />
                  <button
                    type="button"
                    disabled={aiSending || !aiInput.trim()}
                    onClick={() => void handleSendAi()}
                    className="p-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 disabled:opacity-40 text-violet-200 cursor-pointer"
                    aria-label="Send prompt"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          className="hidden sm:inline-flex absolute bottom-4 right-4 z-20 items-center gap-2 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" /> Vault AI
        </button>
      )}
    </div>
  );
}
