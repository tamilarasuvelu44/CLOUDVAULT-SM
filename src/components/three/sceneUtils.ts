import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type QualityMode = 'balanced' | 'low';

/**
 * Probes WebGL2 renderer string to detect software rasterizers (SwiftShader/llvmpipe/WARP).
 * Frees probe context immediately so zero GPU handles leak.
 */
export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const texture = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return texture;
}

export function createGlowSpriteTexture(hexColor: string): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `${hexColor}ee`);
  grad.addColorStop(0.28, `${hexColor}88`);
  grad.addColorStop(0.65, `${hexColor}22`);
  grad.addColorStop(1, `${hexColor}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLabelSprite(text: string, accentHex = '#38bdf8'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const display = text.length > 26 ? `${text.slice(0, 24)}…` : text;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  const metrics = ctx.measureText(display);
  const w = Math.min(512, Math.max(96, Math.ceil(metrics.width + 28)));
  const h = 44;
  canvas.width = w;
  canvas.height = h;

  ctx.fillStyle = 'rgba(5, 9, 27, 0.86)';
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, 10);
  ctx.fill();

  ctx.strokeStyle = `${accentHex}cc`;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '600 21px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#f1f5f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 20;
  sprite.scale.set(w / 52, h / 52, 1);
  return sprite;
}

export function createStarfield(count = 420, radius = 140): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color('#38bdf8'),
    new THREE.Color('#818cf8'),
    new THREE.Color('#c084fc'),
    new THREE.Color('#e2e8f0'),
  ];
  for (let i = 0; i < count; i++) {
    const r = radius * (0.45 + Math.random() * 0.55);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi) * 0.85;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const col = palette[i % palette.length];
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.75,
    vertexColors: true,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

/**
 * Multi-part composite procedural cloud core citadel (7 distinct PBR sub-parts)
 * used as the hero center monument in the 3D Digital Twin.
 */
export function createCloudCoreGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cloudvault-core';

  // 1. Stepped octagonal pedestal base (grounded at y = -1.6)
  const baseGeo = new THREE.CylinderGeometry(3.4, 3.9, 0.7, 8);
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.82,
    roughness: 0.34,
  });
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.y = -2.2;
  group.add(base);

  // 2. Inner brushed titanium emitter collar
  const collarGeo = new THREE.CylinderGeometry(2.1, 2.5, 0.55, 16);
  const collarMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.9,
    roughness: 0.22,
  });
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = -1.65;
  group.add(collar);

  // 3. Glowing central energy crystal core
  const coreGeo = new THREE.IcosahedronGeometry(1.55, 1);
  const coreMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.85,
    metalness: 0.4,
    roughness: 0.18,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.name = 'core-crystal';
  group.add(core);

  // 4. Glass containment shell (sorted after core)
  const shellGeo = new THREE.SphereGeometry(2.25, 24, 24);
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: '#7dd3fc',
    metalness: 0.1,
    roughness: 0.08,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    clearcoat: 1.0,
  });
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.renderOrder = 5;
  group.add(shell);

  // 5. Primary tilted orbital data ring (electric cyan)
  const ring1Geo = new THREE.TorusGeometry(3.2, 0.09, 12, 48);
  const ring1Mat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.6,
    metalness: 0.85,
    roughness: 0.2,
  });
  const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
  ring1.name = 'ring-primary';
  ring1.rotation.x = Math.PI * 0.42;
  group.add(ring1);

  // 6. Counter-rotating violet intelligence ring
  const ring2Geo = new THREE.TorusGeometry(4.0, 0.07, 10, 48);
  const ring2Mat = new THREE.MeshStandardMaterial({
    color: '#a78bfa',
    emissive: '#7c3aed',
    emissiveIntensity: 0.55,
    metalness: 0.78,
    roughness: 0.26,
  });
  const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
  ring2.name = 'ring-secondary';
  ring2.rotation.y = Math.PI * 0.35;
  ring2.rotation.x = Math.PI * 0.2;
  group.add(ring2);

  // 7. Crown beacon halo
  const haloGeo = new THREE.TorusGeometry(1.15, 0.05, 8, 32);
  const haloMat = new THREE.MeshStandardMaterial({
    color: '#22d3ee',
    emissive: '#06b6d4',
    emissiveIntensity: 0.8,
    metalness: 0.6,
    roughness: 0.2,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 2.65;
  halo.rotation.x = Math.PI / 2;
  group.add(halo);

  return group;
}

export function createFloorGrid(size = 84, divisions = 28): THREE.Group {
  const g = new THREE.Group();
  const grid = new THREE.GridHelper(size, divisions, 0x1e40af, 0x0f172a);
  grid.position.y = -2.55;
  const mat = grid.material as THREE.Material;
  mat.transparent = true;
  mat.opacity = 0.55;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  g.add(grid);

  const ringGeo = new THREE.RingGeometry(4.2, 4.5, 48);
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -2.52;
  g.add(ring);
  return g;
}

export function disposeSceneTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const anyMat = m as unknown as Record<string, unknown>;
        if (anyMat.map && typeof (anyMat.map as THREE.Texture).dispose === 'function') {
          (anyMat.map as THREE.Texture).dispose();
        }
        m.dispose();
      }
    }
  });
}

/**
 * Software-WebGL safe pacing helper (avoids main-thread starvation on SwiftShader/llvmpipe).
 */
export function scheduleAfterDraw(
  renderer: THREE.WebGLRenderer,
  cb: () => void,
  registerTimer: (id: number) => void,
): void {
  try {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          registerTimer(window.setTimeout(poll, 6));
        } else {
          if (sync) gl.deleteSync(sync);
          registerTimer(window.setTimeout(cb, 80));
        }
      };
      registerTimer(window.setTimeout(poll, 6));
      return;
    }
  } catch {
    // Fallback to simple timeout below
  }
  registerTimer(window.setTimeout(cb, 80));
}
