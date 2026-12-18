/**
 * Procedural textures: nothing is downloaded, every surface is painted on a canvas when the game
 * starts. Each texture comes as a colour map plus a grey height map (used as a bump map, so mortar
 * lines, panel seams and wood grain catch the light).
 */
import * as THREE from 'three';

export interface TexSet { map: any; bump: any }
export type TextureKind = 'floor' | 'concrete' | 'brick' | 'steel' | 'teal' | 'sand' | 'crate';

/** A tiny deterministic random generator, so the paint job is the same on every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const SIZE = 256;

function pair(): { c: CanvasRenderingContext2D; h: CanvasRenderingContext2D; cc: HTMLCanvasElement; hc: HTMLCanvasElement } {
  const cc = document.createElement('canvas'); cc.width = cc.height = SIZE;
  const hc = document.createElement('canvas'); hc.width = hc.height = SIZE;
  const c = cc.getContext('2d')!, h = hc.getContext('2d')!;
  h.fillStyle = '#808080'; h.fillRect(0, 0, SIZE, SIZE);
  return { c, h, cc, hc };
}

const hex = (r: number, g: number, b: number) => `rgb(${r | 0},${g | 0},${b | 0})`;

/** Speckle: thousands of tiny light and dark dots. */
function speckle(c: CanvasRenderingContext2D, r: () => number, amount: number, strength: number): void {
  for (let i = 0; i < amount; i++) {
    const x = r() * SIZE, y = r() * SIZE, s = 0.6 + r() * 1.6;
    const l = r() < 0.5;
    c.fillStyle = l ? `rgba(255,255,255,${strength * r()})` : `rgba(0,0,0,${strength * r()})`;
    c.fillRect(x, y, s, s);
  }
}

/** Soft dirty blotches. */
function blotches(c: CanvasRenderingContext2D, r: () => number, n: number, alpha: number): void {
  for (let i = 0; i < n; i++) {
    const x = r() * SIZE, y = r() * SIZE, rad = 20 + r() * 60;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.6;
    g.addColorStop(0, dark ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha * 0.7})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    // Wrap around the edges so the texture still tiles.
    for (const ox of [-SIZE, 0, SIZE]) for (const oy of [-SIZE, 0, SIZE]) c.fillRect(x - rad + ox, y - rad + oy, rad * 2, rad * 2);
  }
}

