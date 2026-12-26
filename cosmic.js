// Full-color animated ASCII rendering of the 17-second black hole video reference:
// - Decodes 40 zoom-stabilized, seamlessly looped RGB keyframes sampled directly from
//   the reference clip (72x104 grid, 6-6-6 bit per-cell source colors).
// - Interpolates per-cell RGB smoothly at 60 FPS with subtle plasma shimmer and stars.
// - Renders properly proportioned monospaced ASCII glyphs strictly locked to the scene grid.

import {
  COSMIC_COLS,
  COSMIC_ROWS,
  COSMIC_DURATION,
  COSMIC_ACTIVE_COUNT,
  COSMIC_ACTIVE_IDX,
  COSMIC_FRAMES
} from "./cosmic-data.js?v=4";

const GLYPHS = " .,:;-=+*#%@";
const STAR_GLYPHS = ["+", "*", ".", "o"];
const B64_LUT = new Uint8Array(128);
{
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < B64.length; i++) B64_LUT[B64.charCodeAt(i)] = i;
}

function hash(a, b) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

let decodedVideo = null;
function getDecodedVideo() {
  if (decodedVideo) return decodedVideo;
  const totalCells = COSMIC_COLS * COSMIC_ROWS;
  const frameCount = COSMIC_FRAMES.length;
  // Decode 6-cells-per-char active bitmap -> active index (-1 if dark inactive margin).
  const gridToAct = new Int32Array(totalCells).fill(-1);
  let actIdx = 0;
  for (let i = 0; i < totalCells; i += 6) {
    const bits = B64_LUT[COSMIC_ACTIVE_IDX.charCodeAt(i / 6)];
    for (let bit = 0; bit < 6 && i + bit < totalCells; bit++) {
      if ((bits >> bit) & 1) gridToAct[i + bit] = actIdx++;
    }
  }

  // Decode 6-bit RGB into contiguous 8-bit arrays per frame for fast zero-GC interpolation.
  const framesR = new Array(frameCount);
  const framesG = new Array(frameCount);
  const framesB = new Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const s = COSMIC_FRAMES[f];
    const rArr = new Uint8Array(COSMIC_ACTIVE_COUNT);
    const gArr = new Uint8Array(COSMIC_ACTIVE_COUNT);
    const bArr = new Uint8Array(COSMIC_ACTIVE_COUNT);
    for (let i = 0, j = 0; i < COSMIC_ACTIVE_COUNT; i++, j += 3) {
      const rq = B64_LUT[s.charCodeAt(j)];
      const gq = B64_LUT[s.charCodeAt(j + 1)];
      const bq = B64_LUT[s.charCodeAt(j + 2)];
      rArr[i] = (rq << 2) | (rq >> 4);
      gArr[i] = (gq << 2) | (gq >> 4);
      bArr[i] = (bq << 2) | (bq >> 4);
    }
    framesR[f] = rArr;
    framesG[f] = gArr;
    framesB[f] = bArr;
  }

  decodedVideo = { gridToAct, framesR, framesG, framesB, frameCount };
  return decodedVideo;
}

// Quantized hex string LUT for fast RGB formatting without high-rate string GC.
const HEX_BYTE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

