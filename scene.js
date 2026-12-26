import { readTweaks } from "./tweaks.js?v=5";
import { drawKoiPond } from "./koi.js?v=3";
import { createKoiMotion, KOI_CONFIG } from "./koi-motion.js?v=3";
import { drawJellyScene } from "./jelly.js?v=14";
import { createJellyMotion } from "./jelly-motion.js?v=14";
import { drawCosmicScene } from "./cosmic.js?v=9";
// Masks are drawn nose-left. Each color is a material that becomes a luminous glyph tile.
const animals = {
  moth: ["#2756a3 #488ff2 #9acfff #dedfff", [
    "M0 0 Q-15 -6 -18 -19 Q-5 -23 2 -7 Q6 -18 14 -14 Q20 -5 5 0 Q20 5 14 14 Q6 18 2 7 Q-5 23 -18 19 Q-15 6 0 0",
    "M-13 -16 Q-4 -16 0 -4 L-8 -10 Z M-13 16 Q-4 16 0 4 L-8 10 Z M4 -4 L12 -11 L9 -3 Z M4 4 L12 11 L9 3 Z",
    "M-14 -17 l4 1 1 3 -4 -1 Z M-14 17 l4 -1 1 -3 -4 1 Z",
    "M-7 -1 L9 -1 L12 0 L9 1 L-7 1 Z"]],
  jelly: ["#e889ee #fccefa #ae54ca #ffb6fa", [
    "M-5 -11 C-23 -10 -23 10 -5 11 Q0 7 -3 4 Q1 1 -3 -2 Q0 -6 -5 -11",
    "M-16 -5 Q-14 -9 -9 -8 L-11 -6 Z",
    "M-4 -9 Q2 -11 7 -8 T20 -8 L20 -7 Q14 -4 7 -7 T-4 -8 Z M-3 6 Q3 9 8 6 T19 7 L19 8 Q14 5 9 8 T-3 8 Z",
    "M-4 -3 Q1 -5 8 -2 T21 -2 L21 -1 Q16 2 8 -1 T-4 -2 Z M-3 2 Q4 0 8 3 T17 2 L17 3 Q13 7 7 4 T-3 3 Z"]],
  whale: ["#7facdf #e0f3ff #a9deff #f4fbff", [
    "M-23 -1 Q-24 -5 -18 -6 Q-11 -8 -2 -5 Q8 -3 18 -1.3 Q20 -6.5 26 -10.5 Q24.2 -3.2 22 0 Q24.2 3.2 26 10.5 Q20 6.5 18 1.3 Q6 2 -4 4 Q-16 7 -21 3 Q-23 2 -23 -1",
    "M-22 1 Q-16 4 -6 2 Q2 1 12 1 Q1 3 -7 4 Q-17 6 -22 1 Z",
    "M-10 -4 Q-8 -9 -2 -12 Q-4 -6 -5 -3 Z M-9 3 Q-8 9 -3 13 Q-4 6 -4 3 Z",
    "M-18 -2 h1.7 v1.3 h-1.7 Z"]]
};
const glyphs = "880X8S0@6X51:.";
function hash(a,b) {
  const n = Math.sin(a*127.1+b*311.7)*43758.5453;
  return n-Math.floor(n);
}

function makeSprite(name, samples) {
  const [colors, paths] = animals[name];
  const palette = colors.split(" ");
  const stamp = document.createElement("canvas");
  stamp.width = 60 * samples;
  stamp.height = 48 * samples;
  const ink=stamp.getContext("2d", { willReadFrequently: true });
  ink.setTransform(samples, 0, 0, samples, 30 * samples, 24 * samples);
  const tiles=[];
  paths.forEach((path,index)=>{
    ink.clearRect(-30,-24,60,48);
    ink.fillStyle="#fff";
    ink.fill(new Path2D(path));
    const pixels = ink.getImageData(0, 0, stamp.width, stamp.height).data;
    const widenWing = name === "moth" && index < 3;
    const sx = widenWing ? 1.08 : 1;
    const sy = widenWing ? 1.24 : 1;
    for (let y = 0; y < stamp.height; y++) for (let x = 0; x < stamp.width; x++) {
      if (pixels[(y * stamp.width + x) * 4 + 3] > 80) {
        const localX = ((x + .5) / samples - 30) * sx;
        const localY = ((y + .5) / samples - 24) * sy;
        tiles.push({x:localX, y:localY, color:palette[index], seed:hash(Math.floor(localX), Math.floor(localY)), isBody: name === "moth" && index === 3});
      }
    }
  });
  if (name === "moth") {
    // Sparse character strokes leave the grid visible along each antenna.
    for (const side of [-1, 1]) {
      for (let step = 0; step <= 6; step++) {
        const reach = step / 6;
        tiles.push({
          x: -7 - 16 * reach,
          y: side * (1 + 9 * reach),
          color: "#cedfff",
          seed: .87,
          feelerGlyph: step === 6 ? "o" : "/"
        });
      }
    }
  }
  return tiles;
}

// Forward speed (px/s), pulse frequency (rad/s), lateral drift (px), and body tilt.
const movement = {
  moth:      { speed: 68, rate: 1.9, pulse: .30, sway: 8, bank: 0 },
  jelly:     { speed: 16, rate: 1.4, pulse: .70, sway: 7, bank: .12 },
  whale:     { speed: 18 }
};

function smoothstep01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

