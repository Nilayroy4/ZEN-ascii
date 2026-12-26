export const KOI_CONFIG = Object.freeze({
  minSpeed: .018, maxSpeed: .105, cruiseSpeed: .058, // short viewport sides per second
  acceleration: 1.65, deceleration: 1.15, // speed response per second
  maxTurnRate: 1.25, turnRadius: 1.18, // radians per second, body lengths
  minJoints: 20, maxJoints: 32, spineStiffness: .24, // maximum bend per link in radians
  waveAmplitude: .072, waveNumber: 4.9, tailFrequency: .78,
  finIntensity: .030, wanderStrength: .40, separationDistance: .95,
  separationStrength: 1.15, boundaryStrength: 1.85, interfaceStrength: .68, lilyStrength: .22,
  glideDuration: [1.6, 4.2], burstDuration: [.75, 1.45], wakeIntensity: .65,
  maxDelta: .05, debug: false,
  speedScale: 1, angularAcceleration: .95, densityStrength: .48,
  commitment: 9, tightTurns: false, bodyWaves: true, tailPropulsion: true,
  wandering: true, separation: true, boundaries: true, densityAware: true, interfaceAvoidance: true
});

const C = KOI_CONFIG;
const TAU = 2 * Math.PI;
const HISTORY = 128;
const TRAIL_MEM = 12;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function random(fish) {
  fish.seed = (Math.imul(1664525, fish.seed) + 1013904223) >>> 0;
  return fish.seed / 4294967296;
}

function noise(id, time) {
  const i = Math.floor(time);
  const sample = n => {
    const v = Math.sin((id + 1) * 43.13 + n * 17.81) * 43758.5453;
    return 2 * (v - Math.floor(v)) - 1;
  };
  return mix(sample(i), sample(i + 1), ease(time - i));
}

const behaviors = {
  cruising: [1, .88, .42, 3.2, 8.2],
  gliding: [.72, .25, .26, ...C.glideDuration],
  exploring: [.92, .78, 1, 3.5, 7.5],
  turning: [.84, .68, .50, 1.2, 2.6],
  burst: [1.34, 1.16, .32, ...C.burstDuration],
  resting: [.35, .20, .20, 1.8, 3.6]
};

function changeBehavior(fish, state) {
  fish.state = state;
  const [speed, wave, wander, min, max] = behaviors[state];
  fish.targetSpeed = speed;
  fish.targetWave = wave;
  fish.targetWander = wander;
  fish.remaining = mix(min, max, random(fish));
}

function chooseBehavior(fish) {
  const r = random(fish);
  if (fish.state === "burst") changeBehavior(fish, "gliding");
  else if (fish.state === "resting" || fish.state === "turning") changeBehavior(fish, "cruising");
  else changeBehavior(fish, r < .38 ? "cruising" : r < .65 ? "exploring" : r < .82 ? "gliding" : r < .92 ? "burst" : "resting");
}

function scaleAt(f, i, width, height, settings) {
  const depth = Math.min(1, f.length / 235);
  return Math.min(width / 1672, height / 896) * (i === 0 ? 1.12 : 1) * Math.min(1.65, settings.size / 1.25) *
    (1 + (1 - depth) * (settings.depth - .18)) * (1 + (1 - depth) * (1.7 - settings.bias) * .13);
}