function paint(kind: TextureKind): { cc: HTMLCanvasElement; hc: HTMLCanvasElement } {
  const { c, h, cc, hc } = pair();
  const r = rng(kind.length * 977 + kind.charCodeAt(0) * 31);
  switch (kind) {
    case 'floor': {
      // Concrete slabs, 64 px each, each a little different.
      for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
        const v = 122 + r() * 24;
        c.fillStyle = hex(v, v + 2, v + 5); c.fillRect(tx * 64, ty * 64, 64, 64);
      }
      blotches(c, r, 26, 0.16);
      speckle(c, r, 5200, 0.22);
      c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 3;
      h.strokeStyle = '#000'; h.lineWidth = 4;
      for (let i = 0; i <= 4; i++) {
        c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, SIZE); c.stroke();
        c.beginPath(); c.moveTo(0, i * 64); c.lineTo(SIZE, i * 64); c.stroke();
        h.beginPath(); h.moveTo(i * 64, 0); h.lineTo(i * 64, SIZE); h.stroke();
        h.beginPath(); h.moveTo(0, i * 64); h.lineTo(SIZE, i * 64); h.stroke();
      }
      // Painted lane lines.
      c.fillStyle = 'rgba(235,200,70,.5)';
      c.fillRect(0, 126, SIZE, 4);
      break;
    }
    case 'concrete': {
      c.fillStyle = hex(168, 170, 172); c.fillRect(0, 0, SIZE, SIZE);
      blotches(c, r, 30, 0.2);
      speckle(c, r, 6000, 0.25);
      // Poured panels with a seam and tie holes.
      for (let i = 0; i < 2; i++) {
        c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(0, i * 128, SIZE, 3);
        h.fillStyle = '#000'; h.fillRect(0, i * 128, SIZE, 4);
        c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(0, i * 128 + 3, SIZE, 2);
      }
      for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) {
        const px = x * 64 + 32, py = y * 128 + 64;
        c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(px, py, 3, 0, 7); c.fill();
        h.fillStyle = '#222'; h.beginPath(); h.arc(px, py, 3.5, 0, 7); h.fill();
      }
      break;
    }
    case 'brick': {
      c.fillStyle = hex(196, 186, 170); c.fillRect(0, 0, SIZE, SIZE); // mortar
      h.fillStyle = '#101010'; h.fillRect(0, 0, SIZE, SIZE);
      const bw = 64, bh = 32;
      for (let row = 0; row < SIZE / bh; row++) {
        const off = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < SIZE / bw + 1; col++) {
          const x = col * bw + off + 2, y = row * bh + 2;
          const v = r();
          c.fillStyle = hex(150 + v * 50, 84 + v * 30, 62 + v * 22);
          c.fillRect(x, y, bw - 4, bh - 4);
          h.fillStyle = `rgb(${170 + r() * 50},${170 + r() * 50},${170 + r() * 50})`;
          h.fillRect(x, y, bw - 4, bh - 4);
        }
      }
      blotches(c, r, 22, 0.22);
      speckle(c, r, 4200, 0.22);
      break;
    }
    case 'steel': {
      c.fillStyle = hex(108, 122, 142); c.fillRect(0, 0, SIZE, SIZE);
      blotches(c, r, 20, 0.2);
      speckle(c, r, 2600, 0.14);
      // Corrugated ribs.
      for (let i = 0; i < SIZE; i += 16) {
        c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(i, 0, 5, SIZE);
        c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(i + 8, 0, 5, SIZE);
        h.fillStyle = '#c8c8c8'; h.fillRect(i, 0, 8, SIZE);
        h.fillStyle = '#303030'; h.fillRect(i + 8, 0, 8, SIZE);
      }
      // Hazard stripe along the bottom.
      c.save(); c.beginPath(); c.rect(0, SIZE - 30, SIZE, 18); c.clip();
      c.fillStyle = '#d9a91b'; c.fillRect(0, SIZE - 30, SIZE, 18);
      c.fillStyle = '#16181c';
      for (let x = -40; x < SIZE + 40; x += 28) { c.beginPath(); c.moveTo(x, SIZE - 12); c.lineTo(x + 14, SIZE - 12); c.lineTo(x + 32, SIZE - 30); c.lineTo(x + 18, SIZE - 30); c.fill(); }
      c.restore();
      for (let x = 8; x < SIZE; x += 32) {
        c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(x, 8, 2.4, 0, 7); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(x - .6, 7.4, 1.2, 0, 7); c.fill();
      }
      break;
    }
    case 'teal': {
      c.fillStyle = hex(70, 168, 178); c.fillRect(0, 0, SIZE, SIZE);
      blotches(c, r, 20, 0.2);
      speckle(c, r, 3000, 0.16);
      // Four painted panels with bevelled edges and rivets.
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
        const px = x * 128, py = y * 128;
        c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 4; c.strokeRect(px + 2, py + 2, 124, 124);
        c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 2; c.strokeRect(px + 6, py + 6, 116, 116);
        h.strokeStyle = '#000'; h.lineWidth = 5; h.strokeRect(px + 2, py + 2, 124, 124);
        for (const [rx, ry] of [[14, 14], [114, 14], [14, 114], [114, 114]]) {
          c.fillStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.arc(px + rx, py + ry, 3, 0, 7); c.fill();
          h.fillStyle = '#e0e0e0'; h.beginPath(); h.arc(px + rx, py + ry, 3, 0, 7); h.fill();
        }
      }
      // A bright stripe.
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(0, 60, SIZE, 6);
      break;
    }
    case 'sand': {
      c.fillStyle = hex(196, 168, 108); c.fillRect(0, 0, SIZE, SIZE);
      blotches(c, r, 34, 0.2);
      speckle(c, r, 7000, 0.3);
      for (let i = 0; i < 2; i++) { c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(0, i * 128, SIZE, 3); h.fillStyle = '#000'; h.fillRect(0, i * 128, SIZE, 4); }
      c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(64, 0, 3, 128); c.fillRect(192, 128, 3, 128);
      h.fillStyle = '#000'; h.fillRect(64, 0, 4, 128); h.fillRect(192, 128, 4, 128);
      break;
    }
    case 'crate': {
      // Five vertical planks, a frame and a diagonal brace.
      for (let i = 0; i < 5; i++) {
        const v = r();
        c.fillStyle = hex(150 + v * 30, 108 + v * 22, 62 + v * 14);
        c.fillRect(i * 51.2, 0, 52, SIZE);
        for (let g = 0; g < 26; g++) {
          const gx = i * 51.2 + r() * 50;
          c.strokeStyle = `rgba(60,34,10,${0.15 + r() * 0.25})`; c.lineWidth = 1;
          c.beginPath(); c.moveTo(gx, 0); c.bezierCurveTo(gx + 3, 80, gx - 3, 170, gx + 1, SIZE); c.stroke();
          h.strokeStyle = `rgba(0,0,0,.3)`; h.beginPath(); h.moveTo(gx, 0); h.bezierCurveTo(gx + 3, 80, gx - 3, 170, gx + 1, SIZE); h.stroke();
        }
        c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(i * 51.2, 0, 2.5, SIZE);
        h.fillStyle = '#000'; h.fillRect(i * 51.2, 0, 3, SIZE);
      }
      c.fillStyle = hex(116, 80, 42);
      const f = 26;
      c.fillRect(0, 0, SIZE, f); c.fillRect(0, SIZE - f, SIZE, f); c.fillRect(0, 0, f, SIZE); c.fillRect(SIZE - f, 0, f, SIZE);
      h.fillStyle = '#b0b0b0';
      h.fillRect(0, 0, SIZE, f); h.fillRect(0, SIZE - f, SIZE, f); h.fillRect(0, 0, f, SIZE); h.fillRect(SIZE - f, 0, f, SIZE);
      c.save(); c.translate(SIZE / 2, SIZE / 2); c.rotate(Math.PI / 4);
      c.fillStyle = hex(124, 86, 46); c.fillRect(-170, -13, 340, 26);
      h.save(); h.translate(SIZE / 2, SIZE / 2); h.rotate(Math.PI / 4); h.fillStyle = '#b0b0b0'; h.fillRect(-170, -13, 340, 26); h.restore();
      c.restore();
      c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 3; c.strokeRect(1.5, 1.5, SIZE - 3, SIZE - 3);
      speckle(c, r, 1800, 0.18);
      // Nails.
      for (const [nx, ny] of [[13, 13], [243, 13], [13, 243], [243, 243]]) {
        c.fillStyle = '#2b2b2b'; c.beginPath(); c.arc(nx, ny, 3, 0, 7); c.fill();
      }
      break;
    }
  }
  return { cc, hc };
}

