import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Network,
  Search,
  RotateCcw,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Focus,
  Sparkles,
  ExternalLink,
  Box,
  Layers,
  GitFork,
  ChevronDown,
  ChevronRight,
  X,
  AlertCircle,
  Loader2,
  Compass,
  Minimize,
  Expand,
  PanelLeft,
  PanelRight,
  Tag,
  RefreshCw,
  Folder,
  FileText,
  Users,
  Building2,
  Hash,
  MapPin,
  Brain,
  FolderKanban,
  Filter,
} from 'lucide-react';
import type {
  AiMemoryRecord,
  FileIntelligenceRecord,
  FolderRecord,
  VaultFileRecord,
  WorkspaceRecord,
} from '../lib/types';
import {
  buildKnowledgeGraph,
  EDGE_STYLE,
  expandSelectionIds,
  getConnectedNodeIds,
  NODE_STYLE,
  type GraphEdge3D,
  type GraphEdgeKind,
  type GraphLayoutMode,
  type GraphNode3D,
  type GraphNodeKind,
} from '../lib/graphEngine';
import {
  detectSoftwareWebGL,
  disposeSceneTree,
  isWebGLAvailable,
  scheduleAfterDraw,
  type QualityMode,
} from './three/sceneUtils';
import { authedFetch } from '../lib/apiClient';
import { formatBytes } from '../lib/validation';

interface KnowledgeGraphViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  memories?: AiMemoryRecord[];
  workspaces?: WorkspaceRecord[];
  aiConsent?: boolean;
  focusFileId?: string | null;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onInspectInDigitalTwin?: (fileId: string) => void;
  onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface AiGraphInsights {
  summary: string;
  insights: string[];
  recommendedActions: string[];
}

// Luminous icy-cyan starburst palette matching the obsidian network aesthetic
const STARBURST_NODE_HEX: Record<GraphNodeKind, string> = {
  file: '#7dd3fc',
  document: '#e0f7ff',
  folder: '#38bdf8',
  project: '#a5f3fc',
  person: '#5eead4',
  organization: '#93c5fd',
  topic: '#67e8f9',
  location: '#c4b5fd',
  entity: '#bae6fd',
  ai_relation: '#a78bfa',
};

const STARBURST_EDGE_HEX: Record<GraphEdgeKind, string> = {
  contains: '#38bdf8',
  mentions: '#5eead4',
  references: '#7dd3fc',
  about: '#67e8f9',
  shared_topic: '#bae6fd',
  semantic_link: '#818cf8',
  project_link: '#a5f3fc',
  location: '#c4b5fd',
};