function destination(fish, w, h, ui, pond) {
  const lead = Math.max(fish.length * 2.2, Math.min(w, h) * .32);
  const margin = Math.min(Math.min(w, h) * .28, Math.max(48, fish.length * .72));
  const minX = margin, maxX = Math.max(minX + 1, w - margin);
  const minY = margin, maxY = Math.max(minY + 1, h - margin);
  const cfg = fish.config;
  const range = Math.min(w, h) * .30;
  let best = -Infinity;
  for (let i = 0; i < 14; i++) {
    const angle = fish.heading + (random(fish) - .5) * 4.6;
    const distance = lead * (.75 + .95 * random(fish));
    const x = i % 3 === 0 ? mix(minX, maxX, random(fish)) : clamp(fish.x + Math.cos(angle) * distance, minX, maxX);
    const y = i % 3 === 0 ? mix(minY, maxY, random(fish)) : clamp(fish.y + Math.sin(angle) * distance, minY, maxY);
    const d = Math.hypot(x - fish.x, y - fish.y);
    const centerDist = Math.hypot((x - ui.x) / Math.max(1, ui.rx), (y - ui.y) / Math.max(1, ui.ry));
    let density = 0;
    if (cfg.densityAware) {
      for (const other of pond.fish) {
        if (other === fish) continue;
        const c1 = Math.max(0, 1 - Math.hypot(x - other.x, y - other.y) / range);
        const c2 = Math.max(0, 1 - Math.hypot(x - other.goalX, y - other.goalY) / range);
        density += c1 * c1 + .65 * c2 * c2;
      }
    }
    let visited = 0;
    for (let j = 0; j < fish.memCount; j++) {
      const c = Math.max(0, 1 - Math.hypot(x - fish.memX[j], y - fish.memY[j]) / (range * .85));
      if (c * c > visited) visited = c * c;
    }
    const edge = Math.min(x, w - x, y, h - y);
    const uiPenalty = cfg.interfaceAvoidance && centerDist < 1.05 ? (1.05 - centerDist) * .55 : 0;
    const score = Math.min(d / lead, 1.25)
      + .48 * Math.cos(angleDelta(Math.atan2(y - fish.y, x - fish.x), fish.heading))
      + .22 * Math.min(1.2, centerDist) * Number(cfg.interfaceAvoidance)
      - uiPenalty
      + .18 * Math.min(1, edge / range)
      - .34 * visited
      - cfg.densityStrength * density
      + .36 * random(fish);
    if (score > best) {
      best = score;
      fish.goalX = x;
      fish.goalY = y;
    }
  }
  fish.goalTime = cfg.commitment + random(fish) * 11;
  fish.commitUntil = pond.time + cfg.commitment * .62;
}

function pushHistory(fish, x, y, distance, time) {
  fish.cursor = (fish.cursor + 1) % HISTORY;
  fish.hd[fish.cursor] = distance;
  fish.ht[fish.cursor] = time;
  fish.hx[fish.cursor] = x;
  fish.hy[fish.cursor] = y;
}

function resizeFish(fish, scale, w, h) {
  const x = fish.x * w / fish.width, y = fish.y * h / fish.height, ratio = scale / fish.scale;
  for (let i = 0; i < HISTORY; i++) {
    fish.hd[i] = fish.totalDistance + (fish.hd[i] - fish.totalDistance) * ratio;
    fish.hx[i] = x + (fish.hx[i] - fish.x) * ratio;
    fish.hy[i] = y + (fish.hy[i] - fish.y) * ratio;
  }
  for (let i = 0; i < fish.memCount; i++) {
    fish.memX[i] *= w / fish.width;
    fish.memY[i] *= h / fish.height;
  }
  fish.goalX *= w / fish.width;
  fish.goalY *= h / fish.height;
  fish.x = x;
  fish.y = y;
  fish.width = w;
  fish.height = h;
  fish.scale = scale;
  fish.length = fish.art.length * scale;
}