// Asymmetric clap-and-fling wing opening profile (0.14 closed clap -> 1.00 wide open).
// Downstroke (0..0.34) is brisk and forceful; reversal pauses softly; upstroke (0.46..0.88)
// folds smoothly upward; brief clap pause (0.88..1.00) peels apart cleanly.
function butterflyWingProfile(phase01) {
  const p = ((phase01 % 1) + 1) % 1;
  if (p < 0.34) {
    const k = p / 0.34;
    const ease = 0.5 - 0.5 * Math.cos(k * Math.PI);
    const pulse = Math.sin(k * Math.PI);
    return { open: 0.14 + 0.86 * ease, power: pulse * pulse, vel: pulse };
  }
  if (p < 0.46) {
    const k = (p - 0.34) / 0.12;
    return { open: 1.00 - 0.04 * Math.sin(k * Math.PI), power: 0, vel: 0 };
  }
  if (p < 0.88) {
    const k = (p - 0.46) / 0.42;
    const ease = 0.5 + 0.5 * Math.cos(k * Math.PI);
    const pulse = Math.sin(k * Math.PI);
    return { open: 0.14 + 0.86 * ease, power: -0.45 * pulse * pulse, vel: -0.68 * pulse };
  }
  return { open: 0.14, power: 0, vel: 0 };
}

// Real butterfly (Blue Morpho / Swallowtail) intermittent bounding flight:
// alternates phase-locked clap-and-fling bursts with open-wing soaring glides.
// Forward thrust is integrated over each full wingbeat starting and ending at the
// open glide posture (p=0.40) so bursts never clip mid-stroke or drag backward.
function butterflyFlight(elapsed, index, depth, settings) {
  const flapScale = Math.max(0, settings.flap);
  if (flapScale <= 0.02) {
    return { open: 0.90, hindOpen: 0.90, bob: 0, surge: 0, bank: 0, camber: 0, env: 0 };
  }
  const seed = hash(index + 7, 31);
  // Clear, graceful cadence: larger foreground morphos (~1.70 Hz), smaller ones brisker (~2.25 Hz).
  const baseHz = (2.25 - 0.55 * Math.min(1.1, depth) + (seed - 0.5) * 0.24) * Math.min(2.6, Math.max(0.35, flapScale));
  const glideFactor = Math.max(0.45, settings.glide / 2.75);
  const flapBeats = Math.max(2, Math.round((2.4 + seed * 0.85) * baseHz));
  const flapDur = flapBeats / baseHz;
  const glideDur = (1.10 + hash(index + 13, 41) * 0.85) * glideFactor;
  const cycle = flapDur + glideDur;
  const offset = seed * cycle;
  const macroU = ((elapsed + offset) % cycle + cycle) % cycle;

  const glideOpen = 0.88 + 0.05 * Math.sin(elapsed * 1.4 + index * 1.7);
  if (macroU >= flapDur) {
    return { open: glideOpen, hindOpen: glideOpen, bob: 0, surge: 0, bank: 0, camber: 0, env: 0 };
  }

  const u = macroU * baseHz;
  const q = u - Math.floor(u);
  const p = (q + 0.40) % 1;
  const wingEnv = Math.min(smoothstep01(u / 0.42), smoothstep01((flapBeats - u) / 0.36));

  const flutterMod = settings.flutter * 0.05 * Math.sin(elapsed * 6.5 + index * 2.1);
  const fore = butterflyWingProfile(p + flutterMod);
  // Hindwings lag slightly behind forewings for natural membrane wave motion.
  const hind = butterflyWingProfile(p - 0.11 + flutterMod);

  // Zero-mean integral over each beat [q=0..1] anchored at q=0 (p=0.40, open glide):
  //   - Upstroke/clap (q in [0, 0.60]): gentle forward coast (0.54× cruise speed, always > 0)
  //   - Downstroke (q in [0.60, 0.98]): forceful forward surge (up to ~2.94× cruise speed)
  const thrustStart = 0.60;
  const thrustLen = 0.38;
  const meanG = 0.5 * thrustLen;
  let G = 0;
  if (q >= thrustStart + thrustLen) {
    G = meanG;
  } else if (q > thrustStart) {
    const k = (q - thrustStart) / thrustLen;
    G = thrustLen * (0.5 * k - Math.sin(2 * Math.PI * k) / (4 * Math.PI));
  }
  const cruiseSpeed = movement.moth.speed;
  const surgeAmp = (2.4 * cruiseSpeed) / baseHz;
  const surge = (G - meanG * q) * surgeAmp;

  const open = glideOpen + (fore.open - glideOpen) * wingEnv;
  const hindOpen = glideOpen + (hind.open - glideOpen) * wingEnv;

  // Subtle upward lift on downstroke; body heading stays strictly static (no tilting left/right).
  const bob = -fore.power * 7.5 * wingEnv;
  const camber = fore.vel * wingEnv;
  return { open, hindOpen, bob, surge, bank: 0, camber, env: wingEnv };
}

function whaleStroke(elapsed, index, depth, settings) {
  // A repeatable variation per whale keeps the strokes smooth across frames.
  const phase = 2 * Math.PI * hash(index + 1, 19);
  const cadence = .23 + .04 * Math.max(0, 1 - depth) + (hash(index + 1, 23) - .5) * .045;
  const rate = 2 * Math.PI * cadence * settings.flap;
  const tempo = elapsed * rate;
  const drift = .22 * (Math.sin(tempo * .13 + phase) - Math.sin(phase));
  const beat = tempo + phase + drift;
  const glideLength = 2.6 + .8 * hash(index + 1, 29);
  const cycle = (1 + Math.cos(tempo * 2.75 / (glideLength * settings.glide) +
    2 * Math.PI * hash(index + 1, 37))) / 2;
  const effort = Math.min(1, cycle * 2);
  const stroke = effort * effort * (3 - 2 * effort) * Math.min(1, settings.flap);
  const heave = Math.sin(beat) * stroke;
  const pitch = Math.cos(beat) * stroke;
  const speed = movement.whale.speed;
  const surge = .12 * (Math.sin(beat) - Math.sin(phase)) / Math.max(rate, .1);
  const strength = .88 + .24 * hash(index + 1, 41);
  return {
    distance: speed * (elapsed + surge),
    lift: -heave * .38,
    trim: -.024 * pitch,
    tailBend: heave * strength * (6.4 + settings.flutter * .6),
    flukePitch: -.24 * strength * pitch
  };
}