let glowCache = null;
function getCosmicGlow() {
  if (glowCache) return glowCache;
  if (typeof document === "undefined" || typeof document.createElement !== "function") return null;

  const aura = document.createElement("canvas");
  aura.width = 256;
  aura.height = 256;
  const g = aura.getContext("2d");
  if (g) {
    const r = 128;
    const grad = g.createRadialGradient(r, r, r * 0.14, r, r, r);
    grad.addColorStop(0.00, "rgba(48, 8, 0, 0.10)");
    grad.addColorStop(0.30, "rgba(255, 198, 72, 0.15)");
    grad.addColorStop(0.58, "rgba(235, 78, 8, 0.08)");
    grad.addColorStop(1.00, "rgba(120, 14, 0, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  glowCache = { aura, bloom: document.createElement("canvas") };
  return glowCache;
}

function applyCosmicBloom(ctx, width, height, bloomCanvas, strength) {
  if (!bloomCanvas || strength <= 0.01) return;
  const bw = Math.max(120, Math.round(width / 4));
  const bh = Math.max(72, Math.round(height / 4));
  if (bloomCanvas.width !== bw || bloomCanvas.height !== bh) {
    bloomCanvas.width = bw;
    bloomCanvas.height = bh;
  }
  const bctx = bloomCanvas.getContext("2d");
  if (!bctx) return;
  bctx.save();
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.clearRect(0, 0, bw, bh);
  if ("filter" in bctx) bctx.filter = "blur(3px)";
  bctx.drawImage(ctx.canvas, 0, 0, bw, bh);
  bctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = strength;
  ctx.drawImage(bloomCanvas, 0, 0, width, height);
  ctx.restore();
}

export function drawCosmicScene(ctx, width, height, cell, pixel, settings, elapsed) {
  const vid = getDecodedVideo();
  const { gridToAct, framesR, framesG, framesB, frameCount } = vid;

  const sizeScale = settings.size / 1.25;
  const fadeAlpha = 1 - settings.fade * 0.20;
  const shimmerBoost = 0.88 + 0.26 * settings.shimmer;
  const sparkleRate = settings.sparkle;

  // Seamless periodic loop matched to the 17.1s video duration (cross-faded tail->head).
  const loopDur = COSMIC_DURATION * (frameCount / 48);
  const phase = (((elapsed % loopDur) + loopDur) % loopDur) / loopDur;
  const fFloat = phase * frameCount;
  const f0 = Math.floor(fFloat) % frameCount;
  const f1 = (f0 + 1) % frameCount;
  const fMix = fFloat - Math.floor(fFloat);

  const r0Arr = framesR[f0], g0Arr = framesG[f0], b0Arr = framesB[f0];
  const r1Arr = framesR[f1], g1Arr = framesG[f1], b1Arr = framesB[f1];

  // Scale relative to viewport diagonal and align along the bottom-left -> top-right corner diagonal.
  const bhAspect = COSMIC_COLS / COSMIC_ROWS;
  const diagLen = Math.hypot(width, height);
  const bhH = Math.min(diagLen * 0.74, Math.max(width, height) * 0.88) * sizeScale;
  const bhW = bhH * bhAspect;
  const cx = width * 0.50;
  const cy = height * 0.50;

  // Source disk sits ~1.15 rad (~65.9 deg) from horizontal; rotate clockwise to match screen diagonal.
  const diagAngle = Math.atan2(height, width);
  const rot = Math.max(0.05, 1.15 - diagAngle);
  const cosRot = Math.cos(rot);
  const sinRot = Math.sin(rot);
  const boundW = bhW * cosRot + bhH * sinRot;
  const boundH = bhW * sinRot + bhH * cosRot;

  const viewCols = Math.ceil(width / cell);
  const viewRows = Math.ceil(height / cell);

  // Subtle ambient warm halo behind the accretion rim.
  const glows = getCosmicGlow();
  if (glows?.aura) {
    const auraR = bhH * 0.52;
    ctx.save();
    ctx.globalAlpha = 0.72 * fadeAlpha;
    ctx.drawImage(glows.aura, cx - auraR, cy - auraR, auraR * 2, auraR * 2);
    ctx.restore();
  }

  const pad = Math.max(0.45, pixel * 0.65);
  const tileSize = Math.max(pad, cell - pad * 2);
  // Properly proportioned monospaced font size (~1.16 * cell gives ~0.69 * cell char width inside cell box, no squishing).
  const fontSize = Math.max(5, Math.round(cell * 1.16));
  ctx.font = `700 ${fontSize}px ui-monospace, Consolas, "Cascadia Mono", monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // 1. Subtle deep-space starfield across outer dark space (matching stars in the reference video).
  const starThresh = 0.992 - sparkleRate * 0.012;
  const halfInnerW = bhW * 0.44;
  const halfInnerH = bhH * 0.46;
  for (let row = 0; row < viewRows; row++) {
    const py = row * cell + cell * 0.5;
    const dy = py - cy;
    for (let col = 0; col < viewCols; col++) {
      const px = col * cell + cell * 0.5;
      const dx = px - cx;
      const ux = dx * cosRot + dy * sinRot;
      const uy = -dx * sinRot + dy * cosRot;
      if (Math.abs(ux) < halfInnerW && Math.abs(uy) < halfInnerH) continue;
      const s = hash(col, row);
      if (s <= starThresh) continue;
      const tw = 0.30 + 0.70 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * (1.4 + (s * 43 % 2.1)) + col * 0.7 + row * 1.3), 2.2);
      ctx.globalAlpha = tw * fadeAlpha * 0.85;
      ctx.fillStyle = s > 0.997 ? "#fff6e5" : (hash(col + 19, row + 7) > 0.65 ? "#ffd49e" : "#cfd9e8");
      const ch = STAR_GLYPHS[Math.floor(s * 991) % STAR_GLYPHS.length];
      ctx.fillText(ch, px, py);
    }
  }

  // 2. Render sampled full-color monospaced ASCII video black hole locked strictly to scene grid boxes.
  const cBegin = Math.max(0, Math.floor((cx - boundW * 0.5) / cell));
  const cEnd = Math.min(viewCols, Math.ceil((cx + boundW * 0.5) / cell));
  const rBegin = Math.max(0, Math.floor((cy - boundH * 0.5) / cell));
  const rEnd = Math.min(viewRows, Math.ceil((cy + boundH * 0.5) / cell));
  const invW = 1 / bhW;
  const invH = 1 / bhH;

  for (let row = rBegin; row < rEnd; row++) {
    const py = row * cell + cell * 0.5;
    const dy = py - cy;
    const tileY = row * cell + pad;

    for (let col = cBegin; col < cEnd; col++) {
      const px = col * cell + cell * 0.5;
      const dx = px - cx;
      // Rotate screen cell back into source video plane.
      const ux = dx * cosRot + dy * sinRot;
      const uy = -dx * sinRot + dy * cosRot;
      const fx = (ux * invW + 0.5) * COSMIC_COLS - 0.5;
      const fy = (uy * invH + 0.5) * COSMIC_ROWS - 0.5;
      if (fx < -0.5 || fx > COSMIC_COLS - 0.5 || fy < -0.5 || fy > COSMIC_ROWS - 0.5) continue;

      const sc0 = Math.max(0, Math.min(COSMIC_COLS - 1, Math.floor(fx)));
      const sc1 = Math.min(COSMIC_COLS - 1, sc0 + 1);
      const sr0 = Math.max(0, Math.min(COSMIC_ROWS - 1, Math.floor(fy)));
      const sr1 = Math.min(COSMIC_ROWS - 1, sr0 + 1);
      const wx = clamp01(fx - sc0);
      const wy = clamp01(fy - sr0);

      // Bilinear spatial lookup across active template indices so resizing stays ultra-smooth.
      const a00 = gridToAct[sr0 * COSMIC_COLS + sc0];
      const a10 = gridToAct[sr0 * COSMIC_COLS + sc1];
      const a01 = gridToAct[sr1 * COSMIC_COLS + sc0];
      const a11 = gridToAct[sr1 * COSMIC_COLS + sc1];
      if (a00 < 0 && a10 < 0 && a01 < 0 && a11 < 0) continue;

      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      let rVal = 0, gVal = 0, bVal = 0;
      const sample = (act, w) => {
        if (act < 0 || w <= 0) return;
        rVal += (r0Arr[act] + (r1Arr[act] - r0Arr[act]) * fMix) * w;
        gVal += (g0Arr[act] + (g1Arr[act] - g0Arr[act]) * fMix) * w;
        bVal += (b0Arr[act] + (b1Arr[act] - b0Arr[act]) * fMix) * w;
      };
      sample(a00, w00);
      sample(a10, w10);
      sample(a01, w01);
      sample(a11, w11);

      const maxCh = Math.max(rVal, gVal, bVal);
      if (maxCh < 11) continue;

      // Perceived luminance selects ASCII density glyph; subtle high-frequency ripple matches video shimmer.
      const lum = (0.299 * rVal + 0.587 * gVal + 0.114 * bVal) / 255;
      const seed = hash(col, row);
      const ripple = 1.0 + settings.shimmer * 0.12 * Math.sin(elapsed * 4.2 + seed * 18.0 + col * 0.35 - row * 0.45);
      const effLum = clamp01(Math.pow(lum, 1.08) * ripple * (0.92 + 0.16 * (settings.density / 1.05)));
      if (effLum < 0.035) continue;

      // Deepen low-luminance red-black shadow core slightly so dark center contrasts crisply with cream/yellow plasma.
      const contrastBoost = lum < 0.42 ? 0.62 + 0.38 * (lum / 0.42) : 1.0;
      const rr = clamp255(rVal * contrastBoost);
      const gg = clamp255(gVal * contrastBoost);
      const bb = clamp255(bVal * contrastBoost);
      const colorHex = "#" + HEX_BYTE[rr] + HEX_BYTE[gg] + HEX_BYTE[bb];

      const gIdx = Math.min(GLYPHS.length - 1, Math.max(1, Math.round(effLum * (GLYPHS.length - 1))));
      const ch = GLYPHS[gIdx];

      // Subtle source-colored glow fill inside bright plasma tiles, leaving dark space/shadow airy.
      if (effLum > 0.34) {
        ctx.globalAlpha = clamp01((effLum - 0.28) * 0.34 * fadeAlpha);
        ctx.fillStyle = colorHex;
        ctx.fillRect(col * cell + pad, tileY, tileSize, tileSize);
      }

      const glint = sparkleRate > 0.02 && Math.sin(elapsed * 5.0 + seed * 40.0) > 1.0 - sparkleRate * 0.22;
      ctx.globalAlpha = clamp01((0.40 + 0.60 * Math.pow(effLum, 0.72)) * fadeAlpha * shimmerBoost);
      ctx.fillStyle = glint && effLum > 0.72 ? "#fffaf0" : colorHex;
      ctx.fillText(ch, px, py);
    }
  }

  ctx.globalAlpha = 1;
  if (glows?.bloom) {
    applyCosmicBloom(ctx, width, height, glows.bloom, 0.26 + 0.16 * settings.shimmer);
  }
}