function createFish(art, id, w, h, settings, ui, pond) {
  const cfg = pond.config;
  const scale = scaleAt(art, id, w, h, settings), length = art.length * scale;
  const n = clamp(Math.round(cfg.minJoints + (cfg.maxJoints - cfg.minJoints) * Math.min(1, art.length / 300)), cfg.minJoints, cfg.maxJoints);
  const initial = pond.initial?.(id);
  const heading = initial?.heading ?? (settings.corner ? art.heading : -settings.direction * Math.PI / 180);
  let x = initial ? initial.u * w : art.u * w + Math.cos(heading) * length * .35;
  let y = initial ? initial.v * h : art.v * h + Math.sin(heading) * length * .35;
  if (!initial) {
    const pad = Math.min(Math.min(w, h) * .16, Math.max(24, length * .22));
    const tailX = x - Math.cos(heading) * length * 1.08;
    const tailY = y - Math.sin(heading) * length * 1.08;
    const turnLook = length * cfg.turnRadius * .55;
    const noseAheadX = x + Math.cos(heading) * turnLook;
    const noseAheadY = y + Math.sin(heading) * turnLook;
    const minX = Math.min(x, tailX, noseAheadX), maxX = Math.max(x, tailX, noseAheadX);
    const minY = Math.min(y, tailY, noseAheadY), maxY = Math.max(y, tailY, noseAheadY);
    if (minX < pad) x += pad - minX;
    else if (maxX > w - pad) x -= maxX - (w - pad);
    if (minY < pad) y += pad - minY;
    else if (maxY > h - pad) y -= maxY - (h - pad);
  }
  const fish = {
    config: cfg, art, id, scale, length, width: w, height: h, x, y,
    heading, desiredHeading: heading, angularVel: 0, acceleration: 0, speed: 0, vx: 0, vy: 0,
    joints: Array.from({ length: n }, () => ({ x: 0, y: 0, cos: 1, sin: 0 })),
    hx: new Float64Array(HISTORY), hy: new Float64Array(HISTORY),
    ht: new Float64Array(HISTORY), hd: new Float64Array(HISTORY),
    cursor: 0, totalDistance: 0,
    memX: new Float64Array(TRAIL_MEM), memY: new Float64Array(TRAIL_MEM),
    memCursor: 0, memCount: 0, memClock: 0,
    risk: 0, forwardRisk: 0, passMap: new Map(),
    seed: pond.seed + (id + 1) * 42771,
    phase: 0, wave: .75, wander: .45, wakeClock: 0,
    tailFlex: 0, maxBend: 0, turnRadius: length * cfg.turnRadius,
    goalX: x, goalY: y, goalTime: 0, commitUntil: 0
  };
  const spacing = length / 48;
  for (let j = HISTORY - 1; j >= 0; j--) {
    pushHistory(fish, x - Math.cos(heading) * j * spacing, y - Math.sin(heading) * j * spacing, -j * spacing, -j / 48);
  }
  fish.phase = random(fish) * TAU;
  fish.personality = (.86 + .26 * random(fish)) * (id === 1 ? .88 : id === 0 ? .95 : art.length < 150 ? 1.10 : 1);
  fish.cruiseLengthRate = (id === 1 ? .32 : id === 0 ? .40 : art.length < 150 ? .62 : .46) * fish.personality;
  fish.cadence = (art.length < 150 ? 1.44 : id === 1 ? .88 : id === 0 ? 1.02 : 1.12) * (.92 + .16 * random(fish));
  changeBehavior(fish, id % 3 === 0 ? "gliding" : id % 3 === 1 ? "cruising" : "exploring");
  fish.remaining *= .45 + .55 * random(fish);
  fish.speed = length * fish.cruiseLengthRate * cfg.speedScale * fish.targetSpeed;
  fish.vx = fish.speed * Math.cos(heading);
  fish.vy = fish.speed * Math.sin(heading);
  destination(fish, w, h, ui, pond);
  solveBody(fish, settings);
  return fish;
}

