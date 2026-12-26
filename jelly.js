import { jellyArt } from "./jelly-art.js?v=14";
import { updateJellyMotion } from "./jelly-motion.js?v=14";

const glyphs = "o+8%Sx:.";
const templates = new Map();
let bloomCanvas = null;
let bloomCtx = null;

function applyTentacleBloom(ctx, width, height, intensity) {
  if (typeof document === "undefined" || !ctx.canvas || intensity <= 0.01) return;
  const bw = Math.max(64, Math.round(width / 5));
  const bh = Math.max(48, Math.round(height / 5));
  if (!bloomCanvas) {
    bloomCanvas = document.createElement("canvas");
    bloomCtx = bloomCanvas.getContext("2d");
  }
  if (!bloomCtx) return;
  if (bloomCanvas.width !== bw || bloomCanvas.height !== bh) {
    bloomCanvas.width = bw;
    bloomCanvas.height = bh;
  }
  bloomCtx.save();
  bloomCtx.setTransform(1, 0, 0, 1, 0, 0);
  bloomCtx.clearRect(0, 0, bw, bh);
  if ("filter" in bloomCtx) bloomCtx.filter = "blur(3.2px)";
  bloomCtx.drawImage(ctx.canvas, 0, 0, bw, bh);
  bloomCtx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = Math.min(0.55, intensity);
  ctx.drawImage(bloomCanvas, 0, 0, width, height);
  ctx.restore();
}

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function hexLuminance(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function getJellyTemplates() {
  for (const variant of Object.keys(jellyArt)) buildTemplate(variant);
  return Object.fromEntries(templates);
}

function buildTemplate(variant) {
  if (templates.has(variant)) return templates.get(variant);
  const art = jellyArt[variant];
  const { centerX, rimY, bellHalfW, bellHeight, tailLength, oralHalfW, strandRim, strands, strandRows, palette, rows, width, height } = art;
  const lumas = palette.map(hexLuminance);

  // Dense lookup grid for exact inverse-mapped bell dome rendering (zero speckle/overwrite).
  const codeGrid = new Int8Array(width * height).fill(-1);
  const grainGrid = new Float32Array(width * height);
  const thinGrid = new Uint8Array(width * height);

  const occupied = (r, c) => {
    const ch = rows[r]?.[c];
    return Boolean(ch && ch !== " ");
  };

  for (let r = 0; r < height; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === " ") continue;
      const idx = parseInt(ch, 32);
      if (Number.isNaN(idx) || idx < 0 || idx >= palette.length) continue;
      const key = r * width + c;
      codeGrid[key] = idx;
      grainGrid[key] = hash(c + 5, r + 11);
      const n =
        (occupied(r - 1, c) ? 1 : 0) +
        (occupied(r + 1, c) ? 1 : 0) +
        (occupied(r, c - 1) ? 1 : 0) +
        (occupied(r, c + 1) ? 1 : 0);
      if (n <= 2) thinGrid[key] = 1;
    }
  }

  // Group every pixel below strandRim into its OWN independent strand list!
  const oralCells = [];
  const filamentCells = [];
  for (let r = strandRim; r < height; r++) {
    const sRow = strandRows[r - strandRim] || "";
    for (let c = 0; c < sRow.length; c++) {
      const sch = sRow[c];
      if (sch === " ") continue;
      const sid = parseInt(sch, 10);
      const key = r * width + c;
      const idx = codeGrid[key];
      if (idx < 0 || Number.isNaN(sid) || sid < 0 || sid >= strands.length) continue;
      const meta = strands[sid];
      const across = c - centerX;
      const localAcross = across - meta.rootAcross;
      const sU = Math.max(0, Math.min(1, (r - strandRim) / Math.max(1, meta.length)));
      const cell = {
        r,
        c,
        sid,
        localAcross,
        sU,
        idx,
        luma: lumas[idx],
        thin: thinGrid[key] === 1,
        grain: grainGrid[key]
      };
      if (meta.kind === "oral") oralCells.push(cell);
      else filamentCells.push(cell);
    }
  }

  const entry = {
    variant,
    glow: art.glow,
    width,
    height,
    centerX,
    rimY,
    bellHalfW,
    bellHeight,
    tailLength,
    oralHalfW,
    strandRim,
    strands,
    palette,
    lumas,
    codeGrid,
    grainGrid,
    thinGrid,
    oralCells,
    filamentCells,
    normScale: 1 / Math.max(height, 1)
  };
  templates.set(variant, entry);
  return entry;
}

