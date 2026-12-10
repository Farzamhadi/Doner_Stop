import * as THREE from 'three';
import { AudioMode, SpinPhysicsMode } from '../engine/sequencerMath';

/**
 * Generates a fine procedural injection-molded matte plastic micro-grain bump texture.
 */
export function createMattePlasticBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Deterministic LCG for crisp zero-flicker micro pebble grain
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(118 + (rand() - 0.5) * 34);
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates anisotropic brushed stainless-steel bump/roughness map.
 */
export function createBrushedSteelTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  let seed = 4201;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let y = 0; y < size; y++) {
    const shade = Math.floor(108 + rand() * 44);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, size, 1);
    // Subtle micro-scratches
    if (rand() > 0.65) {
      const s2 = Math.floor(90 + rand() * 80);
      ctx.fillStyle = `rgba(${s2},${s2},${s2},0.45)`;
      const startX = rand() * size;
      ctx.fillRect(startX, y, 25 + rand() * 80, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates warm architectural studio concrete tabletop texture matching reference photo.
 */
export function createConcreteFloorTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  cctx.fillStyle = '#c4beb3';
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 98765;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Soft cloudy concrete mottling
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 72;
    const warm = rand() > 0.5;
    const alpha = 0.025 + rand() * 0.04;
    const grad = cctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, warm ? `rgba(218,212,200,${alpha})` : `rgba(148,141,130,${alpha})`);
    grad.addColorStop(1, 'rgba(196,190,179,0)');
    cctx.fillStyle = grad;
    cctx.beginPath();
    cctx.arc(x, y, r, 0, Math.PI * 2);
    cctx.fill();

    const bAlpha = 0.05 + rand() * 0.06;
    const bGrad = bctx.createRadialGradient(x, y, 0, x, y, r * 0.7);
    bGrad.addColorStop(0, warm ? `rgba(155,155,155,${bAlpha})` : `rgba(98,98,98,${bAlpha})`);
    bGrad.addColorStop(1, 'rgba(128,128,128,0)');
    bctx.fillStyle = bGrad;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
    bctx.fill();
  }

  // Fine mineral specks
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const dark = rand() > 0.45;
    cctx.fillStyle = dark ? 'rgba(120,114,104,0.12)' : 'rgba(232,228,220,0.12)';
    cctx.fillRect(x, y, 1.5, 1.5);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 5);

  return { map, bumpMap };
}

/**
 * Generates crisp soft radial contact shadow texture placed beneath the base chassis.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.12,
    size * 0.5,
    size * 0.5,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(26, 23, 19, 0.56)');
  grad.addColorStop(0.5, 'rgba(26, 23, 19, 0.28)');
  grad.addColorStop(0.82, 'rgba(26, 23, 19, 0.06)');
  grad.addColorStop(1, 'rgba(26, 23, 19, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates clean minimalist front-face hardware trim artwork (no text)
 * matching Dieter Rams industrial aesthetic.
 */