function separateAnimals(animals, gap) {
  // Several passes let a group settle after one animal is pushed toward another.
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      for (let j = 0; j < i; j++) {
        const b = animals[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minimum = a.radius + b.radius + gap;
        if (Math.abs(dx) >= minimum || Math.abs(dy) >= minimum) continue;

        const distance = Math.hypot(dx, dy);
        if (distance >= minimum) continue;
        const amount = minimum - distance;
        const ux = distance ? dx / distance : 0;
        const uy = distance ? dy / distance : 1;
        const share = b.radius / (a.radius + b.radius);
        a.x += ux * amount * share;
        a.y += uy * amount * share;
        b.x -= ux * amount * (1 - share);
        b.y -= uy * amount * (1 - share);
      }
    }
  }
}

let whaleAtlas = null;
function getWhaleAtlas() {
  if (whaleAtlas) return whaleAtlas;
  const [colors, paths] = animals.whale;
  const palette = colors.split(" ");
  const scale = 6; // High-res lookup eliminates edge stepping & sub-sample collisions.
  const w = 60 * scale;
  const h = 48 * scale;
  const stamp = document.createElement("canvas");
  stamp.width = w;
  stamp.height = h;
  const ink = stamp.getContext("2d", { willReadFrequently: true });
  ink.setTransform(scale, 0, 0, scale, 30 * scale, 24 * scale);
  const codes = new Int8Array(w * h).fill(-1);
  paths.forEach((path, index) => {
    ink.clearRect(-30, -24, 60, 48);
    ink.fillStyle = "#fff";
    ink.fill(new Path2D(path));
    const px = ink.getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] > 80) codes[i] = index;
    }
  });
  whaleAtlas = { palette, codes, w, h, scale, ox: 30 * scale, oy: 24 * scale };
  return whaleAtlas;
}

function sampleWhaleMaterial(atlas, lx, ly) {
  const ix = Math.round(lx * atlas.scale + atlas.ox);
  const iy = Math.round(ly * atlas.scale + atlas.oy);
  if (ix < 0 || ix >= atlas.w || iy < 0 || iy >= atlas.h) return -1;
  return atlas.codes[iy * atlas.w + ix];
}

// Inverse of whale body flex + fluke pitch so both flukes stay exact mirror images at any pitch.
function inverseWhaleLocal(wx, wy, tailBend, flukeCos, flukeSin) {
  // Check the fluke frame first (a pitched fluke tip can sweep slightly ahead of wx = 18).
  const tip = wx - 18;
  const yf = wy - tailBend;
  const fx = 18 + tip * flukeCos + yf * flukeSin;
  const fy = -tip * flukeSin + yf * flukeCos;
  if (fx >= 18) return [fx, fy];
  const flex = Math.min(1, Math.max(0, (wx - 1) / 17));
  return [wx, wy - tailBend * flex * flex];
}

function separateMoths(animals, gap, vx, vy) {
  // Yield primarily perpendicular to flight heading within similar depth planes so
  // butterflies glide smoothly aside rather than bouncing backward against their course.
  const lx = -vy, ly = vx;
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      for (let j = 0; j < i; j++) {
        const b = animals[j];
        if (Math.abs(a.depth - b.depth) > 0.32) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minimum = (a.radius + b.radius) * 0.88 + gap * 0.7;
        if (Math.abs(dx) >= minimum || Math.abs(dy) >= minimum) continue;

        const distance = Math.hypot(dx, dy);
        if (distance >= minimum) continue;
        const amount = minimum - distance;
        const ux = distance ? dx / distance : lx;
        const uy = distance ? dy / distance : ly;
        const fwdDot = ux * vx + uy * vy;
        const latDot = ux * lx + uy * ly;
        const latSign = Math.abs(latDot) > 0.05 ? latDot : ((a.i & 1) ? 1 : -1);
        let px = lx * latSign * 0.92 + vx * fwdDot * 0.12;
        let py = ly * latSign * 0.92 + vy * fwdDot * 0.12;
        const plen = Math.hypot(px, py) || 1;
        px /= plen;
        py /= plen;
        const share = b.radius / (a.radius + b.radius);
        a.x += px * amount * share;
        a.y += py * amount * share;
        b.x -= px * amount * (1 - share);
        b.y -= py * amount * (1 - share);
      }
    }
  }
}

function easeSteering(previous, target, seconds, tau = .65, maxSpeed = 32) {
  const x = previous?.x ?? 0;
  const y = previous?.y ?? 0;
  const dx = target.x - x;
  const dy = target.y - y;
  const distance = Math.hypot(dx, dy) || 1;
  const blend = Math.min(1 - Math.exp(-seconds / tau), maxSpeed * seconds / distance);
  return {x: x + dx * blend, y: y + dy * blend};
}