// Reconstruct the continuous spine from the head's distance-indexed trajectory,
// adding a progressive front-to-back travelling propulsion wave and link length constraints.
function solveBody(fish, settings) {
  const cfg = fish.config;
  const { joints, length, heading } = fish, last = joints.length - 1;
  const step = length / last;
  const flapScale = Math.min(1, settings.flap) * (1 + .13 * settings.flutter);
  const curvature = Math.abs(fish.angularVel) * length / Math.max(1, fish.speed);
  const waveScale = fish.wave * flapScale / (1 + .34 * curvature);
  const amp = length * cfg.waveAmplitude * waveScale;

  joints[0].x = fish.x;
  joints[0].y = fish.y;
  let back = heading + Math.PI;
  let idx = fish.cursor;
  let walked = 0;
  let prevHeading = back;
  let totalBend = 0;

  for (let j = 1; j <= last; j++) {
    const targetDist = fish.totalDistance - j * step;
    let ax, ay, bx, by, u;
    if (targetDist >= fish.hd[fish.cursor]) {
      ax = fish.x;
      ay = fish.y;
      bx = fish.hx[fish.cursor];
      by = fish.hy[fish.cursor];
      const span = fish.totalDistance - fish.hd[fish.cursor];
      u = span > 1e-8 ? clamp((fish.totalDistance - targetDist) / span, 0, 1) : 0;
    } else {
      while (walked < HISTORY - 2) {
        const next = (idx + HISTORY - 1) % HISTORY;
        if (fish.hd[next] <= targetDist) break;
        idx = next;
        walked++;
      }
      const next = (idx + HISTORY - 1) % HISTORY;
      ax = fish.hx[idx];
      ay = fish.hy[idx];
      bx = fish.hx[next];
      by = fish.hy[next];
      const span = fish.hd[idx] - fish.hd[next];
      u = span > 1e-8 ? clamp((fish.hd[idx] - targetDist) / span, 0, 1) : 0;
    }

    const sx = bx - ax, sy = by - ay;
    const mag = Math.hypot(sx, sy);
    const nx = mag > 1e-8 ? sy / mag : Math.sin(back);
    const ny = mag > 1e-8 ? -sx / mag : -Math.cos(back);

    const t = j / last;
    const rear = ease(clamp((t - .58) / .42, 0, 1));
    const amount = (cfg.bodyWaves ? 1 - rear : 0) + (cfg.tailPropulsion ? rear : 0);
    const envelope = Math.pow(t, 1.55);
    const wave = amount * amp * envelope * Math.sin(fish.phase - cfg.waveNumber * t - .22 * rear);

    const parent = joints[j - 1];
    const tx = mix(ax, bx, u) + nx * wave;
    const ty = mix(ay, by, u) + ny * wave;
    const dx = tx - parent.x, dy = ty - parent.y;
    if (Math.hypot(dx, dy) > 1e-8) {
      const limit = cfg.spineStiffness * (.38 + .62 * t);
      const delta = clamp(angleDelta(Math.atan2(dy, dx), back), -limit, limit);
      back += delta;
    }
    totalBend += Math.abs(angleDelta(back, prevHeading));
    prevHeading = back;
    joints[j].x = parent.x + step * Math.cos(back);
    joints[j].y = parent.y + step * Math.sin(back);
  }

  fish.maxBend = totalBend;

  // Tail fin tip phase-delayed slope (normalized lateral offset rate past tail fork).
  if (cfg.tailPropulsion) {
    const tipWave = cfg.waveAmplitude * waveScale * 1.15 * Math.sin(fish.phase - cfg.waveNumber * 1.14 - .34);
    const turnFollow = clamp(fish.angularVel * length / Math.max(1, fish.speed), -1.2, 1.2) * .045;
    fish.tailFlex = tipWave + turnFollow;
  } else {
    fish.tailFlex = 0;
  }

  for (let j = 0; j <= last; j++) {
    const a = joints[Math.max(0, j - 1)], b = joints[Math.min(last, j + 1)];
    const dx = a.x - b.x, dy = a.y - b.y, norm = Math.hypot(dx, dy);
    joints[j].cos = norm > 1e-8 ? dx / norm : Math.cos(heading);
    joints[j].sin = norm > 1e-8 ? dy / norm : Math.sin(heading);
  }
  joints[0].cos = Math.cos(heading);
  joints[0].sin = Math.sin(heading);
}

function getPassSide(fish, otherId, cross, radius, dot, time) {
  let entry = fish.passMap.get(otherId);
  if (entry && time < entry.until && Math.abs(cross) < radius * .28) return entry.side;
  let side;
  if (Math.abs(cross) > radius * .10) side = Math.sign(cross);
  else if (dot < 0) side = 1; // head-on: both veer right (port-to-port)
  else side = fish.id < otherId ? 1 : -1; // overtaking/parallel: deterministic split
  if (!entry) {
    entry = { side, until: time + 1.8 };
    fish.passMap.set(otherId, entry);
  } else {
    entry.side = side;
    entry.until = time + 1.8;
  }
  return side;
}