export function createFrontPanelDecalTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 480;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Subtle recessed border frame
  ctx.strokeStyle = 'rgba(42, 39, 34, 0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(20, 18, w - 40, h - 36, 18);
  ctx.stroke();

  // Audio jack section hairline bracket (bottom-right, no text)
  ctx.strokeStyle = '#3f3b34';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(604, 344);
  ctx.lineTo(604, 332);
  ctx.lineTo(796, 332);
  ctx.lineTo(796, 344);
  ctx.stroke();

  // Minimalist headphone icon above 3rd right jack
  ctx.strokeStyle = '#322f2a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(872, 336, 13, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#322f2a';
  ctx.fillRect(856, 334, 6, 14);
  ctx.fillRect(882, 334, 6, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates clean minimalist top-deck framing & playhead alignment chevron (no text).
 */
export function createTopDeckDecalTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Subtle inset architectural deck frame line
  ctx.strokeStyle = 'rgba(42, 39, 34, 0.14)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(36, 36, size - 72, size - 72, 34);
  ctx.stroke();

  // Front Playhead 0° Alignment Chevron at center-front (0, +1.12)
  ctx.fillStyle = '#d93829';
  ctx.beginPath();
  ctx.moveTo(512, 956);
  ctx.lineTo(494, 984);
  ctx.lineTo(530, 984);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface OledDrawState {
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  activePlayheadCount: number;
  isRecording: boolean;
  recordRemaining: number;
  meterLevels: number[];
  ringSpeedRatios: number[];
}

/**
 * Draws the live 3D recessed OLED screen texture on the top deck.
 */
export function drawOledCanvas(ctx: CanvasRenderingContext2D, state: OledDrawState): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  // Deep obsidian OLED background
  ctx.fillStyle = '#070a0d';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal pixel scanlines for authentic OLED micro-matrix texture
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  if (state.isRecording) {
    // Live 10.0s Recording Countdown View
    ctx.fillStyle = '#ff4438';
    ctx.beginPath();
    ctx.arc(34, 34, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 24px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#ff6b61';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REC', 54, 35);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#d8f3ff';
    ctx.font = '600 22px "IBM Plex Mono", monospace';
    ctx.fillText(state.audioMode === 1 ? 'DRUMS' : 'D MIN', w - 20, 35);

    // Big crisp live countdown
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 60px "IBM Plex Mono", monospace';
    ctx.fillText(`${state.recordRemaining.toFixed(1)}s`, w * 0.5, 106);

    // Progress bar across bottom
    const progress = Math.max(0, Math.min(1, 1 - state.recordRemaining / 10));
    ctx.fillStyle = '#1b242c';
    ctx.fillRect(22, h - 28, w - 44, 10);
    ctx.fillStyle = '#ff4438';
    ctx.fillRect(22, h - 28, (w - 44) * progress, 10);
    return;
  }

  // Standard Sequencer Telemetry View
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // Top status row
  ctx.font = '600 20px "IBM Plex Mono", monospace';
  ctx.fillStyle = state.isPlaying ? '#4bf2cf' : '#8598a8';
  ctx.fillText(state.isPlaying ? '▶ RUN' : '■ STOP', 18, 16);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cdeaff';
  ctx.fillText(state.audioMode === 1 ? 'M1:DRUM' : 'M2:DMIN', w - 18, 16);

  // Subtle hairline rule
  ctx.fillStyle = 'rgba(145, 195, 225, 0.22)';
  ctx.fillRect(18, 46, w - 36, 2);

  // Main BPM readout
  ctx.textAlign = 'left';
  ctx.font = '700 48px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#eef8ff';
  ctx.fillText(`${Math.round(state.bpm)}`, 18, 58);

  ctx.font = '500 17px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#7ba2ba';
  ctx.fillText('BPM', 118, 66);
  ctx.fillStyle = '#a7d6f2';
  ctx.fillText(`${state.activePlayheadCount}x HD`, 118, 88);

  // Right-side 8-bar audio spectrum meter
  const barX = 216;
  const barW = 10;
  const barGap = 4;
  const maxBarH = 48;
  for (let i = 0; i < 8; i++) {
    const level = state.meterLevels[i] ?? 0.08;
    const bh = Math.max(4, Math.round(level * maxBarH));
    ctx.fillStyle = level > 0.72 ? '#ff6b2b' : '#43e0ff';
    ctx.fillRect(barX + i * (barW + barGap), 110 - bh, barW, bh);
  }

  // Bottom 5 ring spin ratio readout
  ctx.fillStyle = 'rgba(145, 195, 225, 0.16)';
  ctx.fillRect(18, 124, w - 36, 2);

  const ringColors = ['#2ee6c5', '#ffb84d', '#38bdf8', '#e855d8', '#ff6b2b'];
  ctx.font = '600 16px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  for (let i = 0; i < 5; i++) {
    const ratio = state.ringSpeedRatios[i] ?? 1.0;
    const x = 18 + i * 62;
    ctx.fillStyle = ringColors[i];
    ctx.fillRect(x, 136, 8, 16);
    ctx.fillStyle = '#d3e5f2';
    const txt = Math.abs(ratio) < 0.05 ? '0.0' : `${ratio.toFixed(1)}`;
    ctx.fillText(txt, x + 13, 136);
  }
}
