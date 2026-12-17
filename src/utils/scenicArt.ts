/**
 * Procedural Scenic Wallpapers — ported faithfully from AntiGem's ThemeArt.kt & ThemeExtras.kt.
 * Renders all 18 original vector scenes onto Canvas 2D with deterministic seeds, responsive scaling,
 * optional gentle ambient animation & pointer/scroll parallax, and cached card thumbnails.
 */
import type { ScenicArtId } from './antigemThemes';

export interface ScenicRenderOpts {
  timeSec?: number;
  parallaxX?: number;
  parallaxY?: number;
  bgHex?: string;
}

type Rng = () => number;

function createRng(seed: number): Rng {
  let a = (seed | 0) + 0x6d2b79f5;
  return () => {
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
}

function rgba(hex: string, alpha = 1): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function glow(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, hex: string, alpha: number) {
  if (radius <= 0) return;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  g.addColorStop(0, rgba(hex, alpha));
  g.addColorStop(1, rgba(hex, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function starField(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dp: number,
  seed: number,
  top = 0,
  bottom = 1,
  every = 36,
  maxAlpha = 0.6,
  tints: readonly string[] = ['#FFFFFF', '#DCE4FF', '#FFF1D6'],
  t = 0,
) {
  const rnd = createRng(seed);
  const spanH = h * (bottom - top);
  const step = every * dp;
  const count = Math.max(20, Math.min(300, Math.floor((w * spanH) / (step * step))));
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = h * top + rnd() * spanH;
    const r = (0.5 + rnd() * rnd() * 1.2) * dp;
    const tint = tints[Math.floor(rnd() * tints.length)];
    const baseA = 0.15 + rnd() * (maxAlpha - 0.15);
    const phase = rnd() * Math.PI * 2;
    const twinkle = t > 0 ? 0.78 + 0.22 * Math.sin(t * 1.4 + phase) : 1;
    ctx.fillStyle = rgba(tint, baseA * twinkle);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function brightStars(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dp: number,
  seed: number,
  count: number,
  top = 0,
  bottom = 0.6,
  tint = '#DCE4FF',
  t = 0,
) {
  const rnd = createRng(seed);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = h * (top + rnd() * (bottom - top));
    const l = (4 + rnd() * 4) * dp;
    const pulse = t > 0 ? 0.8 + 0.2 * Math.sin(t * 1.8 + i * 1.7) : 1;
    glow(ctx, x, y, 9 * dp * pulse, tint, 0.28 * pulse);
    ctx.strokeStyle = rgba(tint, 0.35 * pulse);
    ctx.lineWidth = 0.8 * dp;
    ctx.beginPath();
    ctx.moveTo(x - l, y);
    ctx.lineTo(x + l, y);
    ctx.moveTo(x, y - l);
    ctx.lineTo(x, y + l);
    ctx.stroke();
    ctx.fillStyle = rgba('#FFFFFF', 0.8 * pulse);
    ctx.beginPath();
    ctx.arc(x, y, 1.4 * dp, 0, Math.PI * 2);
    ctx.fill();
  }
}

function rollingRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  base: number,
  amp: number,
  waves: number,
  phase: number,
  fill: string | CanvasGradient,
  px = 0,
) {
  const y0 = h * base;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, y0);
  for (let x = 0; x <= w + 6; x += 6) {
    const u = (x - px) / Math.max(1, w);
    const y = y0 + amp * (0.65 * Math.sin(u * waves * Math.PI * 2 + phase) + 0.35 * Math.sin(u * waves * 3.3 * Math.PI * 2 + phase * 1.7));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function jaggedRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dp: number,
  seed: number,
  base: number,
  minH: number,
  maxH: number,
  minW: number,
  maxW: number,
  fill: string | CanvasGradient,
  px = 0,
): Array<{ x: number; y: number }> {
  const rnd = createRng(seed);
  const y0 = h * base;
  const peaks: Array<{ x: number; y: number }> = [];
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, y0);
  let x = -20 * dp + px * 0.6;
  while (x < w + 20 * dp) {
    const segW = (minW + rnd() * (maxW - minW)) * dp;
    const peakX = x + segW * (0.4 + rnd() * 0.2);
    const peakY = y0 - (minH + rnd() * (maxH - minH)) * dp;
    const shoulderY = y0 - (y0 - peakY) * (0.45 + rnd() * 0.25);
    ctx.lineTo(x + (peakX - x) * 0.55, shoulderY);
    ctx.lineTo(peakX, peakY);
    peaks.push({ x: peakX, y: peakY });
    ctx.lineTo(x + segW, y0 - rnd() * 8 * dp);
    x += segW;
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  return peaks;
}

function drawPine(ctx: CanvasRenderingContext2D, footX: number, footY: number, treeH: number, color: string, snow?: string) {
  const w = treeH * 0.42;
  ctx.fillStyle = color;
  ctx.fillRect(footX - w * 0.06, footY - treeH * 0.14, w * 0.12, treeH * 0.14);
  for (let i = 0; i < 3; i++) {
    const tierBottom = footY - treeH * (0.12 + i * 0.24);
    const tierTop = tierBottom - treeH * 0.42;
    const half = w * (0.5 - i * 0.12);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(footX, tierTop);
    ctx.lineTo(footX + half, tierBottom);
    ctx.lineTo(footX - half, tierBottom);
    ctx.closePath();
    ctx.fill();
    if (snow) {
      ctx.fillStyle = snow;
      ctx.beginPath();
      ctx.moveTo(footX, tierTop);
      ctx.lineTo(footX + half * 0.38, tierTop + treeH * 0.16);
      ctx.lineTo(footX - half * 0.38, tierTop + treeH * 0.16);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, cx: number, cy: number, cw: number, alpha: number) {
  const ch = cw * 0.34;
  ctx.fillStyle = rgba('#D6E4F2', alpha);
  ctx.beginPath();
  ctx.ellipse(cx, cy + ch * 0.12, cw / 2, ch * 0.275, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgba('#FFFFFF', alpha);
  const puffs = [
    [cx - cw * 0.22, cy, ch * 0.55],
    [cx + cw * 0.02, cy - ch * 0.25, ch * 0.75],
    [cx + cw * 0.27, cy + ch * 0.02, ch * 0.5],
  ];
  for (const [px, py, pr] of puffs) {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(cx, cy + ch * 0.175, cw / 2, ch * 0.225, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLeaf(ctx: CanvasRenderingContext2D, cx: number, cy: number, len: number, color: string, turnDeg: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((turnDeg * Math.PI) / 180);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.quadraticCurveTo(len * 0.42, 0, 0, len / 2);
  ctx.quadraticCurveTo(-len * 0.42, 0, 0, -len / 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(0.6, len * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.42);
  ctx.lineTo(0, len * 0.48);
  ctx.stroke();
  ctx.restore();
}

function drawCrescentMoon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  cutDx: number,
  cutDy: number,
  cutR: number,
  moonColor: string,
  bgCutColor: string,
) {
  // Draw moon on small temp canvas or clip via evenodd path using quadratic crescent approximation
  ctx.save();
  ctx.fillStyle = moonColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = bgCutColor;
  ctx.beginPath();
  ctx.arc(cx + cutDx, cy + cutDy, cutR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function vGrad(ctx: CanvasRenderingContext2D, y0: number, y1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  return g;
}

/* ── Individual Scenic Renderers (18 AntiGem Scenes) ── */

export function renderScenicArt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  artId: ScenicArtId,
  opts: ScenicRenderOpts = {},
): void {
  const t = opts.timeSec ?? 0;
  const px = opts.parallaxX ?? 0;
  const py = opts.parallaxY ?? 0;
  const bgHex = opts.bgHex ?? '#0B1026';
  const dp = Math.max(0.42, w / 390);

  ctx.save();
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);

  switch (artId) {
    case 'starry_night': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.5, [[0, rgba('#050816', 0.25)], [1, 'rgba(5,8,22,0)']]);
      ctx.fillRect(0, 0, w, h * 0.5);
      const band = Math.min(w, h) * 0.32;
      ctx.save();
      ctx.translate(w / 2 + px * 0.3, h / 2 + py * 0.3);
      ctx.rotate((-32 * Math.PI) / 180);
      ctx.fillStyle = vGrad(ctx, -band, band, [[0, 'rgba(159,180,255,0)'], [0.5, 'rgba(159,180,255,0.11)'], [1, 'rgba(159,180,255,0)']]);
      ctx.fillRect(-w * 1.5, -band, w * 3, band * 2);
      ctx.restore();
      starField(ctx, w, h, dp, 11, 0, 1, 34, 0.63, ['#FFFFFF', '#DCE4FF', '#FFF1D6'], t);
      brightStars(ctx, w, h, dp, 12, 7, 0.05, 0.85, '#DCE4FF', t);
      const mcX = w * 0.80 + px * 0.6, mcY = h * 0.17 + py * 0.6, mr = 22 * dp;
      glow(ctx, mcX, mcY, mr * 3.2, '#FFE3A3', 0.18);
      drawCrescentMoon(ctx, mcX, mcY, mr, mr * 0.48, -mr * 0.22, mr * 0.92, rgba('#FFE3A3', 0.58), bgHex);
      break;
    }

    case 'nebula': {
      const pulse = t > 0 ? 0.9 + 0.1 * Math.sin(t * 0.7) : 1;
      glow(ctx, w * 0.88 + px * 0.3, h * 0.16, w * 0.75 * pulse, '#F472B6', 0.18);
      glow(ctx, w * 0.12 + px * 0.2, h * 0.30, w * 0.80 * pulse, '#A855F7', 0.15);
      glow(ctx, w * 0.75, h * 0.78, w * 0.65, '#22D3EE', 0.10);
      glow(ctx, w * 0.30, h * 0.92, w * 0.60, '#C084FC', 0.12);
      const rnd = createRng(41);
      const wisps = ['#F472B6', '#A855F7', '#60A5FA'];
      for (let i = 0; i < 22; i++) {
        glow(ctx, rnd() * w, rnd() * h, (40 + rnd() * 90) * dp, wisps[i % 3], 0.06);
      }
      starField(ctx, w, h, dp, 42, 0, 1, 30, 0.65, undefined, t);
      brightStars(ctx, w, h, dp, 43, 6, 0, 1, '#F5D0FE', t);
      const pcX = w * 0.17 + px * 0.8, pcY = h * 0.19 + py * 0.8, pr = 20 * dp;
      glow(ctx, pcX, pcY, pr * 2.6, '#C084FC', 0.14);
      const pg = ctx.createLinearGradient(pcX - pr, pcY - pr, pcX + pr, pcY + pr);
      pg.addColorStop(0, rgba('#B99AF5', 0.78));
      pg.addColorStop(1, rgba('#3B2A6B', 0.78));
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(pcX, pcY, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(pcX, pcY);
      ctx.rotate((-18 * Math.PI) / 180);
      ctx.strokeStyle = rgba('#E9D5FF', 0.45);
      ctx.lineWidth = 1.6 * dp;
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 1.9, pr * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'moonlit_lake': {
      starField(ctx, w, h, dp, 51, 0, 0.7, 46, 0.5, undefined, t);
      const mcX = w * 0.70 + px * 0.5, mcY = h * 0.16 + py * 0.5, mr = 26 * dp;
      glow(ctx, mcX, mcY, mr * 5, '#F5F1E1', 0.14);
      ctx.fillStyle = rgba('#F5F1E1', 0.72);
      ctx.beginPath();
      ctx.arc(mcX, mcY, mr, 0, Math.PI * 2);
      ctx.fill();
      const rnd = createRng(52);
      ctx.fillStyle = rgba('#B8B2A0', 0.22);
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(mcX + (rnd() - 0.5) * mr * 1.2, mcY + (rnd() - 0.5) * mr * 1.2, (2 + rnd() * 4) * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      const horizon = 0.70;
      rollingRidge(ctx, w, h, horizon - 0.05, 18 * dp, 1.6, 0.8, vGrad(ctx, h * (horizon - 0.1), h * horizon, [[0, '#1A2B47'], [1, '#13203A']]), px * 0.4);
      rollingRidge(ctx, w, h, horizon - 0.015, 12 * dp, 2.4, 2.2, vGrad(ctx, h * (horizon - 0.06), h * horizon, [[0, '#0E1830'], [1, '#0A1428']]), px * 0.7);
      const lakeTop = h * horizon;
      ctx.fillStyle = vGrad(ctx, lakeTop, h, [[0, '#0F1D33'], [1, '#0A1424']]);
      ctx.fillRect(0, lakeTop, w, h - lakeTop);
      let y = lakeTop + 5 * dp;
      let i = 0;
      while (y < h) {
        const spread = (8 + i * 3.2) * dp;
        const lw = (6 + rnd() * 18) * dp;
        const shimmer = t > 0 ? Math.sin(t * 1.5 + i * 0.9) * 3 * dp : 0;
        const lx = mcX + (rnd() - 0.5) * spread * 2 + shimmer;
        ctx.strokeStyle = rgba('#F5F1E1', Math.max(0.08, 0.45 - i * 0.018));
        ctx.lineWidth = 1.4 * dp;
        ctx.beginPath();
        ctx.moveTo(lx - lw / 2, y);
        ctx.lineTo(lx + lw / 2, y);
        ctx.stroke();
        y += (3 + rnd() * 3) * dp;
        i++;
      }
      break;
    }

    case 'ocean_dusk': {
      const g = ctx.createRadialGradient(w * 0.5, -h * 0.02, 0, w * 0.5, -h * 0.02, Math.max(w, h) * 0.6);
      g.addColorStop(0, rgba('#FF8A65', 0.2));
      g.addColorStop(0.5, rgba('#F472B6', 0.08));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const waves: Array<[number, string, number, number]> = [
        [0.68, rgba('#38BDF8', 0.11), 0, 0.35],
        [0.74, rgba('#14B8A6', 0.14), 1.3, 0.55],
        [0.80, rgba('#0EA5E9', 0.18), 2.4, 0.85],
      ];
      for (const [top, color, phase, par] of waves) {
        const y0 = h * top;
        const amp = 9 * dp;
        const len = w / 1.6;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, y0);
        for (let x = 0; x <= w + 6; x += 6) {
          ctx.lineTo(x, y0 + amp * Math.sin(((x - px * par) / len) * Math.PI * 2 + phase + t * (0.4 + par * 0.2)));
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      const rnd = createRng(5);
      for (let i = 0; i < 26; i++) {
        const sx = rnd() * w;
        const sy = h * (0.70 + rnd() * 0.16);
        const tw = t > 0 ? 0.6 + 0.4 * Math.sin(t * 2.2 + i) : 1;
        ctx.fillStyle = rgba('#FFE0C2', (0.1 + rnd() * 0.18) * tw);
        ctx.beginPath();
        ctx.arc(sx, sy, (0.6 + rnd()) * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'firefly_forest': {
      glow(ctx, w * 0.5, h * 1.02, w * 0.9, '#84CC16', 0.15);
      const tree = rgba('#050C08', 0.94);
      const rnd = createRng(61);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = side < 0 ? (4 + i * 22 + rnd() * 8) * dp + px * 0.4 : w - (4 + i * 22 + rnd() * 8) * dp + px * 0.4;
          const top = h * (0.05 + rnd() * 0.25);
          const trunkW = (5 + rnd() * 5) * dp;
          ctx.fillStyle = tree;
          ctx.fillRect(x - trunkW / 2, top, trunkW, h - top);
          for (let k = 0; k < 4; k++) {
            const cy = top + k * 34 * dp + rnd() * 12 * dp;
            const r = (18 + rnd() * 16) * dp;
            ctx.beginPath();
            ctx.arc(x + side * -r * 0.3 + (rnd() - 0.5) * 14 * dp, cy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      rollingRidge(ctx, w, h, 0.93, 10 * dp, 3.2, 0.4, vGrad(ctx, h * 0.9, h, [[0, rgba('#060E09', 0.95)], [1, '#040A06']]), px * 0.8);
      for (let i = 0; i < 46; i++) {
        const edge = rnd() < 0.6;
        const bx = edge ? (rnd() < 0.5 ? rnd() * w * 0.28 : w * (0.72 + rnd() * 0.28)) : rnd() * w;
        const by = h * Math.min(0.97, 0.15 + rnd() * Math.max(0.3, rnd()) * 0.85);
        const aBase = 0.25 + rnd() * 0.35;
        const driftX = t > 0 ? Math.sin(t * 0.8 + i * 1.3) * 6 * dp : 0;
        const driftY = t > 0 ? Math.cos(t * 0.6 + i * 1.9) * 5 * dp : 0;
        const pulse = t > 0 ? 0.55 + 0.45 * Math.sin(t * 2.1 + i * 2.3) : 1;
        const fx = bx + driftX + px * 0.5;
        const fy = by + driftY + py * 0.5;
        glow(ctx, fx, fy, (6 + rnd() * 6) * dp, '#D9F99D', aBase * 0.6 * pulse);
        ctx.fillStyle = rgba('#D9F99D', Math.min(1, (aBase + 0.2) * pulse));
        ctx.beginPath();
        ctx.arc(fx, fy, 1.3 * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'dune_night': {
      starField(ctx, w, h, dp, 71, 0, 0.70, 32, 0.6, ['#FFFFFF', '#FFF1D6', '#FFE4C4'], t);
      brightStars(ctx, w, h, dp, 72, 4, 0.05, 0.5, '#FFF1D6', t);
      const mcX = w * 0.20 + px * 0.4, mcY = h * 0.15 + py * 0.4, mr = 18 * dp;
      glow(ctx, mcX, mcY, mr * 3.5, '#FFE3A3', 0.16);
      drawCrescentMoon(ctx, mcX, mcY, mr, -mr * 0.45, -mr * 0.2, mr * 0.92, rgba('#FFE3A3', 0.62), bgHex);
      ctx.fillStyle = vGrad(ctx, h * 0.52, h * 0.72, [[0, 'rgba(245,185,113,0)'], [1, rgba('#F5B971', 0.12)]]);
      ctx.fillRect(0, h * 0.52, w, h * 0.20);
      const dunes: Array<[number, string, string, number]> = [
        [0.70, '#3A2A44', '#2A1F35', 0.3],
        [0.76, '#5A3B3E', '#3B2630', 0.6],
        [0.82, '#7A4E38', '#4A2E26', 0.9],
      ];
      dunes.forEach(([base, light, dark, par], idx) => {
        rollingRidge(ctx, w, h, base, (14 - idx * 2) * dp, 1.2 + idx * 0.5, 0.6 + idx * 1.9,
          vGrad(ctx, h * (base - 0.03), h, [[0, rgba(light, 0.75)], [1, rgba(dark, 0.9)]]), px * par);
      });
      break;
    }

    case 'neon_skyline': {
      starField(ctx, w, h, dp, 81, 0, 0.6, 44, 0.5, undefined, t);
      const horizon = h * 0.80;
      ctx.fillStyle = vGrad(ctx, h * 0.55, horizon, [[0, 'rgba(0,0,0,0)'], [0.6, rgba('#F472B6', 0.20)], [1, rgba('#22D3EE', 0.16)]]);
      ctx.fillRect(0, h * 0.55, w, horizon - h * 0.55);
      const scX = w * 0.5 + px * 0.3, scY = horizon - 18 * dp, sr = 62 * dp;
      glow(ctx, scX, scY, sr * 2.2, '#FB923C', 0.16);
      ctx.save();
      ctx.globalAlpha = 0.44;
      ctx.fillStyle = vGrad(ctx, scY - sr, scY + sr, [[0, '#FDBA74'], [1, '#F472B6']]);
      ctx.beginPath();
      ctx.arc(scX, scY, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = bgHex;
      let sy = scY + sr * 0.05;
      let gap = 2 * dp;
      while (sy < scY + sr) {
        ctx.fillRect(scX - sr, sy, sr * 2, gap);
        sy += gap + 6 * dp;
        gap += 1.2 * dp;
      }
      const rnd = createRng(82);
      const building = rgba('#07050F', 0.97);
      const lights = ['#FDE68A', '#67E8F9', '#F9A8D4'];
      let bx = -6 * dp;
      let bi = 0;
      while (bx < w + 6 * dp) {
        const bw = (18 + rnd() * 26) * dp;
        const bTop = horizon - (16 + rnd() * 78) * dp;
        ctx.fillStyle = building;
        ctx.fillRect(bx + px * 0.6, bTop, bw - 2 * dp, h - bTop);
        if (rnd() < 0.25) {
          const ax = bx + bw / 2 + px * 0.6;
          ctx.strokeStyle = building;
          ctx.lineWidth = 1.5 * dp;
          ctx.beginPath();
          ctx.moveTo(ax, bTop);
          ctx.lineTo(ax, bTop - 14 * dp);
          ctx.stroke();
          const blink = t > 0 ? 0.45 + 0.55 * Math.abs(Math.sin(t * 2 + bi)) : 0.8;
          ctx.fillStyle = rgba('#F43F5E', blink);
          ctx.beginPath();
          ctx.arc(ax, bTop - 14 * dp, 1.6 * dp, 0, Math.PI * 2);
          ctx.fill();
        }
        for (let wy = bTop + 5 * dp; wy < h - 4 * dp; wy += 8 * dp) {
          for (let wx = bx + 4 * dp; wx < bx + bw - 7 * dp; wx += 6 * dp) {
            if (rnd() < 0.22) {
              const lc = lights[Math.floor(rnd() * lights.length)];
              const tw = t > 0 ? 0.75 + 0.25 * Math.sin(t * 1.3 + wx + wy) : 1;
              ctx.fillStyle = rgba(lc, (0.35 + rnd() * 0.3) * tw);
              ctx.fillRect(wx + px * 0.6, wy, 2.5 * dp, 3.5 * dp);
            }
          }
        }
        bx += bw;
        bi++;
      }
      break;
    }

    case 'deep_sea': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.5, [[0, rgba('#2DD4BF', 0.18)], [1, 'rgba(0,0,0,0)']]);
      ctx.fillRect(0, 0, w, h * 0.5);
      const rnd = createRng(91);
      for (let i = 0; i < 6; i++) {
        const rx = w * (0.05 + rnd() * 0.9) + px * 0.2;
        const topW = (10 + rnd() * 20) * dp;
        const len = h * (0.45 + rnd() * 0.3);
        const lean = (rnd() - 0.3) * w * 0.25 + Math.sin(t * 0.4 + i) * 8 * dp;
        ctx.fillStyle = vGrad(ctx, 0, len, [[0, rgba('#CFFAFE', 0.12)], [1, 'rgba(207,250,254,0)']]);
        ctx.beginPath();
        ctx.moveTo(rx - topW / 2, 0);
        ctx.lineTo(rx + topW / 2, 0);
        ctx.lineTo(rx + lean + topW * 2.2, len);
        ctx.lineTo(rx + lean - topW * 0.6, len);
        ctx.closePath();
        ctx.fill();
      }
      for (let i = 0; i < 34; i++) {
        const bx = rnd() * w + Math.sin(t * 1.1 + i) * 3 * dp;
        const byRaw = rnd() * h;
        const by = t > 0 ? ((byRaw - t * 14 * dp) % h + h) % h : byRaw;
        const br = (1.5 + rnd() * rnd() * 5) * dp;
        const ba = 0.18 + rnd() * 0.2;
        ctx.strokeStyle = rgba('#CFFAFE', ba);
        ctx.lineWidth = dp;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = rgba('#FFFFFF', ba);
        ctx.beginPath();
        ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = vGrad(ctx, h * 0.88, h, [[0, 'rgba(0,0,0,0)'], [1, rgba('#103A3A', 0.25)]]);
      ctx.fillRect(0, h * 0.88, w, h * 0.12);
      const kelpCols = ['#14532D', '#166534', '#0F766E'];
      for (const side of [0, 1]) {
        for (let k = 0; k < 5; k++) {
          const x0 = side === 0 ? (6 + rnd() * 70) * dp : w - (6 + rnd() * 70) * dp;
          const kh = h * (0.18 + rnd() * 0.22);
          const sway = (8 + rnd() * 10) * dp;
          ctx.strokeStyle = rgba(kelpCols[Math.floor(rnd() * kelpCols.length)], 0.62);
          ctx.lineWidth = (3 + rnd() * 3) * dp;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x0, h);
          for (let s = 0; s <= 1; s += 0.05) {
            ctx.lineTo(x0 + sway * Math.sin(s * 3 * Math.PI + side * 2 + t * 0.9), h - kh * s);
          }
          ctx.stroke();
        }
      }
      break;
    }

    case 'ember_peaks': {
      glow(ctx, w * 0.3, 0, w * 0.7, '#57534E', 0.10);
      starField(ctx, w, h, dp, 101, 0, 0.45, 60, 0.4, ['#FFE4C4', '#FFFFFF'], t);
      const pulse = t > 0 ? 0.9 + 0.1 * Math.sin(t * 1.4) : 1;
      glow(ctx, w * 0.5, h * 0.86, w * 0.95 * pulse, '#F97316', 0.26);
      glow(ctx, w * 0.62, h * 0.80, w * 0.45 * pulse, '#F43F5E', 0.20);
      jaggedRidge(ctx, w, h, dp, 102, 0.80, 40, 110, 70, 130, vGrad(ctx, h * 0.62, h, [[0, rgba('#1A0F0C', 0.9)], [1, rgba('#0A0605', 0.95)]]), px * 0.4);
      const front = jaggedRidge(ctx, w, h, dp, 103, 0.88, 18, 60, 50, 100, vGrad(ctx, h * 0.78, h, [[0, rgba('#0D0806', 0.95)], [1, '#070403']]), px * 0.8);
      if (front.length > 0) {
        const peak = front.reduce((best, p) => (p.y < best.y ? p : best), front[0]);
        const rndL = createRng(104);
        ctx.beginPath();
        ctx.moveTo(peak.x, peak.y + 2 * dp);
        let ly = peak.y, lx = peak.x;
        while (ly < h) {
          ly += 10 * dp;
          lx += (rndL() - 0.4) * 8 * dp;
          ctx.lineTo(lx, ly);
        }
        ctx.strokeStyle = rgba('#FB923C', 0.22);
        ctx.lineWidth = 6 * dp;
        ctx.stroke();
        ctx.strokeStyle = rgba('#FDBA74', 0.55);
        ctx.lineWidth = 1.8 * dp;
        ctx.stroke();
      }
      const rndE = createRng(105);
      const embers = ['#FB923C', '#FDBA74', '#F43F5E'];
      for (let i = 0; i < 48; i++) {
        const ex = rndE() * w + Math.sin(t * 1.1 + i) * 4 * dp;
        const eyBase = h * (1 - rndE() * rndE() * 0.85);
        const ey = t > 0 ? ((eyBase - t * 18 * dp) % h + h) % h : eyBase;
        const col = embers[Math.floor(rndE() * embers.length)];
        const a = 0.25 + rndE() * 0.4;
        glow(ctx, ex, ey, 4 * dp, col, a * 0.5);
        ctx.fillStyle = rgba(col, a);
        ctx.beginPath();
        ctx.arc(ex, ey, (0.8 + rndE()) * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'winter_night': {
      const mcX = w * 0.22 + px * 0.3, mcY = h * 0.15 + py * 0.3;
      glow(ctx, mcX, mcY, 80 * dp, '#E0F2FE', 0.14);
      ctx.fillStyle = rgba('#F1F5F9', 0.55);
      ctx.beginPath();
      ctx.arc(mcX, mcY, 16 * dp, 0, Math.PI * 2);
      ctx.fill();
      starField(ctx, w, h, dp, 111, 0, 0.5, 56, 0.4, undefined, t);
      rollingRidge(ctx, w, h, 0.73, 20 * dp, 0.9, 2.6, vGrad(ctx, h * 0.69, h, [[0, rgba('#E0ECFA', 0.19)], [1, rgba('#E0ECFA', 0.10)]]), px * 0.4);
      rollingRidge(ctx, w, h, 0.80, 14 * dp, 1.3, 0.7, vGrad(ctx, h * 0.76, h, [[0, rgba('#E8F0FA', 0.28)], [1, rgba('#E8F0FA', 0.18)]]), px * 0.7);
      const rnd = createRng(112);
      const pineColor = rgba('#06101C', 0.90);
      const snowCap = rgba('#F1F5F9', 0.70);
      for (let i = 0; i < 7; i++) {
        const left = i % 2 === 0;
        const tx = (left ? (8 + rnd() * 110) * dp : w - (8 + rnd() * 110) * dp) + px * 0.7;
        const foot = h * (0.78 + rnd() * 0.05);
        drawPine(ctx, tx, foot, (36 + rnd() * 34) * dp, pineColor, snowCap);
      }
      const cx = w * 0.66 + px * 0.8, cy = h * 0.79, cw = 30 * dp, ch = 20 * dp;
      ctx.fillStyle = rgba('#0A1220', 0.94);
      ctx.fillRect(cx - cw / 2, cy - ch, cw, ch);
      ctx.fillStyle = rgba('#E8F0FA', 0.85);
      ctx.beginPath();
      ctx.moveTo(cx - cw * 0.62, cy - ch);
      ctx.lineTo(cx, cy - ch - 15 * dp);
      ctx.lineTo(cx + cw * 0.62, cy - ch);
      ctx.closePath();
      ctx.fill();
      const flicker = t > 0 ? 0.92 + 0.08 * Math.sin(t * 3.1) : 1;
      glow(ctx, cx + cw * 0.18, cy - ch * 0.5, 18 * dp * flicker, '#FBBF24', 0.33 * flicker);
      ctx.fillStyle = rgba('#FCD34D', 0.88 * flicker);
      ctx.fillRect(cx + cw * 0.08, cy - ch * 0.68, 7 * dp, 6 * dp);
      for (let i = 0; i < 130; i++) {
        const sx = (rnd() * w + Math.sin(t * 0.7 + i) * 6 * dp + w) % w;
        const syRaw = rnd() * h;
        const sy = t > 0 ? (syRaw + t * 22 * dp) % h : syRaw;
        const sr = (0.7 + rnd() * rnd() * 2) * dp;
        ctx.fillStyle = rgba('#FFFFFF', 0.12 + rnd() * 0.35);
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'twilight_peaks': {
      starField(ctx, w, h, dp, 121, 0, 0.5, 50, 0.5, undefined, t);
      const vx = w * 0.14 + px * 0.3, vy = h * 0.64;
      glow(ctx, vx, vy, 14 * dp, '#FFF1D6', 0.33);
      ctx.fillStyle = rgba('#FFFFFF', 0.85);
      ctx.beginPath();
      ctx.arc(vx, vy, 2 * dp, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = vGrad(ctx, h * 0.45, h * 0.80, [[0, 'rgba(0,0,0,0)'], [0.55, rgba('#F9A8D4', 0.14)], [1, rgba('#FDBA74', 0.22)]]);
      ctx.fillRect(0, h * 0.45, w, h * 0.35);
      jaggedRidge(ctx, w, h, dp, 122, 0.76, 50, 120, 80, 150, vGrad(ctx, h * 0.6, h, [[0, rgba('#3B2F63', 0.7)], [1, rgba('#2A2150', 0.8)]]), px * 0.3);
      jaggedRidge(ctx, w, h, dp, 123, 0.84, 30, 80, 60, 120, vGrad(ctx, h * 0.7, h, [[0, rgba('#2A2150', 0.88)], [1, rgba('#1E183D', 0.92)]]), px * 0.6);
      jaggedRidge(ctx, w, h, dp, 124, 0.91, 16, 46, 40, 90, vGrad(ctx, h * 0.82, h, [[0, rgba('#19142F', 0.95)], [1, '#120F24']]), px * 0.9);
      break;
    }

    case 'mountain_mist': {
      const sunX = w * 0.76 + px * 0.3, sunY = h * 0.22 + py * 0.3;
      glow(ctx, sunX, sunY, 90 * dp, '#FFD89A', 0.25);
      ctx.fillStyle = rgba('#FFE2B0', 0.45);
      ctx.beginPath();
      ctx.arc(sunX, sunY, 26 * dp, 0, Math.PI * 2);
      ctx.fill();
      const ridges: Array<[number, string, number, number, number]> = [
        [0.64, '#9FB3C8', 0.22, 21, 0.3],
        [0.72, '#7F97B0', 0.26, 22, 0.6],
        [0.80, '#5E7A96', 0.30, 23, 0.9],
      ];
      for (const [top, col, alpha, seed, par] of ridges) {
        jaggedRidge(ctx, w, h, dp, seed, top, 18, 64, 50, 120, rgba(col, alpha), px * par);
        const baseY = h * top;
        ctx.fillStyle = vGrad(ctx, baseY - 40 * dp, baseY + 30 * dp, [[0, 'rgba(244,247,250,0)'], [0.5, rgba('#F4F7FA', 0.2)], [1, 'rgba(244,247,250,0)']]);
        ctx.fillRect(0, baseY - 40 * dp, w, 70 * dp);
      }
      break;
    }

    case 'sunny_sky': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.45, [[0, rgba('#CFE6FA', 0.60)], [1, 'rgba(207,230,250,0)']]);
      ctx.fillRect(0, 0, w, h * 0.45);
      const sunX = w * 0.80 + px * 0.3, sunY = h * 0.19 + py * 0.3;
      const sunPulse = t > 0 ? 0.95 + 0.05 * Math.sin(t * 0.9) : 1;
      glow(ctx, sunX, sunY, 110 * dp * sunPulse, '#FFE3A3', 0.34);
      ctx.fillStyle = rgba('#FFE8B5', 0.85);
      ctx.beginPath();
      ctx.arc(sunX, sunY, 24 * dp, 0, Math.PI * 2);
      ctx.fill();
      const drift = (speed: number) => (t > 0 ? Math.sin(t * speed) * 10 * dp : 0);
      drawCloud(ctx, w * 0.28 + drift(0.18) + px * 0.4, h * 0.18, 130 * dp, 0.95);
      drawCloud(ctx, w * 0.66 - drift(0.14) + px * 0.6, h * 0.27, 96 * dp, 0.85);
      drawCloud(ctx, w * 0.12 + drift(0.22) + px * 0.3, h * 0.34, 70 * dp, 0.70);
      drawCloud(ctx, w * 0.80 + drift(0.16) + px * 0.5, h * 0.74, 120 * dp, 0.90);
      drawCloud(ctx, w * 0.25 - drift(0.12) + px * 0.7, h * 0.80, 150 * dp, 0.95);
      ctx.fillStyle = vGrad(ctx, h * 0.7, h, [[0, 'rgba(220,235,250,0)'], [1, rgba('#DCEBFA', 0.4)]]);
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
      break;
    }

    case 'green_meadow': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.4, [[0, rgba('#D6ECFA', 0.5)], [1, 'rgba(214,236,250,0)']]);
      ctx.fillRect(0, 0, w, h * 0.4);
      glow(ctx, w * 0.2, h * 0.1, 90 * dp, '#FFE3A3', 0.27);
      const drift = t > 0 ? Math.sin(t * 0.18) * 8 * dp : 0;
      drawCloud(ctx, w * 0.62 + drift + px * 0.3, h * 0.17, 100 * dp, 0.90);
      drawCloud(ctx, w * 0.18 - drift + px * 0.2, h * 0.26, 70 * dp, 0.75);
      rollingRidge(ctx, w, h, 0.66, 16 * dp, 1.1, 0.4, vGrad(ctx, h * 0.62, h, [[0, rgba('#D3E7C4', 0.8)], [1, rgba('#C4DEB2', 0.8)]]), px * 0.3);
      const treeX = w * 0.72 + px * 0.5, treeY = h * 0.665;
      ctx.fillStyle = rgba('#8A6E4B', 0.7);
      ctx.fillRect(treeX - 2 * dp, treeY - 22 * dp, 4 * dp, 22 * dp);
      ctx.fillStyle = rgba('#7DB56A', 0.85);
      ctx.beginPath();
      ctx.arc(treeX, treeY - 30 * dp, 15 * dp, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba('#8CC27A', 0.85);
      ctx.beginPath();
      ctx.arc(treeX - 9 * dp, treeY - 24 * dp, 11 * dp, 0, Math.PI * 2);
      ctx.fill();
      rollingRidge(ctx, w, h, 0.73, 14 * dp, 1.6, 2.1, vGrad(ctx, h * 0.69, h, [[0, rgba('#B8D9A4', 0.85)], [1, rgba('#A8CF92', 0.85)]]), px * 0.6);
      rollingRidge(ctx, w, h, 0.80, 12 * dp, 2.1, 4.0, vGrad(ctx, h * 0.76, h, [[0, rgba('#9CCB84', 0.9)], [1, rgba('#8BBF72', 0.9)]]), px * 0.9);
      const rnd = createRng(201);
      const flowers = ['#FFFFFF', '#FFE08A', '#F7B2D0', '#C9B6F2'];
      for (let i = 0; i < 60; i++) {
        const fx = rnd() * w + px * 0.9;
        const fy = h * (0.76 + rnd() * 0.10);
        ctx.fillStyle = rgba(flowers[Math.floor(rnd() * flowers.length)], 0.9);
        ctx.beginPath();
        ctx.arc(fx, fy, (1.2 + rnd() * 1.3) * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'seaside': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.45, [[0, rgba('#D3ECF6', 0.5)], [1, 'rgba(211,236,246,0)']]);
      ctx.fillRect(0, 0, w, h * 0.45);
      const sunX = w * 0.78 + px * 0.3, sunY = h * 0.14;
      glow(ctx, sunX, sunY, 90 * dp, '#FFE3A3', 0.27);
      ctx.fillStyle = rgba('#FFEBC2', 0.8);
      ctx.beginPath();
      ctx.arc(sunX, sunY, 20 * dp, 0, Math.PI * 2);
      ctx.fill();
      const rnd = createRng(301);
      ctx.strokeStyle = rgba('#5B7385', 0.55);
      ctx.lineWidth = 1.4 * dp;
      for (let i = 0; i < 5; i++) {
        const gx = w * (0.12 + rnd() * 0.6) + (t > 0 ? Math.sin(t * 0.5 + i) * 6 * dp : 0);
        const gy = h * (0.10 + rnd() * 0.18);
        const gw = (6 + rnd() * 5) * dp;
        ctx.beginPath();
        ctx.moveTo(gx - gw, gy);
        ctx.quadraticCurveTo(gx - gw * 0.5, gy - gw * 0.6, gx, gy);
        ctx.quadraticCurveTo(gx + gw * 0.5, gy - gw * 0.6, gx + gw, gy);
        ctx.stroke();
      }
      const seaTop = h * 0.68;
      ctx.fillStyle = vGrad(ctx, seaTop, h * 0.80, [[0, rgba('#BFE6EE', 0.7)], [1, rgba('#92D2E0', 0.8)]]);
      ctx.fillRect(0, seaTop, w, h * 0.12);
      for (let k = 0; k < 5; k++) {
        const wy = seaTop + (4 + k * 9) * dp;
        ctx.strokeStyle = rgba('#FFFFFF', 0.45 - k * 0.05);
        ctx.lineWidth = 1.2 * dp;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) {
          const y = wy + 2 * dp * Math.sin(x / (22 * dp) + k * 1.3 + t * 0.9);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      rollingRidge(ctx, w, h, 0.79, 6 * dp, 2.5, 1.0 + t * 0.25, vGrad(ctx, h * 0.77, h, [[0, rgba('#F5E6CA', 0.9)], [1, rgba('#EBD5AE', 0.9)]]), px * 0.8);
      const foamY = h * 0.79;
      ctx.strokeStyle = rgba('#FFFFFF', 0.85);
      ctx.lineWidth = 2.5 * dp;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const u = x / Math.max(1, w);
        const y = foamY + 6 * dp * (0.65 * Math.sin(u * 2.5 * Math.PI * 2 + 1.0 + t * 0.25) + 0.35 * Math.sin(u * 2.5 * 3.3 * Math.PI * 2 + 1.7));
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }

    case 'desert_dawn': {
      ctx.fillStyle = vGrad(ctx, h * 0.40, h * 0.72, [[0, 'rgba(251,211,176,0)'], [0.6, rgba('#FBD3B0', 0.4)], [1, rgba('#FBD3B0', 0.2)]]);
      ctx.fillRect(0, h * 0.40, w, h * 0.32);
      const sunX = w * 0.64 + px * 0.3, sunY = h * 0.64;
      glow(ctx, sunX, sunY, 140 * dp, '#FFD9A8', 0.34);
      ctx.fillStyle = rgba('#FFD9A8', 0.75);
      ctx.beginPath();
      ctx.arc(sunX, sunY, 42 * dp, 0, Math.PI * 2);
      ctx.fill();
      const rnd = createRng(401);
      ctx.strokeStyle = rgba('#8C6A52', 0.5);
      ctx.lineWidth = 1.3 * dp;
      for (let i = 0; i < 4; i++) {
        const bx = w * (0.15 + rnd() * 0.4) + (t > 0 ? Math.sin(t * 0.4 + i) * 5 * dp : 0);
        const by = h * (0.18 + rnd() * 0.12);
        const bw = (5 + rnd() * 4) * dp;
        ctx.beginPath();
        ctx.moveTo(bx - bw, by);
        ctx.quadraticCurveTo(bx - bw * 0.5, by - bw * 0.6, bx, by);
        ctx.quadraticCurveTo(bx + bw * 0.5, by - bw * 0.6, bx + bw, by);
        ctx.stroke();
      }
      const dunes: Array<[number, string, number, number]> = [
        [0.68, '#F3DABA', 0.5, 0.3],
        [0.74, '#EDC79A', 2.2, 0.6],
        [0.80, '#E2B07C', 3.7, 0.9],
      ];
      dunes.forEach(([base, col, phase, par], idx) => {
        rollingRidge(ctx, w, h, base, (13 - idx * 2) * dp, 1.1 + idx * 0.4, phase,
          vGrad(ctx, h * (base - 0.03), h, [[0, rgba(col, 0.9)], [1, rgba(col, 0.95)]]), px * par);
      });
      break;
    }

    case 'lavender_fields': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.45, [[0, rgba('#F6DCEB', 0.4)], [1, 'rgba(246,220,235,0)']]);
      ctx.fillRect(0, 0, w, h * 0.45);
      glow(ctx, w * 0.25, h * 0.58, 120 * dp, '#FFE3C4', 0.27);
      drawCloud(ctx, w * 0.70 + (t > 0 ? Math.sin(t * 0.15) * 8 * dp : 0) + px * 0.3, h * 0.18, 100 * dp, 0.8);
      rollingRidge(ctx, w, h, 0.63, 10 * dp, 1.2, 1.1, vGrad(ctx, h * 0.6, h, [[0, rgba('#D9CDEB', 0.6)], [1, rgba('#CFC1E6', 0.6)]]), px * 0.3);
      const horizon = h * 0.665;
      ctx.fillStyle = vGrad(ctx, horizon, h, [[0, rgba('#D7E6C8', 0.8)], [1, rgba('#C5DBB2', 0.8)]]);
      ctx.fillRect(0, horizon, w, h - horizon);
      const vpX = w * 0.5 + px * 0.4;
      const bottom = h * 0.86;
      const rows = 11;
      for (let i = 0; i < rows; i++) {
        const x0 = -w * 0.6 + i * ((w * 2.2) / (rows - 1)) + px * 0.8;
        const half = w * 0.07;
        ctx.fillStyle = vGrad(ctx, horizon, bottom, [[0, rgba('#C4A8EC', 0.5)], [1, rgba('#A584DB', 0.9)]]);
        ctx.beginPath();
        ctx.moveTo(vpX + (x0 - vpX) * 0.02, horizon + 1);
        ctx.lineTo(x0 - half, bottom);
        ctx.lineTo(x0 + half, bottom);
        ctx.closePath();
        ctx.fill();
      }
      const rnd = createRng(501);
      for (let i = 0; i < 70; i++) {
        const s = 0.55 + rnd() * 0.45;
        const rowI = Math.floor(rnd() * rows);
        const x0 = -w * 0.6 + rowI * ((w * 2.2) / (rows - 1)) + px * 0.8;
        const fx = vpX + (x0 - vpX) * s + (rnd() - 0.5) * w * 0.12 * s;
        const fy = horizon + (bottom - horizon) * s;
        ctx.fillStyle = rgba('#9B72D6', 0.7);
        ctx.beginPath();
        ctx.arc(fx, fy, (1 + s * 1.6) * dp, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'autumn_leaves': {
      ctx.fillStyle = vGrad(ctx, 0, h * 0.4, [[0, rgba('#FCE3C8', 0.33)], [1, 'rgba(252,227,200,0)']]);
      ctx.fillRect(0, 0, w, h * 0.4);
      const cols = ['#E07A3A', '#D1492E', '#E9A93B', '#B8572E'];
      ctx.strokeStyle = rgba('#7A5638', 0.75);
      ctx.lineWidth = 3 * dp;
      ctx.beginPath();
      ctx.moveTo(-6 * dp, h * 0.15);
      ctx.quadraticCurveTo(w * 0.25, h * 0.18, w * 0.48, h * 0.14);
      ctx.stroke();
      const rnd = createRng(601);
      for (let i = 0; i < 14; i++) {
        const s = rnd();
        const lx = w * 0.48 * s;
        const ly = h * (0.15 + 0.03 * Math.sin(s * Math.PI)) + (rnd() - 0.3) * 18 * dp;
        drawLeaf(ctx, lx, ly, (13 + rnd() * 8) * dp, rgba(cols[Math.floor(rnd() * cols.length)], 0.75), rnd() * 360);
      }
      for (let i = 0; i < 22; i++) {
        const side = rnd() < 0.65;
        const bx = side ? (rnd() < 0.5 ? rnd() * w * 0.22 : w * (0.78 + rnd() * 0.22)) : rnd() * w;
        const byBase = h * (0.20 + rnd() * 0.55);
        const driftX = t > 0 ? Math.sin(t * 0.9 + i) * 7 * dp : 0;
        const driftY = t > 0 ? ((byBase + t * 10 * dp) % (h * 0.75)) : byBase;
        drawLeaf(ctx, bx + driftX, driftY, (9 + rnd() * 7) * dp, rgba(cols[Math.floor(rnd() * cols.length)], 0.45 + rnd() * 0.2), rnd() * 360 + t * 18);
      }
      rollingRidge(ctx, w, h, 0.72, 14 * dp, 1.3, 0.9, vGrad(ctx, h * 0.68, h, [[0, rgba('#F0C9A0', 0.6)], [1, rgba('#E8B88A', 0.6)]]), px * 0.4);
      rollingRidge(ctx, w, h, 0.79, 12 * dp, 1.9, 2.7, vGrad(ctx, h * 0.76, h, [[0, rgba('#E3A877', 0.8)], [1, rgba('#D99560', 0.8)]]), px * 0.8);
      for (let i = 0; i < 30; i++) {
        drawLeaf(ctx, rnd() * w + px * 0.8, h * (0.80 + rnd() * 0.06), (6 + rnd() * 4) * dp, rgba(cols[Math.floor(rnd() * cols.length)], 0.7), rnd() * 360);
      }
      break;
    }
  }

  ctx.restore();
}

/* ── Cached Preview Thumbnail Generator (Card Art Cache) ── */
const cardDataUrlCache = new Map<string, string>();
const MAX_CACHE = 48;

export function renderScenicCardDataUrl(artId: ScenicArtId, bgHex: string, width = 320, height = 168): string {
  const key = `${artId}|${bgHex}|${width}x${height}`;
  const hit = cardDataUrlCache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    // Render at phone aspect ratio scaled down to card width so the full scene fits naturally
    const phoneW = 390;
    const scale = width / phoneW;
    ctx.save();
    ctx.scale(scale, scale);
    renderScenicArt(ctx, phoneW, Math.round(height / scale), artId, { bgHex });
    ctx.restore();
    const url = canvas.toDataURL('image/png');
    if (cardDataUrlCache.size >= MAX_CACHE) {
      const firstKey = cardDataUrlCache.keys().next().value;
      if (firstKey) cardDataUrlCache.delete(firstKey);
    }
    cardDataUrlCache.set(key, url);
    return url;
  } catch {
    return '';
  }
}