function steer(fish, pond, w, h, ui, pads, settings) {
  const cfg = fish.config;
  const { x, y, heading, length, id } = fish;
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const lead = length * .55 + fish.turnRadius * .80 + fish.speed * .68;
  const aheadX = x + fx * lead, aheadY = y + fy * lead;
  const nearX = x + fx * Math.min(lead * .45, fish.speed * .55);
  const nearY = y + fy * Math.min(lead * .45, fish.speed * .55);

  const goalAngle = Math.atan2(fish.goalY - y, fish.goalX - x);
  const wander = Number(cfg.wandering) * cfg.wanderStrength * fish.wander * (1 + settings.sway * .22) *
    noise(id, pond.time * (.19 + .009 * id));
  let dx = Math.cos(goalAngle + wander), dy = Math.sin(goalAngle + wander);

  if (!settings.corner) {
    const course = -settings.direction * Math.PI / 180;
    dx += .18 * Math.cos(course);
    dy += .18 * Math.sin(course);
  }

  // Soft predictive boundary push (current position, near-ahead, and look-ahead)
  const wall = Math.min(Math.min(w, h) * .38, Math.max(44, length * 1.0));
  const weight = d => clamp(1 - d / wall, 0, 2.4) ** 2;
  const wallX = .55 * (weight(aheadX) - weight(w - aheadX)) + .45 * (weight(nearX) - weight(w - nearX)) + .35 * (weight(x) - weight(w - x));
  const wallY = .55 * (weight(aheadY) - weight(h - aheadY)) + .45 * (weight(nearY) - weight(h - nearY)) + .35 * (weight(y) - weight(h - y));
  if (cfg.boundaries) {
    dx += cfg.boundaryStrength * wallX;
    dy += cfg.boundaryStrength * wallY;
  }

  // Low-priority central UI deflection
  const ux = (aheadX - ui.x) / Math.max(1, ui.rx + length * .20);
  const uy = (aheadY - ui.y) / Math.max(1, ui.ry + length * .15);
  const ud = Math.hypot(ux, uy);
  if (cfg.interfaceAvoidance && ud < 1.35) {
    const side = fx * uy - fy * ux;
    const bias = cfg.interfaceStrength * (1 - ud / 1.35) * Math.tanh(4 * side + (id % 2 ? .55 : -.55));
    dx -= fy * bias;
    dy += fx * bias;
  }

  // Lily pad gentle avoidance
  for (let j = 0; j < pads.length; j++) {
    const pad = pads[j];
    const px = aheadX - pad.x, py = aheadY - pad.y, d = Math.hypot(px, py);
    const radius = pad.r + length * .22;
    if (d > 1e-8 && d < radius) {
      const push = cfg.lilyStrength * (1 - d / radius) / d;
      dx += px * push;
      dy += py * push;
    }
  }

  // Predictive + close-range fish-to-fish separation (checks head & mid-body)
  let risk = 0, forwardRisk = 0;
  if (cfg.separation) {
    const sepScale = .65 + .55 * settings.separation / 1000 + .07 * settings.spread;
    const midJoint = fish.joints[Math.floor(fish.joints.length * .42)];
    const midX = midJoint ? midJoint.x : x, midY = midJoint ? midJoint.y : y;
    for (const other of pond.neighbors) {
      if (other.id === id) continue;
      const radius = (length + other.length) * .5 * cfg.separationDistance * sepScale;
      const bodyClear = (length + other.length) * .26;
      const dvx = fish.vx - other.vx, dvy = fish.vy - other.vy;
      const dvSq = Math.max(1, dvx * dvx + dvy * dvy);
      let closest = radius, bestRx = 0, bestRy = 0, bestSx = 0, bestSy = 0, bestNow = radius;
      let bestPoint = other.points[0];

      for (const p of other.points) {
        for (let b = 0; b < 2; b++) {
          const bx = b === 0 ? x : midX, by = b === 0 ? y : midY;
          const rx = bx - p.x, ry = by - p.y;
          const dNow = Math.hypot(rx, ry);
          const horizon = clamp(-(rx * dvx + ry * dvy) / dvSq, 0, 2.5);
          const sx = rx + horizon * dvx, sy = ry + horizon * dvy;
          const dPred = Math.hypot(sx, sy);
          const dEff = Math.min(dPred, dNow * 1.08);
          if (dEff < closest) {
            closest = dEff;
            bestNow = dNow;
            bestRx = rx; bestRy = ry;
            bestSx = sx; bestSy = sy;
            bestPoint = p;
          }
        }
      }
      if (closest >= radius) continue;

      const danger = (1 - closest / radius) ** 1.45;
      risk = Math.max(risk, danger);

      const aheadDot = (bestPoint.x - x) * fx + (bestPoint.y - y) * fy;
      if (aheadDot > -length * .18) forwardRisk = Math.max(forwardRisk, danger);

      const closeRatio = clamp(1 - bestNow / Math.max(1, bodyClear), 0, 1);
      const predMag = Math.hypot(bestSx, bestSy) || 1;
      const nowMag = Math.hypot(bestRx, bestRy) || 1;
      const awayX = mix(bestSx / predMag, bestRx / nowMag, closeRatio);
      const awayY = mix(bestSy / predMag, bestRy / nowMag, closeRatio);

      const cross = fx * bestSy - fy * bestSx;
      const dot = fx * other.cos + fy * other.sin;
      const latNow = fx * bestRy - fy * bestRx;
      const passSide = closeRatio > .30 && Math.abs(latNow) > 4
        ? Math.sign(latNow)
        : getPassSide(fish, other.id, cross, radius, dot, pond.time);

      const radialPush = cfg.separationStrength * danger * (1.15 + 2.2 * closeRatio);
      const tangentPush = cfg.separationStrength * danger * passSide * (1.45 - .55 * closeRatio);
      dx += awayX * radialPush - fy * tangentPush;
      dy += awayY * radialPush + fx * tangentPush;
    }
  }

  const wallRisk = cfg.boundaries ? clamp((Math.hypot(wallX, wallY) - .45) * .42, 0, 1) : 0;
  fish.risk = Math.max(risk, wallRisk);
  fish.forwardRisk = Math.max(forwardRisk, wallRisk * .6);

  let desired = Math.hypot(dx, dy) > 1e-8 ? Math.atan2(dy, dx) : heading;

  if (cfg.boundaries) {
    // Compare feasible swept arcs so the fish turns smoothly parallel/inward
    // before entering the edge clearance zone (and never locks into a corner).
    const radius = fish.turnRadius;
    const headClear = Math.min(Math.min(w, h) * .16, Math.max(24, length * .24));
    const minWallDist = Math.min(x, w - x, y, h - y);
    if (minWallDist < 2.7 * radius + headClear) {
      const limit = Math.min(cfg.maxTurnRate, fish.speed / Math.max(1, radius));
      const target = clamp(angleDelta(desired, heading) * 1.8, -limit, limit);
      const horizon = Math.min(9, 2.35 * radius / Math.max(fish.speed, 1) + .45);
      const step = horizon / 16;
      let best = Infinity, selected = target;
      const candidates = [target, -1, -.65, -.30, 0, .30, .65, 1];
      for (let c = 0; c < candidates.length; c++) {
        const steerFrac = candidates[c];
        const candidate = c === 0 ? target : steerFrac * limit;
        let px = x, py = y, a = heading, av = fish.angularVel, penalty = 0;
        for (let j = 1; j <= 16; j++) {
          av += clamp((candidate - av) * (1 - Math.exp(-3.2 * step)), -cfg.angularAcceleration * step, cfg.angularAcceleration * step);
          px += Math.cos(a + av * step * .5) * fish.speed * step;
          py += Math.sin(a + av * step * .5) * fish.speed * step;
          a += av * step;
          const weightJ = .6 + .8 * j / 16;
          const gx = Math.min(px, w - px);
          const gy = Math.min(py, h - py);
          if (gx < headClear) {
            const p = (headClear - gx) / Math.max(10, headClear);
            penalty += p * p * (gx < 0 ? 8 : 1) * weightJ;
          }
          if (gy < headClear) {
            const p = (headClear - gy) / Math.max(10, headClear);
            penalty += p * p * (gy < 0 ? 8 : 1) * weightJ;
          }
        }
        // Penalize still heading outward at the end of the horizon when near/outside boundary.
        const endGx = Math.min(px, w - px), endGy = Math.min(py, h - py);
        if (endGx < headClear) {
          const outX = px < w * .5 ? -Math.cos(a) : Math.cos(a);
          if (outX > 0) penalty += outX * 3.5;
        }
        if (endGy < headClear) {
          const outY = py < h * .5 ? -Math.sin(a) : Math.sin(a);
          if (outY > 0) penalty += outY * 3.5;
        }
        const delta = (candidate - target) * radius / Math.max(fish.speed, 1);
        const reversal = (candidate - fish.angularVel) * radius / Math.max(fish.speed, 1);
        const cost = penalty * cfg.boundaryStrength + .035 * delta * delta + .018 * reversal * reversal;
        if (cost < best) {
          best = cost;
          selected = candidate;
        }
      }
      if (selected !== target) desired = heading + selected / 1.8;
    }
    // Emergency inward steer if already inside outer safety edge and still heading outward.
    if (minWallDist < headClear * .55) {
      const inX = x < headClear ? 1 : x > w - headClear ? -1 : 0;
      const inY = y < headClear ? 1 : y > h - headClear ? -1 : 0;
      if (fx * inX + fy * inY < .2) {
        desired = Math.atan2(inY || (h * .5 - y) * .001, inX || (w * .5 - x) * .001);
      }
    }
  }
  fish.desiredHeading = desired;
}