const LAYOUT_OPTIONS: Array<{ id: GraphLayoutMode; label: string }> = [
  { id: 'force', label: 'Starburst' },
  { id: 'radial', label: 'Radial' },
  { id: 'hierarchical', label: 'Hierarchy' },
  { id: 'cluster', label: 'Clusters' },
  { id: 'free', label: 'Sphere' },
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

const TREE_GROUPS: Array<{
  id: string;
  label: string;
  kinds: GraphNodeKind[];
  icon: typeof FileText;
  color: string;
}> = [
  { id: 'folders', label: 'Folders & Projects', kinds: ['folder', 'project'], icon: FolderKanban, color: '#38bdf8' },
  { id: 'files', label: 'Documents & Files', kinds: ['document', 'file'], icon: FileText, color: '#e0f7ff' },
  { id: 'people', label: 'People', kinds: ['person'], icon: Users, color: '#5eead4' },
  { id: 'orgs', label: 'Organizations', kinds: ['organization'], icon: Building2, color: '#93c5fd' },
  { id: 'topics', label: 'Topics & Entities', kinds: ['topic', 'entity'], icon: Hash, color: '#67e8f9' },
  { id: 'locations', label: 'Locations', kinds: ['location'], icon: MapPin, color: '#c4b5fd' },
  { id: 'memory', label: 'AI Memory', kinds: ['ai_relation'], icon: Brain, color: '#a78bfa' },
];

/**
 * Pure radial bloom halo texture (white-hot center fading to icy cyan transparency).
 */
function createStarHaloTexture(hexColor: string): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.14, `${hexColor}f5`);
  grad.addColorStop(0.32, `${hexColor}88`);
  grad.addColorStop(0.62, `${hexColor}22`);
  grad.addColorStop(1, `${hexColor}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp airy floating micro-label (no heavy bordered box) matching the obsidian starburst look.
 */
function createMicroLabelSprite(
  text: string,
  color = '#d8e8f8',
  isMajor = false,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const maxLen = isMajor ? 28 : 22;
  const display = text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
  const fontSize = isMajor ? 24 : 18;
  const fontWeight = isMajor ? '600' : '400';
  ctx.font = `${fontWeight} ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const textW = Math.ceil(ctx.measureText(display).width);
  const padX = 12;
  const w = Math.min(512, Math.max(64, textW + padX * 2));
  const h = fontSize + 14;
  canvas.width = w;
  canvas.height = h;

  if (isMajor) {
    ctx.fillStyle = 'rgba(2, 6, 14, 0.72)';
    ctx.fillRect(0, 0, w, h);
  }

  ctx.font = `${fontWeight} ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(2, 6, 16, 0.95)';
  ctx.shadowBlur = 6;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, w / 2, h / 2 + 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    opacity: isMajor ? 0.98 : 0.78,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = isMajor ? 25 : 18;
  const scaleFactor = isMajor ? 0.045 : 0.036;
  sprite.scale.set(w * scaleFactor, h * scaleFactor, 1);
  return sprite;
}

/**
 * Pure visual starburst positioning overlay: pulls top-degree hubs toward center
 * so dense rays fan outward like an astronomical nebula without altering graphEngine.ts.
 */
function computeStarburstPositions(
  nodes: GraphNode3D[],
  edges: GraphEdge3D[],
  layout: GraphLayoutMode,
): Map<string, THREE.Vector3> {
  const map = new Map<string, THREE.Vector3>();
  if (nodes.length === 0) return map;

  if (layout !== 'force') {
    nodes.forEach((n) => map.set(n.id, new THREE.Vector3(n.x, n.y, n.z)));
    return map;
  }

  // Sort by degree descending so the primary hub anchors the radiant center
  const sorted = [...nodes].sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));
  const maxDeg = Math.max(1, sorted[0].degree);
  const adj = new Map<string, Set<string>>();
  nodes.forEach((n) => adj.set(n.id, new Set()));
  edges.forEach((e) => {
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  });

  // Top hub right at origin; secondary hubs in inner glowing ring
  const hubCount = Math.min(Math.max(1, Math.floor(nodes.length * 0.14)), 9);
  const hubs = sorted.slice(0, hubCount);
  const hubPos = new Map<string, THREE.Vector3>();

  hubs.forEach((h, i) => {
    if (i === 0) {
      const p = new THREE.Vector3(0, 0, 0);
      hubPos.set(h.id, p);
      map.set(h.id, p);
    } else {
      const goldenAngle = Math.PI * (3 - Math.sqrt(5)) * i;
      const r = 10.5 + (i % 3) * 3.8;
      const ySpread = ((i % 2 === 0 ? 1 : -1) * (2.2 + (i % 3) * 2.1));
      const p = new THREE.Vector3(Math.cos(goldenAngle) * r, ySpread, Math.sin(goldenAngle) * r * 0.88);
      hubPos.set(h.id, p);
      map.set(h.id, p);
    }
  });

  // Remaining nodes radiate evenly around their strongest connected hub (forming crisp starburst petals)
  const satellites = sorted.slice(hubCount);
  satellites.forEach((n, idx) => {
    const nbs = adj.get(n.id) || new Set<string>();
    let anchor = hubs[0];
    let bestDeg = -1;
    for (const h of hubs) {
      if (nbs.has(h.id) && h.degree > bestDeg) {
        anchor = h;
        bestDeg = h.degree;
      }
    }
    const anchorVec = hubPos.get(anchor.id) || new THREE.Vector3();
    const degRatio = n.degree / maxDeg;
    // Lower-degree nodes fan further into the outer mist ring
    const baseDist = n.degree === 0 ? 27 : 9 + (1 - degRatio) * 14 + (idx % 5) * 1.45;
    const phi = Math.acos(1 - (2 * ((idx + 0.5) / Math.max(1, satellites.length))));
    const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
    const outDir = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi) * 0.82,
      Math.sin(phi) * Math.sin(theta),
    );
    const pos = anchorVec.clone().addScaledVector(outDir, baseDist);
    // Keep within crisp viewing sphere
    if (pos.length() > 34) pos.setLength(34);
    map.set(n.id, pos);
  });

  return map;
}

export function KnowledgeGraphView({
  files,
  folders,
  intelligenceRecords,
  memories = [],
  workspaces = [],
  aiConsent = false,
  focusFileId,
  onSelectFileDetail,
  onInspectInDigitalTwin,
  onToast,
}: KnowledgeGraphViewProps) {
  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(webglSupported ? '3d' : '2d');
  const [quality, setQuality] = useState<QualityMode>(() =>
    webglSupported && detectSoftwareWebGL() ? 'low' : 'balanced',
  );
  const [layout, setLayout] = useState<GraphLayoutMode>('force');
  const [searchQuery, setSearchQuery] = useState('');
  const [rightFilterQuery, setRightFilterQuery] = useState('');
  const [activeNodeKinds, setActiveNodeKinds] = useState<Set<GraphNodeKind>>(
    () => new Set(Object.keys(NODE_STYLE) as GraphNodeKind[]),
  );
  const [activeEdgeKinds, setActiveEdgeKinds] = useState<Set<GraphEdgeKind>>(
    () => new Set(Object.keys(EDGE_STYLE) as GraphEdgeKind[]),
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string> | null>(null);
  const [isolated, setIsolated] = useState(false);
  const [highlightConnected, setHighlightConnected] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(['folders', 'files', 'topics', 'people']),
  );
  const [filtersSectionOpen, setFiltersSectionOpen] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<{
    node: GraphNode3D;
    x: number;
    y: number;
  } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [aiInsights, setAiInsights] = useState<AiGraphInsights | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const qualityRef = useRef<QualityMode>(quality);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const targetGoalRef = useRef<THREE.Vector3 | null>(null);
  const camGoalRef = useRef<THREE.Vector3 | null>(null);
  const nodePositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const onNodeClickRef = useRef<(id: string | null) => void>(() => {});
  const onHoverRef = useRef<(info: { node: GraphNode3D; x: number; y: number } | null) => void>(
    () => {},
  );
  const graphGroupRef = useRef<THREE.Group | null>(null);
  const hoverLabelRef = useRef<THREE.Sprite | null>(null);
  const labelAnchorGroupRef = useRef<THREE.Group | null>(null);
  const meshMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const haloTexCacheRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const particleMetaRef = useRef<{
    points: THREE.Points | null;
    edges: GraphEdge3D[];
    phases: Float32Array;
    speeds: Float32Array;
  }>({ points: null, edges: [], phases: new Float32Array(0), speeds: new Float32Array(0) });

  const fileMap = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);

  const builtGraph = useMemo(
    () =>
      buildKnowledgeGraph({
        files,
        folders,
        intelligenceRecords,
        memories,
        workspaces,
        layout,
        maxFiles: quality === 'low' ? 60 : 120,
      }),
    [files, folders, intelligenceRecords, memories, workspaces, layout, quality],
  );

  // Filter visible nodes and edges
  const filteredGraph = useMemo(() => {
    const q = (searchQuery || rightFilterQuery).trim().toLowerCase();
    const visibleSet = new Set<string>();

    for (const n of builtGraph.nodes) {
      if (!activeNodeKinds.has(n.kind)) continue;
      if (
        categoryFilter !== 'all' &&
        (n.kind === 'file' || n.kind === 'document') &&
        n.category !== categoryFilter
      ) {
        continue;
      }
      visibleSet.add(n.id);
    }

    let nodes = builtGraph.nodes.filter((n) => visibleSet.has(n.id));
    let edges = builtGraph.edges.filter(
      (e) => activeEdgeKinds.has(e.kind) && visibleSet.has(e.source) && visibleSet.has(e.target),
    );

    if (isolated && selectedNodeId && visibleSet.has(selectedNodeId)) {
      const keep = expandedIds ?? getConnectedNodeIds(selectedNodeId, edges);
      nodes = nodes.filter((n) => keep.has(n.id));
      const keepSet = new Set(nodes.map((n) => n.id));
      edges = edges.filter((e) => keepSet.has(e.source) && keepSet.has(e.target));
    }

    const searchMatches = q
      ? new Set(
          nodes
            .filter(
              (n) =>
                n.label.toLowerCase().includes(q) ||
                n.description.toLowerCase().includes(q) ||
                (n.summary || '').toLowerCase().includes(q),
            )
            .map((n) => n.id),
        )
      : null;

    return { nodes, edges, searchMatches };
  }, [
    builtGraph,
    activeNodeKinds,
    activeEdgeKinds,
    categoryFilter,
    isolated,
    selectedNodeId,
    expandedIds,
    searchQuery,
    rightFilterQuery,
  ]);

  const visualPositions = useMemo(
    () => computeStarburstPositions(filteredGraph.nodes, filteredGraph.edges, layout),
    [filteredGraph.nodes, filteredGraph.edges, layout],
  );

  const highlightedSet = useMemo(() => {
    if (!selectedNodeId || !highlightConnected) return null;
    if (expandedIds && expandedIds.has(selectedNodeId)) return expandedIds;
    return getConnectedNodeIds(selectedNodeId, filteredGraph.edges);
  }, [selectedNodeId, highlightConnected, expandedIds, filteredGraph.edges]);

  const selectedNode = useMemo(
    () => builtGraph.nodes.find((n) => n.id === selectedNodeId) || null,
    [builtGraph.nodes, selectedNodeId],
  );

  const selectedConnections = useMemo(() => {
    if (!selectedNodeId) return [];
    const nodeById = new Map(builtGraph.nodes.map((n) => [n.id, n]));
    const items: Array<{ edge: GraphEdge3D; other: GraphNode3D }> = [];
    for (const e of builtGraph.edges) {
      if (e.source === selectedNodeId) {
        const other = nodeById.get(e.target);
        if (other) items.push({ edge: e, other });
      } else if (e.target === selectedNodeId) {
        const other = nodeById.get(e.source);
        if (other) items.push({ edge: e, other });
      }
    }
    return items.sort((a, b) => b.edge.weight - a.edge.weight);
  }, [builtGraph, selectedNodeId]);

  const focusCameraOnNode = useCallback((nodeId: string) => {
    const pos = nodePositionsRef.current.get(nodeId);
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!pos || !cam || !controls) return;
    targetGoalRef.current = pos.clone();
    const dir = cam.position.clone().sub(controls.target).normalize();
    if (dir.lengthSq() < 0.001) dir.set(0.25, 0.2, 1).normalize();
    camGoalRef.current = pos.clone().addScaledVector(dir, 16);
  }, []);

  const resetCamera = useCallback(() => {
    targetGoalRef.current = new THREE.Vector3(0, 0, 0);
    camGoalRef.current = new THREE.Vector3(0, 8, 56);
  }, []);

  const zoomCamera = useCallback((factor: number) => {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return;
    const offset = cam.position.clone().sub(controls.target);
    const nextLen = Math.max(8, Math.min(130, offset.length() * factor));
    offset.setLength(nextLen);
    camGoalRef.current = controls.target.clone().add(offset);
    targetGoalRef.current = controls.target.clone();
  }, []);

  const selectAndFocus = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setExpandedIds(null);
      setRightOpen(true);
      setTimeout(() => focusCameraOnNode(nodeId), 40);
    },
    [focusCameraOnNode],
  );

  useEffect(() => {
    qualityRef.current = quality;
  }, [quality]);

  useEffect(() => {
    onNodeClickRef.current = (id: string | null) => {
      if (!id) {
        setSelectedNodeId(null);
        setExpandedIds(null);
        setIsolated(false);
        return;
      }
      setSelectedNodeId(id);
      setExpandedIds(null);
      setRightOpen(true);
    };
    onHoverRef.current = (info) => setHoveredInfo(info);
  }, []);

  // External focus jump (from File Detail Drawer or Digital Twin)
  useEffect(() => {
    if (!focusFileId) return;
    const matchId = `file:${focusFileId}`;
    if (builtGraph.nodes.some((n) => n.id === matchId)) {
      setSelectedNodeId(matchId);
      setRightOpen(true);
      setTimeout(() => focusCameraOnNode(matchId), 140);
    }
  }, [focusFileId, builtGraph.nodes, focusCameraOnNode]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') {
        const bothOpen = leftOpen && rightOpen;
        setLeftOpen(!bothOpen);
        setRightOpen(!bothOpen);
      } else if (e.key === 'r' || e.key === 'R') resetCamera();
      else if (e.key === 'l' || e.key === 'L') setShowLabels((v) => !v);
      else if (e.key === 'Escape') {
        setSelectedNodeId(null);
        setIsolated(false);
        setExpandedIds(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leftOpen, rightOpen, resetCamera]);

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

  // One-time Three.js obsidian starburst scene initialization
  useEffect(() => {
    if (viewMode !== '3d' || !mountRef.current || !webglSupported) return;
    const mountEl = mountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = mountEl.clientWidth || 800;
    const height = mountEl.clientHeight || 560;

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
    renderer.setClearColor(0x020409, 1);
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020409);
    scene.fog = new THREE.FogExp2(0x020409, 0.0055);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.5, 360);
    camera.position.set(0, 8, 56);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxDistance = 135;
    controls.minDistance = 8;
    controls.panSpeed = 0.85;
    controls.rotateSpeed = 0.65;
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      targetGoalRef.current = null;
      camGoalRef.current = null;
    });

    // Subtle deep-space background dust pinpoints (zero distraction, adds astronomical depth)
    const dustCount = isSoftwareGl ? 180 : 480;
    const dPos = new Float32Array(dustCount * 3);
    const dCol = new Float32Array(dustCount * 3);
    const cTmp = new THREE.Color();
    for (let i = 0; i < dustCount; i++) {
      const r = 46 + Math.random() * 90;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      dPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      dPos[i * 3 + 1] = r * Math.cos(phi) * 0.82;
      dPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      cTmp.set(i % 5 === 0 ? '#a5b4fc' : i % 3 === 0 ? '#67e8f9' : '#e2e8f0');
      dCol[i * 3] = cTmp.r * 0.65;
      dCol[i * 3 + 1] = cTmp.g * 0.65;
      dCol[i * 3 + 2] = cTmp.b * 0.65;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    const graphGroup = new THREE.Group();
    scene.add(graphGroup);
    graphGroupRef.current = graphGroup;

    const labelAnchor = new THREE.Group();
    scene.add(labelAnchor);
    labelAnchorGroupRef.current = labelAnchor;

    // Pre-allocated raycasting helpers
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const tempVec = new THREE.Vector3();
    let pointerDownPos = { x: 0, y: 0 };
    let lastRaycastMs = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 5) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(Array.from(meshMapRef.current.values()), false);
      if (hits.length > 0) {
        onNodeClickRef.current((hits[0].object.userData.nodeId as string) || null);
      } else {
        onNodeClickRef.current(null);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 46) return;
      lastRaycastMs = now;
      const rect = updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(Array.from(meshMapRef.current.values()), false);
      if (hits.length > 0) {
        const obj = hits[0].object;
        const node = obj.userData.nodeData as GraphNode3D;
        renderer.domElement.style.cursor = 'pointer';
        onHoverRef.current({ node, x: ev.clientX - rect.left, y: ev.clientY - rect.top });

        if (hoverLabelRef.current) {
          labelAnchor.remove(hoverLabelRef.current);
          disposeSceneTree(hoverLabelRef.current);
        }
        const sprite = createMicroLabelSprite(node.label, '#f0f9ff', true);
        sprite.position.copy(obj.position).add(new THREE.Vector3(0, 1.85, 0));
        labelAnchor.add(sprite);
        hoverLabelRef.current = sprite;
      } else {
        renderer.domElement.style.cursor = 'grab';
        onHoverRef.current(null);
        if (hoverLabelRef.current) {
          labelAnchor.remove(hoverLabelRef.current);
          disposeSceneTree(hoverLabelRef.current);
          hoverLabelRef.current = null;
        }
      }
    };

    const onPointerLeave = () => {
      onHoverRef.current(null);
      if (hoverLabelRef.current) {
        labelAnchor.remove(hoverLabelRef.current);
        disposeSceneTree(hoverLabelRef.current);
        hoverLabelRef.current = null;
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const resizeObs = new ResizeObserver(() => {
      const w = mountEl.clientWidth || 800;
      const h = mountEl.clientHeight || 560;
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
      dustPoints.rotation.y = elapsed * 0.005;

      // Subtle glowing pulse packets gliding along active starburst filaments
      const pMeta = particleMetaRef.current;
      if (pMeta.points && !isSoftwareGl && qualityRef.current === 'balanced' && pMeta.edges.length > 0) {
        const posAttr = pMeta.points.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < pMeta.edges.length; i++) {
          const e = pMeta.edges[i];
          const a = nodePositionsRef.current.get(e.source);
          const b = nodePositionsRef.current.get(e.target);
          if (!a || !b) continue;
          const t = (pMeta.phases[i] + elapsed * pMeta.speeds[i]) % 1;
          tempVec.lerpVectors(a, b, t);
          arr[i * 3] = tempVec.x;
          arr[i * 3 + 1] = tempVec.y;
          arr[i * 3 + 2] = tempVec.z;
        }
        posAttr.needsUpdate = true;
      }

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
      haloTexCacheRef.current.forEach((tex) => tex.dispose());
      haloTexCacheRef.current.clear();
      disposeSceneTree(scene);
      renderer.dispose();
      graphGroupRef.current = null;
      labelAnchorGroupRef.current = null;
      hoverLabelRef.current = null;
      meshMapRef.current.clear();
    };
  }, [viewMode, webglSupported]);

  // Rebuild luminous starburst geometry whenever filtered data, layout, labels, or selection changes
  useEffect(() => {
    const group = graphGroupRef.current;
    if (!group || viewMode !== '3d') return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeSceneTree(child);
    }
    meshMapRef.current.clear();
    nodePositionsRef.current.clear();

    const { nodes, edges, searchMatches } = filteredGraph;
    const maxDeg = Math.max(1, ...nodes.map((n) => n.degree));

    const getHaloTex = (hex: string) => {
      let tex = haloTexCacheRef.current.get(hex);
      if (!tex) {
        tex = createStarHaloTexture(hex);
        haloTexCacheRef.current.set(hex, tex);
      }
      return tex;
    };

    // Shared sphere geometry for pinpoint starburst nodes (low memory, super fast)
    const sphereGeo = new THREE.SphereGeometry(1, 14, 10);

    // 1. Additive luminous filament edges (bright white-cyan where rays converge!)
    if (edges.length > 0) {
      const positions = new Float32Array(edges.length * 6);
      const colors = new Float32Array(edges.length * 6);
      const cA = new THREE.Color();
      const cB = new THREE.Color();
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      edges.forEach((e, idx) => {
        const pA = visualPositions.get(e.source);
        const pB = visualPositions.get(e.target);
        const nA = nodeById.get(e.source);
        const nB = nodeById.get(e.target);
        if (!pA || !pB || !nA || !nB) return;

        const isActive =
          (!highlightedSet || (highlightedSet.has(e.source) && highlightedSet.has(e.target))) &&
          (!searchMatches || searchMatches.has(e.source) || searchMatches.has(e.target));
        const baseHex = STARBURST_EDGE_HEX[e.kind] || '#7dd3fc';

        if (isActive) {
          const boostA = 0.24 + (nA.degree / maxDeg) * 0.62;
          const boostB = 0.24 + (nB.degree / maxDeg) * 0.62;
          cA.set(baseHex).multiplyScalar(highlightedSet ? Math.min(1.2, boostA * 1.45) : boostA * 0.68);
          cB.set(baseHex).multiplyScalar(highlightedSet ? Math.min(1.2, boostB * 1.45) : boostB * 0.68);
        } else {
          cA.set('#1e3a5f').multiplyScalar(0.14);
          cB.set('#1e3a5f').multiplyScalar(0.14);
        }

        const o = idx * 6;
        positions[o] = pA.x;
        positions[o + 1] = pA.y;
        positions[o + 2] = pA.z;
        positions[o + 3] = pB.x;
        positions[o + 4] = pB.y;
        positions[o + 5] = pB.z;

        colors[o] = cA.r;
        colors[o + 1] = cA.g;
        colors[o + 2] = cA.b;
        colors[o + 3] = cB.r;
        colors[o + 4] = cB.g;
        colors[o + 5] = cB.b;
      });

      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      lineGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const lineMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      group.add(new THREE.LineSegments(lineGeo, lineMat));
    }

    // 2. Luminous white-hot starburst nodes + radial glow halo sprites + airy micro-labels
    const topHubIds = new Set(builtGraph.analytics.topHubs.slice(0, 6).map((h) => h.id));
    const labelLimit = quality === 'low' ? 18 : 42;
    let labelsPlaced = 0;
    const sortedForLabels = [...nodes].sort((a, b) => b.degree - a.degree);
    const labeledSet = new Set(sortedForLabels.slice(0, labelLimit).map((n) => n.id));

    nodes.forEach((n) => {
      const pos = visualPositions.get(n.id) || new THREE.Vector3(n.x, n.y, n.z);
      nodePositionsRef.current.set(n.id, pos);

      const isSelected = selectedNodeId === n.id;
      const isHighlighted =
        (!highlightedSet || highlightedSet.has(n.id)) && (!searchMatches || searchMatches.has(n.id));
      const degNorm = n.degree / maxDeg;
      const isMajor = isSelected || topHubIds.has(n.id) || degNorm > 0.55;
      const hex = isMajor && isHighlighted ? '#e0faff' : STARBURST_NODE_HEX[n.kind] || '#7dd3fc';
      const coreRadius =
        (0.24 + Math.pow(degNorm, 0.72) * 0.72) * (isSelected ? 1.38 : 1);

      const mat = new THREE.MeshBasicMaterial({
        color: isHighlighted ? (isMajor ? '#ffffff' : hex) : '#1e3a5f',
        transparent: !isHighlighted,
        opacity: isHighlighted ? 1 : 0.25,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(coreRadius);
      mesh.userData = { nodeId: n.id, nodeData: n };
      group.add(mesh);
      meshMapRef.current.set(n.id, mesh);

      // Soft multi-layered additive radial bloom halo
      if (isHighlighted && (quality === 'balanced' || isMajor || isSelected)) {
        const haloMat = new THREE.SpriteMaterial({
          map: getHaloTex(hex),
          transparent: true,
          opacity: isSelected ? 1 : isMajor ? 0.92 : 0.58,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const halo = new THREE.Sprite(haloMat);
        halo.position.copy(pos);
        const haloScale = coreRadius * (isSelected ? 8.2 : isMajor ? 7.0 : 4.6);
        halo.scale.set(haloScale, haloScale, 1);
        group.add(halo);
      }

      // Clean floating micro-labels matching reference image
      if (showLabels && isHighlighted && (isSelected || (labeledSet.has(n.id) && labelsPlaced < labelLimit))) {
        const lbl = createMicroLabelSprite(
          n.label,
          isSelected ? '#ffffff' : isMajor ? '#e6f7ff' : '#8da9c4',
          isSelected || topHubIds.has(n.id),
        );
        lbl.position.set(pos.x, pos.y + coreRadius + (isMajor ? 1.05 : 0.65), pos.z);
        group.add(lbl);
        if (!isSelected) labelsPlaced++;
      }
    });

    // 3. Traveling light pulses along brightest active starburst rays (balanced hardware GL only)
    const activeEdges = edges
      .filter((e) => !highlightedSet || (highlightedSet.has(e.source) && highlightedSet.has(e.target)))
      .slice(0, 72);

    if (quality === 'balanced' && activeEdges.length > 0) {
      const pPos = new Float32Array(activeEdges.length * 3);
      const pCol = new Float32Array(activeEdges.length * 3);
      const phases = new Float32Array(activeEdges.length);
      const speeds = new Float32Array(activeEdges.length);
      const col = new THREE.Color();

      activeEdges.forEach((e, i) => {
        phases[i] = (i * 0.31) % 1;
        speeds[i] = 0.1 + e.weight * 0.14;
        col.set('#e0f7ff');
        pCol[i * 3] = col.r;
        pCol[i * 3 + 1] = col.g;
        pCol[i * 3 + 2] = col.b;
        const a = visualPositions.get(e.source);
        if (a) {
          pPos[i * 3] = a.x;
          pPos[i * 3 + 1] = a.y;
          pPos[i * 3 + 2] = a.z;
        }
      });

      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
      const pMat = new THREE.PointsMaterial({
        size: 0.55,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pts = new THREE.Points(pGeo, pMat);
      group.add(pts);
      particleMetaRef.current = { points: pts, edges: activeEdges, phases, speeds };
    } else {
      particleMetaRef.current = {
        points: null,
        edges: [],
        phases: new Float32Array(0),
        speeds: new Float32Array(0),
      };
    }
  }, [
    filteredGraph,
    visualPositions,
    builtGraph.analytics.topHubs,
    highlightedSet,
    selectedNodeId,
    showLabels,
    quality,
    viewMode,
  ]);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const toggleNodeKind = (kind: GraphNodeKind) => {
    setActiveNodeKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const toggleEdgeKind = (kind: GraphEdgeKind) => {
    setActiveEdgeKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const handleSearchSubmit = () => {
    const q = (searchQuery || rightFilterQuery).trim().toLowerCase();
    if (!q) return;
    const first = filteredGraph.nodes.find((n) => n.label.toLowerCase().includes(q));
    if (first) selectAndFocus(first.id);
    else onToast?.('No matching graph entity found.', 'info');
  };

  const handleExpandSelection = () => {
    if (!selectedNodeId) return;
    const base = expandedIds ?? getConnectedNodeIds(selectedNodeId, builtGraph.edges);
    setExpandedIds(expandSelectionIds(base, builtGraph.edges));
  };

  const handleCollapseBranch = () => {
    if (!selectedNodeId) return;
    setExpandedIds(getConnectedNodeIds(selectedNodeId, builtGraph.edges));
  };

  const handleGenerateAiInsights = async () => {
    if (!aiConsent) {
      onToast?.('Enable AI processing in Settings to generate graph insights.', 'info');
      return;
    }
    setAiLoading(true);
    try {
      const res = await authedFetch('/api/ai/graph-insights', {
        method: 'POST',
        body: JSON.stringify({
          analytics: {
            totalNodes: builtGraph.analytics.totalNodes,
            totalEdges: builtGraph.analytics.totalEdges,
            connectedDocuments: builtGraph.analytics.connectedDocuments,
            clusterCount: builtGraph.analytics.clusterCount,
            recentKnowledgeCount: builtGraph.analytics.recentKnowledgeCount,
            density: builtGraph.analytics.density,
          },
          topHubs: builtGraph.analytics.topHubs.map((h) => ({
            label: h.label,
            kind: h.kind,
            degree: h.degree,
          })),
          orphanFiles: builtGraph.analytics.orphanFiles.slice(0, 8).map((o) => o.label),
          sampleEdges: builtGraph.edges.slice(0, 18).map((e) => ({
            kind: e.kind,
            label: e.label,
            weight: Number(e.weight.toFixed(2)),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate insights.');
      setAiInsights(data);
      onToast?.('AI graph insights updated.', 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to generate insights.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const selectedFile = selectedNode?.fileId ? fileMap.get(selectedNode.fileId) : undefined;
  const maxDeg2d = Math.max(1, ...filteredGraph.nodes.map((n) => n.degree));

  return (
    <div
      ref={containerRef}
      className="flex flex-col w-full h-[calc(100vh-124px)] min-h-[620px] rounded-xl overflow-hidden border border-[#1f2432] bg-[#04060c] text-slate-200 select-none"
    >
      {/* 1. TOP COMMAND HEADER BAR */}
      <div className="flex items-center justify-between h-10 px-3 bg-[#0b0d14] border-b border-[#1f2432] shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Network className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="text-[13px] font-semibold tracking-tight text-white whitespace-nowrap">
            Knowledge Graph
          </span>
          <span className="hidden sm:inline-block h-3.5 w-px bg-[#252b3b]" />
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className={`hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] cursor-pointer transition ${
              leftOpen ? 'text-sky-300 bg-sky-500/10' : 'text-slate-400 hover:text-white'
            }`}
            title="Toggle Entity Explorer"
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span>Entities</span>
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className={`hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] cursor-pointer transition ${
              rightOpen ? 'text-sky-300 bg-sky-500/10' : 'text-slate-400 hover:text-white'
            }`}
            title="Toggle Properties Inspector"
          >
            <PanelRight className="w-3.5 h-3.5" />
            <span>Inspector</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded border border-[#252b3b] bg-[#07090f] p-0.5">
            {webglSupported && (
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`px-2 py-0.5 rounded-sm text-[11px] font-medium cursor-pointer ${
                  viewMode === '3d' ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400 hover:text-white'
                }`}
              >
                3D
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`px-2 py-0.5 rounded-sm text-[11px] font-medium cursor-pointer ${
                viewMode === '2d' ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400 hover:text-white'
              }`}
            >
              2D
            </button>
          </div>
          <button
            type="button"
            onClick={() => setQuality((q) => (q === 'balanced' ? 'low' : 'balanced'))}
            className="px-2 py-1 rounded border border-[#252b3b] bg-[#07090f] text-[10px] font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            {quality === 'balanced' ? 'Balanced' : 'Low GFX'}
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="p-1 rounded border border-[#252b3b] bg-[#07090f] text-slate-400 hover:text-white cursor-pointer"
            title="Reset Camera (R)"
            aria-label="Reset camera"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1 rounded border border-[#252b3b] bg-[#07090f] text-slate-400 hover:text-white cursor-pointer"
            title="Fullscreen"
            aria-label="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 2. SECONDARY SUB-TOOLBAR (Layout & Quick Filters) */}
      <div className="flex flex-wrap items-center justify-between min-h-9 px-3 py-1 bg-[#0e1018] border-b border-[#1f2432] gap-2 shrink-0 text-[11px]">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="inline-flex items-center gap-1 text-slate-400 mr-1">
            <Layers className="w-3 h-3" />
          </span>
          {LAYOUT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLayout(opt.id)}
              className={`px-2 py-0.5 rounded cursor-pointer transition font-medium ${
                layout === opt.id
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <span className="h-3.5 w-px bg-[#252b3b] mx-1 hidden sm:inline-block" />
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer border ${
              showLabels
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
            title="Toggle micro-labels (L)"
          >
            <Tag className="w-3 h-3" /> Labels
          </button>
          <button
            type="button"
            onClick={() => setHighlightConnected((v) => !v)}
            className={`px-2 py-0.5 rounded cursor-pointer border ${
              highlightConnected
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            Highlight
          </button>
          {selectedNodeId && (
            <button
              type="button"
              onClick={() => setIsolated((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer border ${
                isolated
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#252b3b] text-slate-300 hover:text-white'
              }`}
            >
              <Compass className="w-3 h-3" /> {isolated ? 'Show All' : 'Isolate'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded border border-[#252b3b] bg-[#07090f] px-2 py-0.5">
            <Search className="w-3 h-3 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchSubmit()}
              placeholder="Search graph..."
              className="w-28 sm:w-40 bg-transparent text-[11px] text-slate-100 placeholder-slate-500 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-slate-500 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => {
              setRightOpen(true);
              void handleGenerateAiInsights();
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 font-medium cursor-pointer disabled:opacity-50"
          >
            {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
            <span className="hidden sm:inline">AI Analyze</span>
          </button>
        </div>
      </div>

      {/* 3. MAIN 3-COLUMN WORKBENCH BODY */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR: Entity Explorer Tree */}
        {leftOpen && (
          <aside className="hidden md:flex flex-col w-[236px] shrink-0 bg-[#0b0d14] border-r border-[#1f2432] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 border-b border-[#1f2432] text-[11px] font-semibold text-slate-200">
              <span>Entity Explorer</span>
              <span className="text-[10px] font-normal text-slate-500 tabular-nums">
                {filteredGraph.nodes.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto px-1.5 py-2 space-y-1 text-[11px]">
              {TREE_GROUPS.map((grp) => {
                const Icon = grp.icon;
                const items = filteredGraph.nodes
                  .filter((n) => grp.kinds.includes(n.kind))
                  .sort((a, b) => b.degree - a.degree);
                if (items.length === 0) return null;
                const isOpen = expandedGroups.has(grp.id);
                return (
                  <div key={grp.id}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(grp.id)}
                      className="w-full flex items-center justify-between px-1.5 py-1 rounded hover:bg-[#141824] text-slate-300 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                        )}
                        <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: grp.color }} />
                        <span className="truncate font-medium">{grp.label}</span>
                      </span>
                      <span className="text-[10px] text-slate-500 tabular-nums">{items.length}</span>
                    </button>

                    {isOpen && (
                      <div className="pl-4 mt-0.5 space-y-0.5 border-l border-[#1a2030] ml-2.5">
                        {items.slice(0, 32).map((node) => {
                          const isSel = selectedNodeId === node.id;
                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => selectAndFocus(node.id)}
                              className={`w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded text-left cursor-pointer transition ${
                                isSel
                                  ? 'bg-[#1d4ed8]/35 text-white border border-sky-500/40'
                                  : 'text-slate-400 hover:bg-[#131722] hover:text-slate-100 border border-transparent'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="w-1.5 h-1.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: STARBURST_NODE_HEX[node.kind] }}
                                />
                                <span className="truncate">{node.label}</span>
                              </span>
                              <span className="text-[9px] text-slate-500 tabular-nums shrink-0">
                                {node.degree}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Orphan Documents */}
              {builtGraph.analytics.orphanFiles.length > 0 && (
                <div className="pt-2 mt-2 border-t border-[#1f2432]">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[10px] uppercase tracking-wider text-amber-400/90 font-medium">
                    <AlertCircle className="w-3 h-3" /> Orphan Files (
                    {builtGraph.analytics.orphanFiles.length})
                  </p>
                  <div className="space-y-0.5 px-1">
                    {builtGraph.analytics.orphanFiles.slice(0, 10).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => selectAndFocus(o.id)}
                        className="w-full text-left truncate px-2 py-1 rounded text-[11px] text-amber-200/85 hover:bg-amber-950/30 cursor-pointer"
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* CENTER OBSIDIAN STARBURST CANVAS */}
        <div className="relative flex-1 min-w-0 bg-[#020409] overflow-hidden">
          {/* Thin top breadcrumb bar inside canvas */}
          <div className="pointer-events-none absolute top-2 left-2.5 right-2.5 z-10 flex items-center justify-between text-[11px]">
            <div className="pointer-events-auto flex items-center gap-2 px-2.5 py-1 rounded bg-[#080c14]/90 border border-[#1d2433] text-slate-300">
              <Folder className="w-3 h-3 text-sky-400" />
              <span className="truncate max-w-[260px]">
                {selectedNode
                  ? `${NODE_STYLE[selectedNode.kind].label} / ${selectedNode.label}`
                  : `All Connections · ${LAYOUT_OPTIONS.find((l) => l.id === layout)?.label}`}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => zoomCamera(0.75)}
                className="p-1 rounded bg-[#080c14]/90 border border-[#1d2433] text-slate-400 hover:text-white cursor-pointer"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => zoomCamera(1.3)}
                className="p-1 rounded bg-[#080c14]/90 border border-[#1d2433] text-slate-400 hover:text-white cursor-pointer"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={resetCamera}
                className="p-1 rounded bg-[#080c14]/90 border border-[#1d2433] text-slate-400 hover:text-white cursor-pointer"
                aria-label="Reset camera"
                title="Reset Camera (R)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {builtGraph.nodes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center">
              <Network className="w-12 h-12 text-sky-500/40 mb-3" />
              <p className="text-sm font-semibold text-white">No entities mapped yet</p>
              <p className="text-xs text-slate-400 max-w-sm mt-1">
                Upload documents or run AI File Intelligence to illuminate your files, people,
                organizations, and topics in this starburst network.
              </p>
            </div>
          ) : viewMode === '3d' ? (
            <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
          ) : (
            /* 2D Starburst SVG Fallback */
            <div className="w-full h-full bg-[#020409] flex items-center justify-center">
              <svg
                viewBox="-40 -32 80 64"
                className="w-full h-full"
                onClick={() => setSelectedNodeId(null)}
              >
                <defs>
                  <radialGradient id="cv-star-glow">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                    <stop offset="35%" stopColor="#7dd3fc" stopOpacity="0.85" />
                    <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                  </radialGradient>
                </defs>
                {filteredGraph.edges.map((e) => {
                  const pA = visualPositions.get(e.source);
                  const pB = visualPositions.get(e.target);
                  if (!pA || !pB) return null;
                  const active =
                    !highlightedSet || (highlightedSet.has(e.source) && highlightedSet.has(e.target));
                  return (
                    <line
                      key={e.id}
                      x1={pA.x}
                      y1={-pA.y * 0.85}
                      x2={pB.x}
                      y2={-pB.y * 0.85}
                      stroke={active ? '#7dd3fc' : '#1e3a5f'}
                      strokeWidth={active ? 0.14 : 0.08}
                      strokeOpacity={active ? 0.48 : 0.12}
                    />
                  );
                })}
                {filteredGraph.nodes.map((n) => {
                  const pos = visualPositions.get(n.id) || { x: n.x, y: n.y };
                  const active = !highlightedSet || highlightedSet.has(n.id);
                  const isSel = selectedNodeId === n.id;
                  const r = 0.45 + (n.degree / maxDeg2d) * 0.9;
                  return (
                    <g
                      key={n.id}
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        selectAndFocus(n.id);
                      }}
                    >
                      {active && (
                        <circle cx={pos.x} cy={-pos.y * 0.85} r={r * 2.8} fill="url(#cv-star-glow)" />
                      )}
                      <circle
                        cx={pos.x}
                        cy={-pos.y * 0.85}
                        r={isSel ? r * 1.4 : r}
                        fill={isSel ? '#ffffff' : active ? '#e0f7ff' : '#1e3a5f'}
                      />
                      {showLabels && active && (isSel || n.degree >= 2) && (
                        <text
                          x={pos.x}
                          y={-pos.y * 0.85 - r - 0.65}
                          fill={isSel ? '#ffffff' : '#94a3b8'}
                          fontSize="1.35"
                          textAnchor="middle"
                        >
                          {n.label.slice(0, 20)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Crisp Hover Tooltip */}
          {hoveredInfo && (
            <div
              style={{
                left: Math.min(hoveredInfo.x + 14, (mountRef.current?.clientWidth || 640) - 230),
                top: Math.max(40, hoveredInfo.y - 10),
              }}
              className="pointer-events-none absolute z-30 w-52 rounded-lg bg-[#090d16]/95 border border-sky-500/40 px-2.5 py-2 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-white truncate">
                  {hoveredInfo.node.label}
                </span>
                <span
                  className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-[#141a29] shrink-0"
                  style={{ color: STARBURST_NODE_HEX[hoveredInfo.node.kind] }}
                >
                  {NODE_STYLE[hoveredInfo.node.kind].label}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                {hoveredInfo.node.description}
              </p>
              <p className="text-[10px] text-sky-300 mt-1 tabular-nums">
                {hoveredInfo.node.degree} connection{hoveredInfo.node.degree === 1 ? '' : 's'}
                {hoveredInfo.node.isOrphan ? ' · Orphan' : ''}
              </p>
            </div>
          )}
        </div>

        {/* RIGHT SIDEBAR: Properties, Filters & Connected Entities */}
        {rightOpen && (
          <aside className="hidden lg:flex flex-col w-[274px] shrink-0 bg-[#0b0d14] border-l border-[#1f2432] overflow-hidden text-[11px]">
            {/* Top Inspector / Summary Section */}
            <div className="p-3 border-b border-[#1f2432] space-y-2.5 max-h-[44%] overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  {selectedNode ? 'Node Properties' : 'Graph Overview'}
                </span>
                {selectedNode && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(null);
                      setIsolated(false);
                      setExpandedIds(null);
                    }}
                    className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedNode ? (
                <>
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-xs"
                        style={{ backgroundColor: STARBURST_NODE_HEX[selectedNode.kind] }}
                      />
                      <span className="text-[10px] uppercase tracking-wider text-slate-400">
                        {NODE_STYLE[selectedNode.kind].label} · Cluster {selectedNode.communityId}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-white break-words">
                      {selectedNode.label}
                    </p>
                    <p className="text-[10px] text-slate-400">{selectedNode.description}</p>
                  </div>

                  {/* Action Controls */}
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => focusCameraOnNode(selectedNode.id)}
                      className="inline-flex items-center justify-center gap-1 rounded bg-[#141926] hover:bg-[#1c2334] border border-[#252d40] py-1 text-[10px] cursor-pointer"
                    >
                      <Focus className="w-3 h-3 text-sky-400" /> Focus
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsolated((v) => !v)}
                      className={`inline-flex items-center justify-center gap-1 rounded border py-1 text-[10px] cursor-pointer ${
                        isolated
                          ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                          : 'bg-[#141926] border-[#252d40] hover:bg-[#1c2334]'
                      }`}
                    >
                      <Compass className="w-3 h-3" /> {isolated ? 'All' : 'Isolate'}
                    </button>
                    <button
                      type="button"
                      onClick={handleExpandSelection}
                      className="inline-flex items-center justify-center gap-1 rounded bg-[#141926] hover:bg-[#1c2334] border border-[#252d40] py-1 text-[10px] cursor-pointer"
                    >
                      <Expand className="w-3 h-3" /> Expand
                    </button>
                    <button
                      type="button"
                      onClick={handleCollapseBranch}
                      className="inline-flex items-center justify-center gap-1 rounded bg-[#141926] hover:bg-[#1c2334] border border-[#252d40] py-1 text-[10px] cursor-pointer"
                    >
                      <Minimize className="w-3 h-3" /> Collapse
                    </button>
                  </div>

                  {selectedFile && (
                    <div className="rounded bg-[#070a12] border border-[#1d2433] p-2 space-y-1 text-[10px]">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Size</span>
                        <span className="text-slate-200 tabular-nums">
                          {formatBytes(selectedFile.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Category</span>
                        <span className="text-slate-200 capitalize">{selectedFile.category}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Encryption</span>
                        <span className={selectedFile.isEncrypted ? 'text-emerald-400' : 'text-amber-400'}>
                          {selectedFile.isEncrypted ? 'AES-256-GCM' : 'Unencrypted'}
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedNode.summary && (
                    <p className="text-[10px] text-slate-300 leading-relaxed bg-[#070a12] border border-[#1d2433] rounded p-2">
                      {selectedNode.summary}
                    </p>
                  )}

                  {selectedFile && (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onSelectFileDetail(selectedFile)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white py-1.5 text-[11px] font-medium cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" /> Open Source File
                      </button>
                      {onInspectInDigitalTwin && (
                        <button
                          type="button"
                          onClick={() => onInspectInDigitalTwin(selectedFile.id)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-[#151b2c] hover:bg-[#1e263b] border border-sky-500/35 text-sky-200 py-1 text-[10px] cursor-pointer"
                        >
                          <Box className="w-3 h-3" /> Inspect in Digital Twin
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { label: 'Nodes', val: builtGraph.analytics.totalNodes },
                      { label: 'Connections', val: builtGraph.analytics.totalEdges },
                      { label: 'Clusters', val: builtGraph.analytics.clusterCount },
                      { label: 'Density', val: builtGraph.analytics.density },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="rounded bg-[#070a12] border border-[#1c2231] px-2 py-1.5"
                      >
                        <p className="text-[9px] uppercase tracking-wider text-slate-500">
                          {s.label}
                        </p>
                        <p className="text-sm font-semibold text-white tabular-nums">{s.val}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Click any glowing star or hub node in the canvas to inspect its document
                    details and trace connected relationships.
                  </p>
                </div>
              )}
            </div>

            {/* Middle Search & Collapsible Filters */}
            <div className="px-3 py-2 border-b border-[#1f2432] space-y-2">
              <div className="flex items-center gap-1.5 rounded border border-[#252b3b] bg-[#07090f] px-2 py-1">
                <Search className="w-3 h-3 text-slate-500" />
                <input
                  type="text"
                  value={rightFilterQuery}
                  onChange={(e) => setRightFilterQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearchSubmit()}
                  placeholder="Filter entities..."
                  className="w-full bg-transparent text-[11px] text-white placeholder-slate-500 outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setFiltersSectionOpen((v) => !v)}
                className="w-full flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 hover:text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-1">
                  <Filter className="w-3 h-3" /> Entity & Link Filters
                </span>
                {filtersSectionOpen ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </button>

              {filtersSectionOpen && (
                <div className="space-y-2 pt-1 max-h-40 overflow-y-auto pr-1">
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(NODE_STYLE) as GraphNodeKind[]).map((kind) => {
                      const active = activeNodeKinds.has(kind);
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => toggleNodeKind(kind)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                            active
                              ? 'border-[#334155] bg-[#141a29] text-slate-100'
                              : 'border-[#1a2030] text-slate-500'
                          }`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor: STARBURST_NODE_HEX[kind],
                              opacity: active ? 1 : 0.25,
                            }}
                          />
                          {NODE_STYLE[kind].label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(EDGE_STYLE) as GraphEdgeKind[]).map((kind) => {
                      const active = activeEdgeKinds.has(kind);
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => toggleEdgeKind(kind)}
                          className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                            active
                              ? 'border-[#334155] bg-[#141a29] text-sky-200'
                              : 'border-[#1a2030] text-slate-500'
                          }`}
                        >
                          {EDGE_STYLE[kind].label}
                        </button>
                      );
                    })}
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full rounded bg-[#07090f] border border-[#252b3b] text-slate-200 px-2 py-1 text-[10px]"
                  >
                    {FILE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c === 'all' ? 'All file categories' : c}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Bottom Scrollable: Connected Entities / Top Hubs + AI Insights */}
            <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                  {selectedNode
                    ? `Connected Entities (${selectedConnections.length})`
                    : 'Top Connected Hubs'}
                </span>
              </div>

              {selectedNode ? (
                selectedConnections.length === 0 ? (
                  <p className="text-[10px] text-slate-500 flex items-center gap-1.5 py-2">
                    <GitFork className="w-3.5 h-3.5" /> Isolated node — no links.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {selectedConnections.slice(0, 24).map(({ edge, other }) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => selectAndFocus(other.id)}
                        className="w-full flex items-center justify-between gap-2 rounded bg-[#0e1320] hover:bg-[#161e30] border border-[#1d2433] px-2 py-1.5 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-1.5 h-1.5 rounded-xs shrink-0"
                            style={{ backgroundColor: STARBURST_NODE_HEX[other.kind] }}
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] text-slate-100 truncate">{other.label}</p>
                            <p className="text-[9px] text-slate-500 truncate">{edge.label}</p>
                          </div>
                        </div>
                        <span className="text-[10px] text-sky-300 tabular-nums shrink-0">
                          {Math.round(edge.weight * 100)}%
                        </span>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-1">
                  {builtGraph.analytics.topHubs.map((hub) => (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => selectAndFocus(hub.id)}
                      className="w-full flex items-center justify-between gap-2 rounded bg-[#0e1320] hover:bg-[#161e30] border border-[#1d2433] px-2 py-1.5 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-1.5 h-1.5 rounded-xs shrink-0"
                          style={{ backgroundColor: STARBURST_NODE_HEX[hub.kind] }}
                        />
                        <span className="truncate text-[11px] text-slate-100">{hub.label}</span>
                      </span>
                      <span className="text-[10px] text-sky-300 tabular-nums shrink-0">
                        {hub.degree}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* AI Graph Insights output card */}
              {aiInsights && (
                <div className="mt-2 rounded bg-[#0a0f1c] border border-violet-500/40 p-2.5 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-violet-300 font-medium flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> AI Insights
                  </p>
                  <p className="text-[10px] text-slate-200 leading-relaxed">{aiInsights.summary}</p>
                  {aiInsights.insights.length > 0 && (
                    <ul className="list-disc pl-3.5 space-y-0.5 text-[10px] text-slate-300">
                      {aiInsights.insights.map((ins, i) => (
                        <li key={i}>{ins}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* 4. BOTTOM MICRO STATUS BAR */}
      <div className="flex items-center justify-between h-6 px-3 bg-[#080a10] border-t border-[#1f2432] text-[10px] text-slate-500 shrink-0 tabular-nums">
        <div className="flex items-center gap-2.5 truncate">
          <span>{filteredGraph.nodes.length} nodes</span>
          <span>·</span>
          <span>{filteredGraph.edges.length} links</span>
          <span>·</span>
          <span>{builtGraph.analytics.clusterCount} clusters</span>
          <span className="hidden sm:inline">·</span>
          <span className="hidden sm:inline">Density {builtGraph.analytics.density}</span>
          <span className="hidden lg:inline">·</span>
          <span className="hidden lg:inline">
            Drag to orbit · Scroll to zoom · H sidebars · L labels · R reset
          </span>
        </div>
        <div className="shrink-0 text-sky-400/90 font-medium">
          {viewMode === '3d' ? 'WebGL 3D' : '2D SVG'} · {quality === 'balanced' ? 'Balanced' : 'Low GFX'}
        </div>
      </div>
    </div>
  );
}