function createMothGlow() {
  const size = 160;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  const r = size * 0.5;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0.00, "rgba(154, 218, 255, 0.16)");
  grad.addColorStop(0.35, "rgba(72, 143, 242, 0.07)");
  grad.addColorStop(0.72, "rgba(39, 86, 163, 0.02)");
  grad.addColorStop(1.00, "rgba(39, 86, 163, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function applyMothBloom(ctx, width, height, bloomCanvas, strength) {
  const bw = Math.max(96, Math.round(width / 4));
  const bh = Math.max(64, Math.round(height / 4));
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

// Soft radial underwater light shafts spreading outward across the scene from above the surface.
function drawWhaleLightRays(ctx, width, height, elapsed, settings) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";

  // Subtle diffused surface glow shifted right of center matching the radial fan origin.
  const surfX = width * (0.60 + 0.03 * Math.sin(elapsed * 0.14));
  const surfR = Math.max(width * 0.48, height * 0.62);
  const surf = ctx.createRadialGradient(surfX, -height * 0.14, 0, surfX, -height * 0.14, surfR);
  surf.addColorStop(0, "rgba(122, 202, 232, 0.15)");
  surf.addColorStop(0.5, "rgba(74, 152, 190, 0.055)");
  surf.addColorStop(1, "rgba(40, 100, 130, 0)");
  ctx.fillStyle = surf;
  ctx.fillRect(0, 0, width, height);

  // True radial sun-burst fan anchored right of center, spreading wide left and right.
  const apexX = width * (0.62 + 0.018 * Math.sin(elapsed * 0.13));
  const apexY = -height * 0.72;
  const rays = [
    { top: 0.22, len: 0.86, wTop: 32, wBot: 205, alpha: 0.068, speed: 0.19, phase: 0.3 },
    { top: 0.33, len: 0.94, wTop: 42, wBot: 250, alpha: 0.094, speed: 0.21, phase: 1.1 },
    { top: 0.43, len: 0.98, wTop: 38, wBot: 225, alpha: 0.088, speed: 0.17, phase: 2.0 },
    { top: 0.53, len: 1.00, wTop: 52, wBot: 280, alpha: 0.118, speed: 0.15, phase: 2.9 },
    { top: 0.62, len: 0.98, wTop: 44, wBot: 250, alpha: 0.104, speed: 0.20, phase: 3.8 },
    { top: 0.71, len: 0.94, wTop: 50, wBot: 270, alpha: 0.110, speed: 0.16, phase: 4.7 },
    { top: 0.81, len: 0.88, wTop: 40, wBot: 225, alpha: 0.086, speed: 0.22, phase: 5.5 },
    { top: 0.91, len: 0.80, wTop: 34, wBot: 195, alpha: 0.068, speed: 0.18, phase: 0.8 }
  ];
  const shimmerBoost = 0.82 + 0.38 * settings.shimmer;
  ctx.save();
  if ("filter" in ctx) ctx.filter = "blur(18px)";
  for (const r of rays) {
    const sway = Math.sin(elapsed * r.speed + r.phase);
    const pulse = (0.76 + 0.24 * Math.sin(elapsed * r.speed * 1.4 + r.phase * 1.7)) * shimmerBoost;
    const xTop = width * (r.top + sway * 0.014);
    const yTop = -36;
    // Project straight outward along the radial vector from (apexX, apexY) -> (xTop, yTop).
    const dx = xTop - apexX;
    const dy = yTop - apexY;
    const yBot = height * r.len;
    const t = (yBot - yTop) / dy;
    const xBot = xTop + dx * t;
    const len = Math.hypot(xBot - xTop, yBot - yTop) || 1;
    const nx = -(yBot - yTop) / len;
    const ny = (xBot - xTop) / len;

    const grad = ctx.createLinearGradient(xTop, yTop, xBot, yBot);
    const a0 = Math.min(0.22, r.alpha * pulse);
    grad.addColorStop(0, `rgba(154, 228, 248, ${a0.toFixed(3)})`);
    grad.addColorStop(0.28, `rgba(102, 192, 224, ${(a0 * 0.65).toFixed(3)})`);
    grad.addColorStop(0.70, `rgba(54, 134, 170, ${(a0 * 0.22).toFixed(3)})`);
    grad.addColorStop(1, "rgba(40, 100, 130, 0)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xTop - nx * r.wTop * 0.5, yTop - ny * r.wTop * 0.5);
    ctx.lineTo(xTop + nx * r.wTop * 0.5, yTop + ny * r.wTop * 0.5);
    ctx.lineTo(xBot + nx * r.wBot * 0.5, yBot + ny * r.wBot * 0.5);
    ctx.lineTo(xBot - nx * r.wBot * 0.5, yBot - ny * r.wBot * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Sparse tiny suspended plankton flecks drifting subtly through the rays.
  const moteCount = Math.min(40, Math.max(18, Math.round(width * height / 34000)));
  for (let i = 0; i < moteCount; i++) {
    const h1 = hash(i + 3, 17), h2 = hash(i + 11, 29), h3 = hash(i + 7, 43);
    const mx = ((h1 * width + elapsed * (2.0 + 2.4 * h3) + Math.sin(elapsed * 0.3 + i) * 10) % width + width) % width;
    const my = ((h2 * height + elapsed * (1.2 + 1.8 * h1)) % height + height) % height;
    const twinkle = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * (0.9 + h3 * 1.4) + i * 2.1), 1.6);
    const alpha = (0.14 + 0.36 * twinkle) * (0.7 + 0.8 * settings.sparkle);
    ctx.fillStyle = i % 3 === 0 ? "#c8f0ff" : "#7dc4e8";
    ctx.globalAlpha = Math.min(0.85, alpha);
    ctx.beginPath();
    ctx.arc(mx, my, 0.75 + 0.65 * h3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createScene(canvas) {
  const display=canvas.getContext("2d");
  const layer=document.createElement("canvas");
  const ctx=layer.getContext("2d");
  let settings=readTweaks({}, "moth");
  if(!ctx || !display) return {show(){},configure(){}};
  const grid=document.createElement("canvas");
  const sprites=new Map();
  const offsets = new Map();
  const pond=createKoiMotion();
  const mothGlow = createMothGlow();
  const mothBloom = document.createElement("canvas");
  const koiDebug=KOI_CONFIG.debug || new URLSearchParams(location.search).get("koiDebug")==="1";
  const jellySim=createJellyMotion();
  const jellyDebug=new URLSearchParams(location.search).get("jellyDebug")==="1";
  const workspace=document.querySelector(".workspace");
  let koiCost=0;
  let name="moth", moving=false, width=0,height=0,frame=0,elapsed=0,last=0;
  let ratio = 1;
  let cellSize = 10;
  function rebuildGrid() {
    cellSize = Math.round((name === "koi" ? 6.8 : name === "jelly" ? 5.6 : name === "cosmic" ? 9.8 : 13) / settings.detail * ratio) / ratio;
    grid.width = canvas.width;
    grid.height = canvas.height;
    const g = grid.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const halfPixel = .5 / ratio;
    g.lineWidth = 1 / ratio;
    g.strokeStyle = "#8197b21a";
    g.beginPath();
    for (let col = 0; col * cellSize < width; col++) {
      const x = col * cellSize + halfPixel;
      g.moveTo(x, 0);
      g.lineTo(x, height);
    }
    for (let row = 0; row * cellSize < height; row++) {
      const y = row * cellSize + halfPixel;
      g.moveTo(0, y);
      g.lineTo(width, y);
    }
    g.stroke();
  }

  function syncSize(){
    const cw=canvas.clientWidth, ch=canvas.clientHeight;
    if(!cw||!ch) return false;
    const nextRatio=Math.min(devicePixelRatio||1,2);
    if(cw===width&&ch===height&&nextRatio===ratio&&canvas.width&&layer.width) return true;
    width=cw; height=ch; ratio=nextRatio;
    canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
    layer.width=canvas.width; layer.height=canvas.height;
    display.setTransform(ratio,0,0,ratio,0,0);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    rebuildGrid();
    return true;
  }

  function resize(){
    if(!syncSize()) return;
    draw();
  }

  function draw(seconds = 0){
    if(!syncSize()) return;
    ctx.clearRect(0,0,width,height);
    display.clearRect(0,0,width,height);
    display.drawImage(grid,0,0,width,height);
    const block = cellSize;
    if (name === "koi") {
      const start=performance.now();
      const rect=workspace?.getBoundingClientRect();
      const ui=rect?.width&&rect.height
        ? {x:rect.left+rect.width/2,y:rect.top+rect.height/2,rx:rect.width*.54,ry:rect.height*.53}
        : {x:width*.5,y:height*.49,rx:width*.28,ry:height*.29};
      drawKoiPond(ctx,width,height,block,1/ratio,settings,pond,seconds,ui,koiDebug);
      koiCost+=(performance.now()-start-koiCost)*.12;
      display.drawImage(layer, 0, 0, width, height);
      return;
    }
    if (name === "jelly") {
      const rect=workspace?.getBoundingClientRect();
      const ui=rect?.width&&rect.height
        ? {x:rect.left+rect.width/2,y:rect.top+rect.height/2,rx:rect.width*.54,ry:rect.height*.53}
        : {x:width*.5,y:height*.49,rx:width*.28,ry:height*.29};
      drawJellyScene(ctx,width,height,block,1/ratio,settings,jellySim,seconds,ui,jellyDebug);
      display.filter=settings.hue ? "hue-rotate("+settings.hue+"deg)" : "none";
      display.drawImage(layer, 0, 0, width, height);
      display.filter="none";
      return;
    }
    if (name === "cosmic") {
      drawCosmicScene(ctx,width,height,block,1/ratio,settings,elapsed);
      display.filter=settings.hue ? "hue-rotate("+settings.hue+"deg)" : "none";
      display.drawImage(layer, 0, 0, width, height);
      display.filter="none";
      return;
    }
    const whale=name==="whale";
    if (whale) drawWhaleLightRays(ctx, width, height, elapsed, settings);
    const pod = [{lane:.13, depth:1}, {lane:.02, depth:.65}, {lane:.22, depth:.49},
      {lane:-.15, depth:.72}, {lane:-.08, depth:.49}];
    const baseCount = whale ? pod.length : Math.max(9, Math.min(24, Math.round(width * height / 65000)));
    const wing = name === "moth";
    const whaleScale = Math.min(width * .52, height * .59, 600) / 50;
    const baseScale = whale ? whaleScale : Math.min(4.5, Math.max(2.5, width / 350));
    const gap = 3 + settings.separation * .025;
    const maxDepth = whale ? 1 : settings.depth + (1 - settings.depth) * ((1.28 - .18) / .82) ** (settings.bias / 1.7);
    const margin = Math.max(60, 43 * baseScale * maxDepth * settings.size / 1.25 + gap);
    const angle = settings.corner ? Math.atan2(height * .72, width) : settings.direction * Math.PI / 180;
    const heading = Math.PI - angle;
    const vx = Math.cos(angle);
    const vy = -Math.sin(angle);
    const horizontal = Math.abs(vx) * height >= Math.abs(vy) * width;
    const mainLength = horizontal ? width : height;
    const crossLength = horizontal ? height : width;
    const mainVelocity = horizontal ? vx : vy;
    const crossSlope = (horizontal ? vy : vx) / mainVelocity;
    const span = mainLength + 2 * margin;
    const requested = Math.round(baseCount * settings.density / 1.05);
    const crossTravel = Math.min(1, Math.abs(crossSlope) * mainLength / crossLength);
    let routes;
    if (name === "moth") {
      // Spread butterflies evenly across 5 diagonal routes spanning corner to corner
      // so all four corners stay as lively as the center.
      const totalMoths = Math.max(15, Math.round(requested * 1.75));
      const offsets = [-.74, -.37, 0, .37, .74];
      const basePerRoute = Math.floor(totalMoths / offsets.length);
      let extra = totalMoths % offsets.length;
      routes = offsets.map((factor, idx) => {
        const offset = factor * crossLength;
        const crossMargin = margin + crossLength * .21;
        let from = -margin;
        let to = mainLength + margin;
        if (Math.abs(crossSlope) > .001) {
          const edgeA = mainLength / 2 + (-crossMargin - crossLength / 2 - offset) / crossSlope;
          const edgeB = mainLength / 2 + (crossLength + crossMargin - crossLength / 2 - offset) / crossSlope;
          from = Math.max(from, Math.min(edgeA, edgeB));
          to = Math.min(to, Math.max(edgeA, edgeB));
        }
        const routeSpan = Math.max(margin * 2, to - from);
        const routeCount = basePerRoute + (extra-- > 0 ? 1 : 0);
        const start = routeSpan * ((idx * 0.27 + 0.14) % 1);
        return { offset, from, span: routeSpan, count: routeCount, start };
      });
    } else {
      const centerCount = Math.max(Math.ceil(span / (mainLength * .32)), requested);
      routes = [{offset:0, from:-margin, span, count:centerCount, start:span / (2 * centerCount)}];
      const sideCount = requested < 5 ? 2 : 3;
      for (const side of [-1, 1]) {
        const offset = side * crossLength * (.28 + crossTravel / 3);
        const crossMargin = margin + crossLength * .10;
        let from = -margin;
        let to = mainLength + margin;
        if (crossTravel > .001) {
          const edgeA = mainLength / 2 + (-crossMargin - crossLength / 2 - offset) / crossSlope;
          const edgeB = mainLength / 2 + (crossLength + crossMargin - crossLength / 2 - offset) / crossSlope;
          from = Math.max(from, Math.min(edgeA, edgeB));
          to = Math.min(to, Math.max(edgeA, edgeB));
        }
        const lowEnd = crossTravel > .001 ? offset * crossSlope > 0 : side < 0;
        const corner = mainLength * (lowEnd ? .16 : .84);
        const start = mainVelocity > 0 ? corner - from : to - corner;
        routes.push({offset, from, span:to-from, count:sideCount, start});
      }
    }
    const animals = [];
    const routeList = [];
    routes.forEach((route) => {
      for (let r = 0; r < route.count; r++) routeList.push({ route, rankOnRoute: r });
    });
    const count = routeList.length;
    for (let i = 0; i < count; i++) {
      const { route, rankOnRoute } = routeList[i];
      const slot = route.span / route.count;
      const podMember = pod[i % pod.length];
      const originalDepth = whale ? podMember.depth : .43 + .85 * hash(i,4);
      const depth = settings.depth + (1 - settings.depth) * Math.pow(Math.max(.01,(originalDepth-.18)/.82), settings.bias/1.7);
      const scale = baseScale * depth * settings.size / 1.25;
      const phase = elapsed * settings.flap * 3 + i * 1.8;
      const motion = movement[name];
      const swim = whale ? whaleStroke(elapsed, i, depth, settings) : null;
      const bfly = name === "moth" ? butterflyFlight(elapsed, i, depth, settings) : null;
      const beat = (swim || bfly) ? 0 : elapsed * motion.rate * 2.75/settings.glide + i * .71;
      // Integrating the pulse keeps forward travel continuous even during a glide or hover.
      const distance = swim ? swim.distance : motion.speed * (elapsed - (bfly ? 0 : motion.pulse * Math.sin(beat) * settings.glide / (2.75 * motion.rate)));
      let lane = whale ? podMember.lane : (hash(i + 1, 3) - .5) * .84;
      lane *= 1 + settings.spread * .55;
      const cruise = motion.speed * elapsed;
      const pulse = bfly ? bfly.surge * Math.abs(mainVelocity) : (distance - cruise) * Math.abs(mainVelocity);
      const position = route.start + rankOnRoute * slot + cruise * Math.abs(mainVelocity) +
        (bfly ? pulse : Math.max(-slot * .18, Math.min(slot * .18, pulse)));
      const progress = ((position % route.span) + route.span) % route.span;
      const drift = (5-settings.hold)*8*Math.sin(elapsed/settings.hold+i);
      const sway = swim
        ? swim.lift * scale + settings.sway * 8 * Math.sin(elapsed * .28 + i) + drift
        : bfly
          ? bfly.bob + settings.sway * 10 * Math.sin(elapsed * 1.05 + i * 1.7) + drift
          : (motion.sway+settings.sway*12) * Math.sin(beat) + motion.sway * .35 * Math.sin(beat * .61 + i) + drift;
      const main = route.from + (mainVelocity > 0 ? progress : route.span - progress);
      const excursion = lane * crossLength + sway;
      const driftLimit = crossLength * (name === "moth" ? .19 : (route.offset ? .08 : .22));
      const cross = crossLength / 2 + route.offset + (main - mainLength / 2) * crossSlope +
        driftLimit * Math.tanh(excursion / driftLimit);
      const cx = horizontal ? main : cross;
      const cy = horizontal ? cross : main;
      const turn = swim
        ? heading + swim.trim
        : bfly
          ? heading
          : settings.flutter*.14*Math.sin(phase*2) + heading + motion.bank * Math.cos(beat);
      const radius = (whale ? 28 : 25) * scale + block / 2;
      // Ease steering out before wrapping so the next pass always starts offscreen.
      const nudge = Math.min(radius + gap, Math.min(width, height) * .09, progress, route.span - progress);
      const drawRadius = 36 * scale + block + nudge;
      if (cx + drawRadius < 0 || cx - drawRadius > width ||
          cy + drawRadius < 0 || cy - drawRadius > height) {
        offsets.delete(i);
        continue;
      }
      const offset = offsets.get(i);
      const relax = name === "moth" ? Math.exp(-seconds / 1.1) : .88;
      animals.push({
        i, cx, cy, x: cx + (offset?.x ?? 0) * relax, y: cy + (offset?.y ?? 0) * relax,
        radius, nudge, depth, scale, block, phase, turn, swim, bfly
      });
    }
    if (name === "moth") {
      separateMoths(animals, gap, vx, vy);
      animals.sort((a, b) => b.depth - a.depth);
    } else {
      separateAnimals(animals, gap);
    }
    const occupied = new Set();
    for (const animal of animals) {
      const {i, depth, scale, block, phase, turn, swim, bfly} = animal;
      const dx = animal.x - animal.cx;
      const dy = animal.y - animal.cy;
      const limit = Math.min(1, animal.nudge / (Math.hypot(dx, dy) || 1));
      const target = {x: dx * limit, y: dy * limit};
      // The next frame can produce a very different collision target. Ease
      // toward it so whales and butterflies steer smoothly instead of snapping.
      const offset = whale
        ? easeSteering(offsets.get(i), target, seconds, .65, 32)
        : bfly
          ? easeSteering(offsets.get(i), target, seconds, .45, 38)
          : target;
      const cx = animal.cx + offset.x;
      const cy = animal.cy + offset.y;
      offsets.set(i, offset);
      const cos=Math.cos(turn),sin=Math.sin(turn);
      const visibility = 1 - settings.fade * Math.max(0,1-depth);
      if(whale){
        const glowRadius = scale * 19;
        const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,glowRadius);
        glow.addColorStop(0,"#4088cd16");glow.addColorStop(1,"#4088cd00");
        ctx.fillStyle=glow;ctx.fillRect(cx-glowRadius,cy-glowRadius,glowRadius*2,glowRadius*2);
      } else if (bfly) {
        const auraR = scale * (16 + 3 * bfly.open);
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.min(1, visibility * (0.50 + 0.25 * bfly.open) * (0.85 + 0.25 * settings.shimmer));
        ctx.drawImage(mothGlow, cx - auraR, cy - auraR, auraR * 2, auraR * 2);
        ctx.restore();
      }
      ctx.font=block*.83+"px monospace";
      const flukeCos = swim ? Math.cos(swim.flukePitch) : 1;
      const flukeSin = swim ? Math.sin(swim.flukePitch) : 0;

      if (whale) {
        // Deterministic inverse-mapped rendering: eliminates last-writer-wins scrambling,
        // edge popping, and high-frequency sparkle strobing on the large whale silhouettes.
        const atlas = getWhaleAtlas();
        const reach = (32 + Math.abs(swim.tailBend)) * scale + block * 2;
        const cMin = Math.max(0, Math.floor((cx - reach) / block));
        const cMax = Math.min(Math.ceil(width / block), Math.ceil((cx + reach) / block));
        const rMin = Math.max(0, Math.floor((cy - reach) / block));
        const rMax = Math.min(Math.ceil(height / block), Math.ceil((cy + reach) / block));
        const invScale = 1 / scale;
        const tap = 0.28 * block * invScale;
        const pad = 1 / ratio;
        const size = Math.max(pad, block - 1.5 / ratio);
        const softPhase = elapsed * 1.15 + i * 1.8;

        for (let gy = rMin; gy < rMax; gy++) {
          const py = gy * block + block / 2;
          const dy = py - cy;
          for (let gx = cMin; gx < cMax; gx++) {
            const key = gx + "," + gy;
            if (occupied.has(key)) continue;
            const px = gx * block + block / 2;
            const dx = px - cx;
            // Rotate screen cell center back into whale frame.
            const wx = (dx * cos + dy * sin) * invScale;
            const wy = (-dx * sin + dy * cos) * invScale;
            if (wx < -27 || wx > 30 || wy < -18 || wy > 18) continue;

            // Center sample + 4 sub-cell taps give smooth anti-aliased edge fades as the whale glides.
            const [lx, ly] = inverseWhaleLocal(wx, wy, swim.tailBend, flukeCos, flukeSin);
            let mat = sampleWhaleMaterial(atlas, lx, ly);
            let hits = mat >= 0 ? 1 : 0;
            const offs = [[tap, 0], [-tap, 0], [0, tap], [0, -tap]];
            for (const [ox, oy] of offs) {
              const [slx, sly] = inverseWhaleLocal(wx + ox, wy + oy, swim.tailBend, flukeCos, flukeSin);
              const sm = sampleWhaleMaterial(atlas, slx, sly);
              if (sm >= 0) {
                hits++;
                if (mat < 0) mat = sm;
              }
            }
            if (hits === 0 || mat < 0) continue;

            const coverage = hits === 5 ? 1 : (mat === 3 ? 1 : 0.22 + 0.17 * hits);
            occupied.add(key);

            // Screen-grid-locked stable seed prevents glyph boiling/TV-static jitter during motion.
            const seed = hash(gx, gy);
            const shimmer = 1 - settings.shimmer * (0.28 + 0.28 * Math.sin(softPhase + seed * 9));
            const color = atlas.palette[mat];
            const x = gx * block;
            const y = gy * block;
            const alpha = visibility * shimmer * coverage;

            ctx.globalAlpha = (0.26 + 0.50 * seed) * alpha;
            ctx.fillStyle = color;
            ctx.fillRect(x + pad, y + pad, size, size);

            const glint = Math.sin(softPhase * 0.9 + seed * 24) > 1 - settings.sparkle * 0.25;
            ctx.globalAlpha = (0.48 + 0.44 * seed) * alpha;
            ctx.fillStyle = (seed > 0.68 || glint || mat === 3) ? "#eaf5ff" : color;
            ctx.fillText(glyphs[Math.floor(seed * glyphs.length)], px, py, block * 0.8);
          }
        }
        ctx.globalAlpha = 1;
        continue;
      }

      // Quantize AFTER rotation so the individual tiles always follow the screen grid.
      const cells=new Map();
      const samples = Math.max(1, Math.ceil(1.5 * scale / block));
      const spriteKey = name + ":" + samples;
      if (!sprites.has(spriteKey)) sprites.set(spriteKey, makeSprite(name, samples));
      for(const tile of sprites.get(spriteKey)){
        let x=tile.x,y=tile.y;
        const tail=Math.max(0,(x+4)/29);
        if (swim) {
          // Flex the rear body up and down, then pitch both flukes about the tail joint.
          const flex = Math.min(1, Math.max(0, (x - 1) / 17));
          if (x >= 18) {
            const tip = x - 18;
            x = 18 + tip * flukeCos - y * flukeSin;
            y = tip * flukeSin + y * flukeCos;
          }
          y += swim.tailBend * flex * flex;
        }
        else if(bfly) {
          if (!tile.feelerGlyph && !tile.isBody) {
            // Smooth hindwing lag + outer wingtip camber lag during clap-and-fling strokes.
            const hindBlend = Math.max(0, Math.min(1, (x - 1) / 5));
            const fold = bfly.open + (bfly.hindOpen - bfly.open) * hindBlend;
            const outer = Math.max(0, (Math.abs(y) - 6) / 19);
            x += bfly.camber * outer * 1.15;
            y *= fold;
          }
        }
        else if(wing) {
          if (!tile.feelerGlyph) y*=.27+.73*Math.abs(Math.sin(phase+settings.flutter*.55*Math.sin(phase*2)));
        }
        else {
          y+=Math.sin(phase-x*.14)*tail*3.8;
          if(name==="jelly"){y*=1+.14*Math.sin(phase);x+=Math.sin(phase)*1.5;}
        }
        const gx=Math.floor((cx+(x*cos-y*sin)*scale)/block);
        const gy=Math.floor((cy+(x*sin+y*cos)*scale)/block);
        cells.set(gx+","+gy,{gx,gy,tile});
      }
      for(const {gx,gy,tile} of cells.values()){
        const key = gx + "," + gy;
        if (occupied.has(key)) continue;
        occupied.add(key);
        const x=gx*block,y=gy*block;
        const centerX = x + block / 2;
        const centerY = y + block / 2;
        const shimmer = 1 - settings.shimmer * (.5+.5*Math.sin(phase+tile.seed*12));
        if (tile.feelerGlyph) {
          const dy = Math.sign(tile.y) * 9;
          const strokeX = -16 * cos - dy * sin;
          const strokeY = -16 * sin + dy * cos;
          let glyph = tile.feelerGlyph;
          if (glyph !== "o") {
            if (Math.abs(strokeY) < Math.abs(strokeX) * .35) glyph = "-";
            else glyph = strokeX * strokeY < 0 ? "/" : "\\";
          }
          ctx.globalAlpha = visibility * shimmer;
          ctx.fillStyle = tile.color;
          ctx.fillText(glyph,centerX,centerY,block*.8);
          continue;
        }
        ctx.globalAlpha=(bfly ? (.26+.52*tile.seed) : (.23+.55*tile.seed))*visibility*shimmer;
        ctx.fillStyle=tile.color;ctx.fillRect(x+1/ratio,y+1/ratio,block-1.5/ratio,block-1.5/ratio);
        ctx.globalAlpha=(bfly ? (.48+.48*tile.seed) : (.45+.52*tile.seed))*visibility*shimmer;
        ctx.fillStyle=tile.seed>(bfly ? .60 : .63) || Math.sin(phase+tile.seed*300)>1-settings.sparkle*.2 ? "#eaf5ff" : tile.color;
        ctx.fillText(glyphs[Math.floor(tile.seed*glyphs.length)],centerX,centerY,block*.8);
      }
      ctx.globalAlpha=1;
    }
    if (name === "moth") {
      applyMothBloom(ctx, width, height, mothBloom, 0.18 + 0.08 * settings.shimmer);
    }
    display.filter=settings.hue ? "hue-rotate("+settings.hue+"deg)" : "none";
    display.drawImage(layer,0,0,width,height);
    display.filter="none";
  }
  function tick(now){
    const interval=name==="koi"?(koiCost>14?30:koiCost>8?23:15):name==="jelly"||name==="cosmic"?20:name==="whale"||name==="moth"?16:42;
    const gap=now-last;
    if(gap<0){last=now;}
    else if(gap>=interval){
      const seconds = Math.min(.1, gap / 1000);
      elapsed += seconds * settings.speed / 1.05;
      last = now;
      draw(seconds);
    }
    frame=requestAnimationFrame(tick);
  }
  function resume(){
    cancelAnimationFrame(frame);
    if(moving&&!document.hidden){last=performance.now();frame=requestAnimationFrame(tick);}
  }
  document.addEventListener("visibilitychange",resume);
  window.addEventListener("resize",resize);
  window.addEventListener("load",()=>{resize();resume();});
  window.addEventListener("pageshow",()=>{resize();resume();});
  if(typeof ResizeObserver==="function") new ResizeObserver(resize).observe(canvas);
  return {configure(values){
    offsets.clear();
    const detailChanged = settings.detail !== values.detail;
    settings = {...values};
    if (detailChanged && width && height) rebuildGrid();
    draw();
  },show(next,motion){
    const switched=next!==name;
    if(switched) {
      elapsed=0;
      offsets.clear();
    }
    name=next; moving=motion;
    if(switched&&width&&height) rebuildGrid();
    resize(); resume();
  }};
}