function advanceFish(fish, pond, w, h, ui, pads, settings, dt) {
  const cfg = fish.config;
  const radiusMult = fish.id === 1 ? 1.25 : fish.art.length < 150 ? .95 : 1;
  fish.turnRadius = Math.min(fish.length * cfg.turnRadius * radiusMult, Math.min(w, h) * .205) * (cfg.tightTurns ? .64 : 1);
  fish.goalTime -= dt * (1.18 - .035 * settings.hold);
  if (pond.time >= fish.commitUntil && (fish.goalTime <= 0 || fish.risk > .64 || fish.remaining <= 0 || Math.hypot(fish.x - fish.goalX, fish.y - fish.goalY) < fish.length * .55)) {
    destination(fish, w, h, ui, pond);
  }

  steer(fish, pond, w, h, ui, pads, settings);
  fish.remaining -= dt;
  const command = pond.command?.(fish, pond.time);
  if (command?.heading !== undefined) fish.desiredHeading = command.heading;
  const turn = angleDelta(fish.desiredHeading, fish.heading);

  if (fish.remaining <= 0) {
    if (Math.abs(turn) > .9 && fish.state !== "turning") changeBehavior(fish, "turning");
    else chooseBehavior(fish);
    if (fish.state === "gliding") fish.remaining = clamp(fish.remaining * settings.glide / 2.75, ...C.glideDuration);
  }

  const cruise = fish.length * fish.cruiseLengthRate * cfg.speedScale;
  const ideal = cruise * (command?.speed ?? fish.targetSpeed) * (1 - .38 * fish.forwardRisk);
  fish.avoiding = fish.risk > .45;
  const prevSpeed = fish.speed;
  fish.speed = mix(prevSpeed, ideal, 1 - Math.exp(-dt * (ideal > prevSpeed ? cfg.acceleration : cfg.deceleration)));
  fish.acceleration = (fish.speed - prevSpeed) / dt;

  const limit = Math.min(cfg.maxTurnRate, fish.speed / Math.max(1, fish.turnRadius));
  const targetOmega = clamp(turn * 1.8, -limit, limit);
  const omegaChange = (targetOmega - fish.angularVel) * (1 - Math.exp(-3.2 * dt));
  fish.angularVel = clamp(fish.angularVel + clamp(omegaChange, -cfg.angularAcceleration * dt, cfg.angularAcceleration * dt), -limit, limit);

  // Move along a circular arc and orient the nose along its final tangent.
  const mid = fish.heading + fish.angularVel * dt * .5;
  const dx = Math.cos(mid) * fish.speed * dt, dy = Math.sin(mid) * fish.speed * dt;
  const distance = Math.hypot(dx, dy);
  const spacing = fish.length / 48;

  if (distance > 1e-8) {
    const startDist = fish.totalDistance;
    const prevX = fish.x, prevY = fish.y;
    fish.x += dx;
    fish.y += dy;
    fish.totalDistance += distance;
    while (fish.totalDistance - fish.hd[fish.cursor] >= spacing) {
      const nextDist = fish.hd[fish.cursor] + spacing;
      const frac = clamp((nextDist - startDist) / distance, 0, 1);
      pushHistory(fish, prevX + dx * frac, prevY + dy * frac, nextDist, pond.time - dt + dt * frac);
    }
  }

  fish.heading = angleDelta(mid + fish.angularVel * dt * .5, 0);
  fish.vx = Math.cos(fish.heading) * fish.speed;
  fish.vy = Math.sin(fish.heading) * fish.speed;

  fish.memClock += dt;
  if (fish.memClock >= 2.2) {
    fish.memClock = 0;
    fish.memX[fish.memCursor] = fish.x;
    fish.memY[fish.memCursor] = fish.y;
    fish.memCursor = (fish.memCursor + 1) % TRAIL_MEM;
    if (fish.memCount < TRAIL_MEM) fish.memCount++;
  }

  const pace = fish.speed / Math.max(1, cruise);
  const energy = clamp(fish.targetWave * (.60 + .40 * pace) + .22 * Math.max(0, fish.acceleration) / Math.max(1, cruise) + .20 * Math.abs(fish.angularVel), .10, 1.32);
  fish.wave = mix(fish.wave, energy, 1 - Math.exp(-2.2 * dt));
  fish.wander = mix(fish.wander, fish.targetWander, 1 - Math.exp(-1.2 * dt));

  const previousBeat = Math.floor(fish.phase / Math.PI);
  const frequency = cfg.tailFrequency * fish.cadence * (.72 + .28 * pace + .18 * Math.abs(fish.angularVel));
  fish.frequency = mix(fish.frequency ?? frequency, frequency, 1 - Math.exp(-2.2 * dt));
  fish.phase = (fish.phase + dt * TAU * fish.frequency * settings.flap) % TAU;

  solveBody(fish, settings);

  fish.wakeClock += dt;
  const stroke = Math.floor(fish.phase / Math.PI) !== previousBeat && fish.wave > .64;
  if (fish.wakeClock > .55 || (stroke && fish.wakeClock > .23)) {
    fish.wakeClock = 0;
    const tail = fish.joints.at(-1);
    pond.wakes.push({
      x: tail.x, y: tail.y, cos: tail.cos, sin: tail.sin, time: pond.time,
      strength: cfg.wakeIntensity * clamp(.26 * pace + (stroke ? .24 : 0), .06, .76),
      length: fish.length
    });
  }
}