const cache = new Map<TextureKind, TexSet>();

/** The texture pair for a surface, painted once. `repeatU/V` are how many times it tiles over the surface's UV range (1 UV unit = 1 tile). */
export function getTextures(kind: TextureKind, anisotropy: number): TexSet {
  let t = cache.get(kind);
  if (t) return t;
  const { cc, hc } = paint(kind);
  const map = new THREE.CanvasTexture(cc);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(hc);
  for (const tex of [map, bump]) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = anisotropy;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  t = { map, bump };
  cache.set(kind, t);
  return t;
}

/** A soft round sprite (flashes, smoke, sparks). */
export function softDot(): any {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A muzzle-flash star. */
export function flashStar(): any {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.translate(64, 64);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.25, 'rgba(255,214,120,.85)'); g.addColorStop(1, 'rgba(255,120,20,0)');
  x.fillStyle = g;
  for (let i = 0; i < 6; i++) {
    x.rotate(Math.PI / 3);
    x.beginPath(); x.moveTo(0, -5); x.lineTo(60, 0); x.lineTo(0, 5); x.closePath(); x.fill();
  }
  x.beginPath(); x.arc(0, 0, 26, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A bullet hole with a scorched ring, for walls. */
export function bulletHole(): any {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,.95)'); g.addColorStop(0.22, 'rgba(10,10,10,.9)'); g.addColorStop(0.45, 'rgba(25,22,20,.55)'); g.addColorStop(1, 'rgba(25,22,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const r = rng(5);
  x.strokeStyle = 'rgba(0,0,0,.5)'; x.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, l = 10 + r() * 16;
    x.beginPath(); x.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6); x.lineTo(32 + Math.cos(a) * l, 32 + Math.sin(a) * l); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