function sampleBellCell(tpl, ax, ay) {
  const c0 = Math.round(ax);
  const r0 = Math.round(ay);
  if (c0 < 0 || c0 >= tpl.width || r0 < 0 || r0 >= tpl.height) return -1;
  return tpl.codeGrid[r0 * tpl.width + c0];
}

export function drawJellyScene(ctx, width, height, cell, pixel, settings, sim, seconds, ui, debug = false) {
  const tplMap = getJellyTemplates();
  updateJellyMotion(sim, tplMap, width, height, settings, seconds, ui);
  const time = sim.time;

  // 1. Twinkling bioluminescent sparkling dots, glowing plankton motes, and delicate 4-point stars.
  // Drawn before applyTentacleBloom() so every sparkle picks up a soft natural deep-sea halo.
  const sparkleBoost = 0.85 + settings.sparkle * 1.6;
  const starColors = ["#eef9ff", "#9fe3ff", "#c6d2ff", "#88d8f8", "#e2d4ff"];
  const dustCount = Math.min(130, Math.max(55, Math.round(width * height / 11500)));
  for (let i = 0; i < dustCount; i++) {
    const h1 = hash(i + 1, 13), h2 = hash(i + 7, 17), h3 = hash(i + 19, 23);
    const driftX = (2.2 + 3.0 * h3) * time + Math.sin(time * (0.28 + 0.25 * h1) + i) * 14;
    const driftY = -(2.4 + 4.4 * h2) * time;
    const sx = ((h1 * width + driftX) % width + width) % width;
    const sy = ((h2 * height + driftY) % height + height) % height;

    // Gentle twinkle wave (some steady, some blinking softly like deep-sea bioluminescence).
    const twinkleFreq = 0.75 + 1.9 * hash(i + 3, 41);
    const twinkleRaw = 0.5 + 0.5 * Math.sin(time * twinkleFreq + i * 2.37);
    const twinkle = Math.pow(twinkleRaw, h3 > 0.65 ? 2.4 : 1.15);
    const baseA = (0.16 + 0.62 * twinkle) * Math.min(1.25, sparkleBoost);
    // Keep text area lightly softer so greeting stays effortless to read.
    const inUi = ui && Math.hypot((sx - ui.x) / (ui.rx * 0.92), (sy - ui.y) / (ui.ry * 0.82)) < 1;
    const alpha = Math.min(1, baseA * (inUi ? 0.52 : 1));
    if (alpha <= 0.04) continue;

    const color = starColors[i % starColors.length];
    const isStar = i % 9 === 0;
    const isOrb = !isStar && i % 4 === 0;

    if (isStar) {
      // Delicate 4-point star glint tapering to razor-thin points with a crisp bright center.
      const arm = (3.4 + 3.8 * hash(i + 11, 53)) * (0.7 + 0.45 * twinkle);
      const mid = arm * 0.22;
      ctx.globalAlpha = Math.min(1, alpha * 1.05);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx + mid, sy - mid);
      ctx.lineTo(sx + arm, sy);
      ctx.lineTo(sx + mid, sy + mid);
      ctx.lineTo(sx, sy + arm);
      ctx.lineTo(sx - mid, sy + mid);
      ctx.lineTo(sx - arm, sy);
      ctx.lineTo(sx - mid, sy - mid);
      ctx.closePath();
      ctx.fill();

      // Pinpoint white-hot core
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = Math.min(1, alpha * 1.15);
      ctx.fillRect(sx - 0.8, sy - 0.8, 1.6, 1.6);
    } else if (isOrb) {
      // Soft glowing medium plankton dot
      const r = 1.15 + 0.95 * hash(i + 5, 29);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 3.4);
      const aHex = Math.round(Math.min(220, alpha * 185)).toString(16).padStart(2, "0");
      g.addColorStop(0, "#ffffff" + aHex);
      g.addColorStop(0.35, color + Math.round(parseInt(aHex, 16) * 0.55).toString(16).padStart(2, "0"));
      g.addColorStop(1, color + "00");
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(sx - r * 3.4, sy - r * 3.4, r * 6.8, r * 6.8);

      ctx.globalAlpha = Math.min(1, alpha * 1.1);
      ctx.fillStyle = "#f4fbff";
      ctx.beginPath();
      ctx.arc(sx, sy, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Crisp tiny shimmering dust mote
      const r = 0.65 + 0.75 * hash(i + 2, 37);
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  const stride = Math.ceil(width / cell) + 4;
  const gridMap = new Map();

  // 2. Dissipating vortex ring wakes pushed backward from the bell margin on each contraction stroke.
  for (const v of sim.vortices) {
    const age = time - v.born;
    const life = age / 3.4;
    if (life <= 0 || life >= 1) continue;
    const fade = v.alpha * Math.sin(Math.PI * Math.min(1, age * 2.2)) * (1 - life);
    const driftBack = age * v.radius * 0.58;
    const rx = v.radius * (0.85 + 0.72 * life);
    const nx = -v.sin;
    const ny = v.cos;
    const steps = Math.max(7, Math.ceil(rx * 1.4 / cell));
    for (let s = 0; s <= steps; s++) {
      const a = -0.95 + (1.9 * s) / steps;
      const along = -driftBack - Math.cos(a) * rx * 0.22;
      const across = Math.sin(a) * rx;
      const wx = v.x + v.cos * along + nx * across;
      const wy = v.y + v.sin * along + ny * across;
      const col = Math.floor(wx / cell);
      const row = Math.floor(wy / cell);
      if (col < 0 || row < 0 || col * cell >= width || row * cell >= height) continue;
      const key = row * stride + col;
      if (!gridMap.has(key)) {
        gridMap.set(key, {
          col,
          row,
          color: "#8ed3f2",
          glyph: s % 3 === 0 ? ":" : ".",
          alpha: fade * Math.sin(Math.PI * s / steps) * 0.85,
          thin: true,
          wake: true
        });
      }
    }
  }

  // 3. Draw jellyfish back-to-front by atmospheric depth.
  const ordered = [...sim.jellies].sort((a, b) => a.depth - b.depth);
  const flapAmp = Math.min(1.5, Math.max(0.2, settings.flap));

  for (const j of ordered) {
    const tpl = tplMap[j.variant];
    const visibility = 1 - settings.fade * Math.max(0, 1 - j.depth) * 0.76;
    if (visibility <= 0.06) continue;

    const { scale, heading, contract, flare, strands } = j;
    const cosH = Math.cos(heading);
    const sinH = Math.sin(heading);
    const nx = -sinH;
    const ny = cosH;

    // Multi-layered breathing bioluminescent aura behind each bell & oral-arm trail.
    const isPrism = j.variant === "prism";
    const bellCenter = tpl.bellHeight * 0.44 * scale;
    const gx0 = j.x + cosH * bellCenter;
    const gy0 = j.y + sinH * bellCenter;
    const pulseBoost = 0.86 + 0.34 * contract + 0.18 * settings.shimmer;
    const outerR = tpl.bellHalfW * scale * (2.35 + 0.18 * flare - 0.08 * contract);
    const innerR = tpl.bellHalfW * scale * (1.22 + 0.10 * flare);
    const trailX = j.x - cosH * (tpl.tailLength * 0.32 * scale);
    const trailY = j.y - sinH * (tpl.tailLength * 0.32 * scale);
    const trailR = tpl.bellHalfW * scale * 1.48;

    const toHex = (val) => Math.max(0, Math.min(255, Math.round(val))).toString(16).padStart(2, "0");
    const outerColor = isPrism ? "#1ec8f2" : "#70beff";
    const innerColor = isPrism ? "#76e8ff" : "#d8c8ff";
    const trailColor = isPrism ? "#6a6ef5" : "#5daeff";

    const prevComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = "screen";

    // Soft outer deep-water aura
    const outerGlow = ctx.createRadialGradient(gx0, gy0, 0, gx0, gy0, outerR);
    const outerA = (isPrism ? 54 : 38) * visibility * pulseBoost;
    outerGlow.addColorStop(0, outerColor + toHex(outerA));
    outerGlow.addColorStop(0.45, outerColor + toHex(outerA * 0.42));
    outerGlow.addColorStop(1, outerColor + "00");
    ctx.fillStyle = outerGlow;
    ctx.fillRect(gx0 - outerR, gy0 - outerR, outerR * 2, outerR * 2);

    // Bright luminous core hugging the translucent dome
    const innerGlow = ctx.createRadialGradient(gx0, gy0, 0, gx0, gy0, innerR);
    const innerA = (isPrism ? 76 : 56) * visibility * pulseBoost;
    innerGlow.addColorStop(0, innerColor + toHex(innerA));
    innerGlow.addColorStop(0.55, tpl.glow + toHex(innerA * 0.38));
    innerGlow.addColorStop(1, tpl.glow + "00");
    ctx.fillStyle = innerGlow;
    ctx.fillRect(gx0 - innerR, gy0 - innerR, innerR * 2, innerR * 2);

    // Subtle glowing mist trailing behind the oral arms
    const trailGlow = ctx.createRadialGradient(trailX, trailY, 0, trailX, trailY, trailR);
    const trailA = (isPrism ? 34 : 24) * visibility * pulseBoost;
    trailGlow.addColorStop(0, trailColor + toHex(trailA));
    trailGlow.addColorStop(0.6, trailColor + toHex(trailA * 0.30));
    trailGlow.addColorStop(1, trailColor + "00");
    ctx.fillStyle = trailGlow;
    ctx.fillRect(trailX - trailR, trailY - trailR, trailR * 2, trailR * 2);

    ctx.globalCompositeOperation = prevComp || "source-over";

    const pulseLuma = 0.94 + 0.10 * contract;
    const itemMap = new Map();

    function writeTile(col, row, idx, grain, isThin, sU, overwrite = true) {
      if (col < 0 || row < 0 || col * cell >= width || row * cell >= height) return;
      const key = row * stride + col;
      if (!overwrite && itemMap.has(key)) return;
      const luma = tpl.lumas[idx];
      const shimmer = 1 - settings.shimmer * (0.18 + 0.20 * Math.sin(time * 1.3 + grain * 10 - sU * 2.5));
      const sparkle = luma > 0.90 && Math.sin(time * 2.0 + grain * 220) > 1 - settings.sparkle * 0.35;
      const baseAlpha = isThin ? 0.92 : 0.96;
      const alpha = Math.min(1, baseAlpha * visibility * shimmer * pulseLuma);
      const glyph = sparkle ? "*" : (isThin ? (luma > 0.72 ? "+" : ":") : glyphs[Math.floor(grain * glyphs.length)]);
      itemMap.set(key, {
        col,
        row,
        color: tpl.palette[idx],
        luma,
        glyph,
        alpha,
        thin: isThin,
        sparkle,
        wake: false
      });
    }

    // --- PASS A: Exact inverse-mapped BELL DOME & MARGIN (down to strandRim) ---
    const bellBottomOffset = tpl.strandRim - tpl.rimY; // e.g. +2 for moon, +1 for prism
    const bellPad = (Math.max(tpl.bellHalfW, tpl.bellHeight) * 1.2 + 3) * scale;
    const cMin = Math.max(0, Math.floor((j.x - bellPad) / cell));
    const cMax = Math.min(Math.ceil(width / cell), Math.ceil((j.x + bellPad) / cell));
    const rMin = Math.max(0, Math.floor((j.y - bellPad) / cell));
    const rMax = Math.min(Math.ceil(height / cell), Math.ceil((j.y + bellPad) / cell));

    for (let row = rMin; row < rMax; row++) {
      const py = (row + 0.5) * cell;
      const dy = py - j.y;
      for (let col = cMin; col < cMax; col++) {
        const px = (col + 0.5) * cell;
        const dx = px - j.x;
        const alongPx = (dx * cosH + dy * sinH) / scale;
        const acrossPx = (dx * nx + dy * ny) / scale;

        if (alongPx < -bellBottomOffset - 0.6 || alongPx > tpl.bellHeight * 1.16) continue;
        if (Math.abs(acrossPx) > tpl.bellHalfW * 1.25) continue;

        const estBellU = Math.max(0, Math.min(1, alongPx / tpl.bellHeight));
        const marginW = Math.pow(1 - estBellU, 0.85);
        const radialScale = 1 - 0.145 * flapAmp * contract * (0.25 + 0.75 * marginW) + 0.085 * flapAmp * flare * marginW;
        const axialScale = 1 + 0.075 * flapAmp * contract * (0.2 + 0.8 * estBellU) - 0.025 * flapAmp * flare;

        const srcAlong = alongPx / axialScale;
        const srcAcross = acrossPx / radialScale;
        const ax = tpl.centerX + srcAcross;
        const ay = tpl.rimY - srcAlong;
        // Stop cleanly at strandRim so every oral arm & tentacle below is 100% free & independent!
        if (ay >= tpl.strandRim - 0.15 || ay < -0.5) continue;

        const idx = sampleBellCell(tpl, ax, ay);
        if (idx < 0) continue;

        const c0 = Math.max(0, Math.min(tpl.width - 1, Math.round(ax)));
        const r0 = Math.max(0, Math.min(tpl.height - 1, Math.round(ay)));
        writeTile(col, row, idx, tpl.grainGrid[r0 * tpl.width + c0], false, 0, true);
      }
    }

    // Helper: sample a strand's exact independent articulated spine chain at normalized position sU in [0, 1].
    function mapToStrand(p) {
      const s = strands[p.sid];
      const joints = s.joints;
      const last = joints.length - 1;
      const fIdx = p.sU * last;
      const i0 = Math.min(last - 1, Math.floor(fIdx));
      const frac = fIdx - i0;
      const a = joints[i0];
      const b = joints[i0 + 1];
      const sx = a.x + (b.x - a.x) * frac;
      const sy = a.y + (b.y - a.y) * frac;
      let tcos = a.cos + (b.cos - a.cos) * frac;
      let tsin = a.sin + (b.sin - a.sin) * frac;
      const tl = Math.hypot(tcos, tsin) || 1;
      tcos /= tl;
      tsin /= tl;
      const snx = -tsin;
      const sny = tcos;
      // Gently taper prism's ruffled oral arms slimmer so all four ribbons read airy and separated.
      const isOral = strands[p.sid].kind === "oral";
      const oralSlim = (j.variant === "prism" && isOral)
        ? 0.86 - 0.14 * Math.min(1, p.sU / 0.28)
        : 1.0;
      const widthScale = oralSlim * (1 - 0.08 * flapAmp * contract * Math.exp(-p.sU * 2.5));
      return {
        x: sx + snx * p.localAcross * widthScale * scale,
        y: sy + sny * p.localAcross * widthScale * scale
      };
    }

    // --- PASS B: Each ORAL ARM mapped independently along ITS OWN free physics chain ---
    // Single-point sampling on prism keeps the ruffled arms crisp and slender instead of puffed out.
    const coverageRatio = scale / cell;
    const armStamp = (j.variant !== "prism" && coverageRatio > 0.92)
      ? [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]
      : [[0, 0]];

    for (const p of tpl.oralCells) {
      const pos = mapToStrand(p);
      for (const [ox, oy] of armStamp) {
        const col = Math.floor((pos.x + ox * scale) / cell);
        const row = Math.floor((pos.y + oy * scale) / cell);
        const key = row * stride + col;
        const prev = itemMap.get(key);
        if (!prev || p.sU > 0.05) {
          writeTile(col, row, p.idx, p.grain, false, p.sU, !prev || (p.luma >= prev.luma * 0.94));
        }
      }
    }

    // --- PASS C: Each OUTER MARGINAL TENTACLE & CURL mapped independently on top ---
    for (const p of tpl.filamentCells) {
      const pos = mapToStrand(p);
      writeTile(Math.floor(pos.x / cell), Math.floor(pos.y / cell), p.idx, p.grain, p.thin, p.sU, true);
    }

    for (const [key, tile] of itemMap) {
      gridMap.set(key, tile);
    }
  }

  // 4. Composite luminous ASCII glyph tiles onto Stillwater's grid.
  ctx.font = cell * 0.78 + "px monospace";
  const tileSize = Math.max(pixel, cell - 1.5 * pixel);
  for (const tile of gridMap.values()) {
    const x = tile.col * cell;
    const y = tile.row * cell;
    if (tile.wake) {
      ctx.globalAlpha = tile.alpha;
      ctx.fillStyle = tile.color;
      ctx.fillText(tile.glyph, x + cell / 2, y + cell / 2, cell * 0.8);
      continue;
    }
    ctx.fillStyle = tile.color;
    ctx.globalAlpha = tile.alpha;
    ctx.fillRect(x + pixel, y + pixel, tileSize, tileSize);

    ctx.globalAlpha = Math.min(1, tile.alpha * (tile.sparkle ? 0.78 : 0.25));
    ctx.fillStyle = tile.sparkle ? "#f6fbff" : (tile.luma > 0.66 ? "#15304d" : "#cfeaff");
    ctx.fillText(tile.glyph, x + cell / 2, y + cell / 2, cell * 0.80);
  }
  ctx.globalAlpha = 1;

  // 5. Fast true-pixel bioluminescent bloom pass so every tentacle, rib, and bell rim softly glows!
  applyTentacleBloom(ctx, width, height, 0.32 + 0.16 * settings.shimmer);

  if (debug) drawJellyDebug(ctx, sim, ui);
}

const debugColors = ["#ff6b6b", "#ffb84d", "#6ef29e", "#56c9ff", "#ad80ff", "#ff77d0", "#8affdc", "#ffeb70", "#7ba6ff", "#ff9d78"];
function drawJellyDebug(ctx, sim, ui) {
  ctx.save();
  ctx.lineWidth = 1;
  if (ui) {
    ctx.strokeStyle = "#7aabba66";
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.ellipse(ui.x, ui.y, ui.rx, ui.ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.font = "11px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  for (const j of sim.jellies) {
    j.strands.forEach((s, idx) => {
      ctx.strokeStyle = debugColors[idx % debugColors.length];
      ctx.beginPath();
      ctx.moveTo(s.joints[0].x, s.joints[0].y);
      for (const p of s.joints) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    ctx.fillStyle = "#b8d9d2cc";
    ctx.fillText(`${j.variant} · ${j.state}/${j.phaseName} · ${j.strands.length} strands`, j.x + 10, j.y - 8);
  }
  ctx.restore();
}