export function createKoiMotion(options = {}) {
  return {
    config: { ...KOI_CONFIG, ...options.config },
    seed: options.seed ?? 938207,
    ids: options.ids,
    initial: options.initial,
    command: options.command,
    fish: [],
    neighbors: [],
    wakes: [],
    time: 0
  };
}

export function updateKoiMotion(pond, school, w, h, settings, seconds, ui, pads) {
  const n = pond.ids?.length ?? Math.min(school.length, Math.max(3, Math.round(7 * settings.density / 1.05)));
  const dt = clamp(seconds, 0, C.maxDelta) * settings.speed / 1.05;
  const sizeChanged = pond.width !== w || pond.height !== h;
  if (sizeChanged) pond.wakes.length = 0;
  pond.width = w;
  pond.height = h;
  pond.fish.length = Math.min(pond.fish.length, n);
  while (pond.fish.length < n) {
    const id = pond.ids?.[pond.fish.length] ?? pond.fish.length;
    pond.fish.push(createFish(school[id], id, w, h, settings, ui, pond));
  }
  for (const f of pond.fish) {
    const scale = scaleAt(f.art, f.id, w, h, settings);
    if (f.width !== w || f.height !== h || scale !== f.scale) {
      resizeFish(f, scale, w, h);
      solveBody(f, settings);
    }
  }
  let remaining = dt;
  while (remaining > 1e-8) {
    const step = Math.min(remaining, 1 / 60);
    remaining -= step;
    pond.time += step;
    pond.neighbors.length = n;
    for (let index = 0; index < n; index++) {
      const f = pond.fish[index];
      const entry = pond.neighbors[index] ?? { points: Array.from({ length: 5 }, () => ({ x: 0, y: 0 })) };
      entry.id = f.id;
      entry.length = f.length;
      entry.vx = f.vx;
      entry.vy = f.vy;
      entry.cos = Math.cos(f.heading);
      entry.sin = Math.sin(f.heading);
      for (let i = 0; i < entry.points.length; i++) {
        const j = f.joints[Math.round(i * (f.joints.length - 1) / (entry.points.length - 1))];
        entry.points[i].x = j.x;
        entry.points[i].y = j.y;
      }
      pond.neighbors[index] = entry;
    }
    for (const f of pond.fish) advanceFish(f, pond, w, h, ui, pads, settings, step);
  }
  while (pond.wakes.length && pond.time - pond.wakes[0].time > 3.15) pond.wakes.shift();
}
