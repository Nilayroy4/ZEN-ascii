// Biomechanical jellyfish propulsion with evenly separated diagonal-to-diagonal linear lanes
// and independent articulated trailing physics chains for EVERY oral arm and marginal tentacle.

export const JELLY_CONFIG = {
  strandJoints: 10,    // Independent nodes per oral arm / marginal tentacle
  powerEnd: 0.30,      // Active muscle contraction (jet vortex ring ejection)
  refillEnd: 0.62,     // Passive elastic recoil (secondary energy capture thrust)
  drag: 1.55,          // Hydrodynamic linear damping (1/s)
  maxVortices: 36,
  defaultCount: 16
};

// Full-viewport staggered diagonal lattice:
// - Exactly 2 rare "prism" jellyfish spaced half a cycle apart (always 1–2 visible).
// - 14 varied-depth "moon" jellyfish distributed across every corner & pocket so the screen never feels empty.
const laneSpecs = [
  // 2 hero prism centerpieces (half-cycle staggered)
  { variant: "prism", lane:  0.26, along: 0.30, depth: 0.96, sizeMul: 0.98, cadence: 0.38 },
  { variant: "prism", lane: -0.26, along: 0.80, depth: 0.90, sizeMul: 0.92, cadence: 0.40 },
  // Primary foreground/midground moon jellyfish
  { variant: "moon",  lane: -0.56, along: 0.22, depth: 0.88, sizeMul: 0.96, cadence: 0.43 },
  { variant: "moon",  lane:  0.56, along: 0.60, depth: 0.84, sizeMul: 0.92, cadence: 0.45 },
  { variant: "moon",  lane: -0.06, along: 0.46, depth: 0.64, sizeMul: 0.80, cadence: 0.48 },
  { variant: "moon",  lane:  0.08, along: 0.08, depth: 0.62, sizeMul: 0.78, cadence: 0.50 },
  // Outer corners & upper/lower flanks (eliminates vacant bands!)
  { variant: "moon",  lane: -0.80, along: 0.52, depth: 0.54, sizeMul: 0.72, cadence: 0.52 },
  { variant: "moon",  lane:  0.80, along: 0.18, depth: 0.52, sizeMul: 0.70, cadence: 0.54 },
  { variant: "moon",  lane: -0.38, along: 0.04, depth: 0.48, sizeMul: 0.66, cadence: 0.51 },
  { variant: "moon",  lane:  0.38, along: 0.86, depth: 0.50, sizeMul: 0.68, cadence: 0.49 },
  { variant: "moon",  lane: -0.68, along: 0.84, depth: 0.44, sizeMul: 0.62, cadence: 0.55 },
  { variant: "moon",  lane:  0.68, along: 0.40, depth: 0.46, sizeMul: 0.64, cadence: 0.53 },
  { variant: "moon",  lane: -0.18, along: 0.64, depth: 0.40, sizeMul: 0.58, cadence: 0.57 },
  { variant: "moon",  lane:  0.20, along: 0.72, depth: 0.42, sizeMul: 0.60, cadence: 0.56 },
  { variant: "moon",  lane: -0.46, along: 0.36, depth: 0.38, sizeMul: 0.56, cadence: 0.58 },
  { variant: "moon",  lane:  0.46, along: 0.94, depth: 0.40, sizeMul: 0.58, cadence: 0.55 }
];

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

// Compute real two-phase contraction/refill wave state for cycle phase u in [0, 1).
export function evaluatePulse(u, isDrifting) {
  if (isDrifting) {
    return { contract: 0, flare: 0.08, powerThrust: 0, refillThrust: 0, phaseName: "drift" };
  }
  const { powerEnd, refillEnd } = JELLY_CONFIG;
  if (u < powerEnd) {
    const s = u / powerEnd;
    const contract = Math.pow(Math.sin(s * Math.PI * 0.5), 1.35);
    const powerThrust = Math.pow(Math.sin(s * Math.PI), 1.15);
    return { contract, flare: 0, powerThrust, refillThrust: 0, phaseName: "contract" };
  }
  if (u < refillEnd) {
    const s = (u - powerEnd) / (refillEnd - powerEnd);
    const contract = Math.pow(1 - s, 1.55);
    const flare = Math.sin(s * Math.PI) * 0.65;
    const refillThrust = Math.sin(s * Math.PI) * 0.34;
    return { contract, flare, powerThrust: 0, refillThrust, phaseName: "refill" };
  }
  const s = (u - refillEnd) / (1 - refillEnd);
  const glideEase = 1 - smoothstep(s);
  return { contract: 0, flare: 0.14 * glideEase, powerThrust: 0, refillThrust: 0, phaseName: "coast" };
}

export function createJellyMotion(seed = 421907) {
  return {
    seed,
    rng: seeded(seed),
    time: 0,
    width: 0,
    height: 0,
    jellies: [],
    vortices: []
  };
}

function routeFrame(width, height, settings) {
  const angle = settings.corner
    ? Math.atan2(-height, -width)
    : -settings.direction * Math.PI / 180;
  const vx = Math.cos(angle);
  const vy = Math.sin(angle);
  const nx = -vy;
  const ny = vx;
  const halfAlong = 0.5 * (Math.abs(vx) * width + Math.abs(vy) * height);
  const halfAcross = 0.5 * (Math.abs(nx) * width + Math.abs(ny) * height);
  return { angle, vx, vy, nx, ny, cx: width * 0.5, cy: height * 0.5, halfAlong, halfAcross };
}

function createStrands(tpl, rng) {
  return tpl.strands.map((meta, idx) => {
    const isOral = meta.kind === "oral";
    // Spread distinct phases & frequencies so EVERY oral arm and filament dances independently!
    const spreadSign = meta.rootAcross === 0 ? (idx % 2 ? 1 : -1) : Math.sign(meta.rootAcross);
    const radialNorm = Math.min(1, Math.abs(meta.rootAcross) / Math.max(1, tpl.bellHalfW));
    return {
      id: meta.id,
      kind: meta.kind,
      rootAcross: meta.rootAcross,
      length: meta.length,
      phase: idx * 1.93 + rng() * Math.PI * 2,
      freq: (isOral ? 1.15 : 1.55) + rng() * 0.68,
      subFreq: 0.52 + rng() * 0.42,
      subPhase: rng() * Math.PI * 2,
      swayScale: isOral ? (0.95 + rng() * 0.35) : (1.10 + rng() * 0.40),
      // Gentle natural fan-out lets adjacent oral arms separate clearly as they trail freely.
      fanAngle: spreadSign * (isOral ? (0.032 + 0.040 * radialNorm + rng() * 0.018) : (0.035 + 0.050 * radialNorm + rng() * 0.018)),
      stiffnessBase: isOral ? 0.50 : 0.34,
      followRate: isOral ? (4.4 + rng() * 1.1) : (5.2 + rng() * 1.3),
      joints: Array.from({ length: JELLY_CONFIG.strandJoints }, () => ({
        x: 0, y: 0, cos: -1, sin: 0
      }))
    };
  });
}

function resetStrands(j, tpl, heading) {
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const nx = -sinH;
  const ny = cosH;
  const rimShift = (tpl.rimY - tpl.strandRim) * j.scale;
  for (const s of j.strands) {
    const rx = j.x + cosH * rimShift + nx * s.rootAcross * j.scale;
    const ry = j.y + sinH * rimShift + ny * s.rootAcross * j.scale;
    const segLen = (s.length * j.scale) / (s.joints.length - 1);
    for (let k = 0; k < s.joints.length; k++) {
      s.joints[k].x = rx - cosH * segLen * k;
      s.joints[k].y = ry - sinH * segLen * k;
      s.joints[k].cos = cosH;
      s.joints[k].sin = sinH;
    }
  }
}

function makeJelly(index, count, spec, frame, settings, rng, templates) {
  const tpl = templates[spec.variant];
  const baseDepth = spec.depth;
  const field = Math.min(frame.cx * 2, frame.cy * 2);
  const heroSpan = Math.min(460, Math.max(260, field * 0.48)) * (settings.size / 1.25);
  const span = heroSpan * spec.sizeMul * baseDepth;
  const scale = span * tpl.normScale;
  const margin = Math.max(95, span * 0.46);
  const laneSpread = 0.88 + settings.spread * 0.22;

  const j = {
    id: index,
    variant: spec.variant,
    baseDepth,
    sizeMul: spec.sizeMul,
    cadence: spec.cadence * (0.94 + rng() * 0.12),
    laneOffset: spec.lane,
    startAlong: spec.along,
    s: 0,
    lanePos: 0,
    x: 0,
    y: 0,
    vx: Math.cos(frame.angle) * 24,
    vy: Math.sin(frame.angle) * 24,
    heading: frame.angle + (rng() - 0.5) * 0.08,
    angularVel: 0,
    u: rng(),
    pulsesLeft: 3 + Math.floor(rng() * 4),
    state: "cruising",
    driftTimer: 0,
    contract: 0,
    flare: 0,
    phaseName: "coast",
    vortexFired: false,
    tiltPhase: rng() * Math.PI * 2,
    strandSeed: rng() * 100,
    scale,
    span,
    depth: baseDepth,
    strands: createStrands(tpl, rng)
  };

  if (index >= laneSpecs.length) {
    j.laneOffset = (((index * 0.6180339) % 1) * 1.44 - 0.72);
    j.startAlong = (index * 0.37 + 0.13) % 1;
  }

  const travelSpan = (frame.halfAlong + margin) * 2;
  const s = -frame.halfAlong - margin + j.startAlong * travelSpan;
  const l = j.laneOffset * frame.halfAcross * laneSpread;
  j.x = frame.cx + frame.vx * s + frame.nx * l;
  j.y = frame.cy + frame.vy * s + frame.ny * l;
  j.s = s;
  j.lanePos = l;

  resetStrands(j, tpl, j.heading);
  return j;
}

function ensureRoster(sim, count, frame, settings, templates) {
  if (sim.jellies.length === count) return;
  const rng = sim.rng;
  while (sim.jellies.length < count) {
    const idx = sim.jellies.length;
    const spec = idx < laneSpecs.length
      ? laneSpecs[idx]
      : {
          variant: "moon",
          lane: (((idx * 0.6180339) % 1) * 1.44 - 0.72),
          along: (idx * 0.37 + 0.13) % 1,
          depth: 0.38 + rng() * 0.48,
          sizeMul: 0.64 + rng() * 0.28,
          cadence: 0.42 + rng() * 0.16
        };
    sim.jellies.push(makeJelly(idx, count, spec, frame, settings, rng, templates));
  }
  if (sim.jellies.length > count) {
    sim.jellies.length = count;
  }
}

export function updateJellyMotion(sim, templates, width, height, settings, dtRaw) {
  const dt = Math.max(0, Math.min(0.05, dtRaw || 0));
  const requested = Math.max(4, Math.min(24, Math.round(JELLY_CONFIG.defaultCount * settings.density / 1.05)));
  const frame = routeFrame(width, height, settings);

  if (!sim.width || !sim.height) {
    sim.width = width;
    sim.height = height;
    ensureRoster(sim, requested, frame, settings, templates);
  } else {
    if (Math.abs(width - sim.width) > 1 || Math.abs(height - sim.height) > 1) {
      const sx = width / sim.width;
      const sy = height / sim.height;
      for (const j of sim.jellies) {
        j.x *= sx;
        j.y *= sy;
        for (const st of j.strands) {
          for (const p of st.joints) {
            p.x *= sx;
            p.y *= sy;
          }
        }
      }
      sim.width = width;
      sim.height = height;
    }
    ensureRoster(sim, requested, frame, settings, templates);
  }

  if (dt <= 0) return;

  const speedMul = settings.speed / 1.05;
  const flapMul = Math.max(0.22, Math.min(2.2, settings.flap));
  const glideMul = Math.max(0.7, settings.glide);
  const tempoMul = speedMul * (2.75 / glideMul);
  const field = Math.min(width, height);
  const heroSpan = Math.min(460, Math.max(260, field * 0.48)) * (settings.size / 1.25);
  const laneSpread = 0.88 + settings.spread * 0.22;
  const sepWeight = 0.5 + settings.separation / 700;
  sim.time += dt * speedMul;

  for (const j of sim.jellies) {
    const tpl = templates[j.variant];
    const depth = settings.depth + (1 - settings.depth) * Math.pow(Math.max(0.01, (j.baseDepth - 0.18) / 0.82), settings.bias / 1.7);
    j.depth = depth;
    j.span = heroSpan * j.sizeMul * depth;
    j.scale = j.span * tpl.normScale;

    // 1. Behavioral pulse rhythm: steady cruising pulses with brief lazy glide pauses.
    if (j.state === "drifting") {
      j.driftTimer -= dt * speedMul;
      if (j.driftTimer <= 0) {
        j.state = "cruising";
        j.pulsesLeft = 3 + Math.floor(sim.rng() * 4);
        j.u = 0;
        j.vortexFired = false;
      }
    } else {
      j.u += dt * j.cadence * flapMul * tempoMul;
      if (j.u >= 1.0) {
        j.u -= 1.0;
        j.vortexFired = false;
        j.pulsesLeft--;
        if (j.pulsesLeft <= 0) {
          if (sim.rng() < 0.35) {
            j.state = "drifting";
            j.driftTimer = 0.65 + sim.rng() * 0.95;
          } else {
            j.pulsesLeft = 3 + Math.floor(sim.rng() * 4);
          }
        }
      }
    }

    const pulse = evaluatePulse(j.u, j.state === "drifting");
    j.contract = pulse.contract;
    j.flare = pulse.flare;
    j.phaseName = pulse.phaseName;

    if (pulse.phaseName === "contract" && j.u > 0.16 && !j.vortexFired && j.depth > 0.48) {
      j.vortexFired = true;
      sim.vortices.push({
        x: j.x,
        y: j.y,
        cos: Math.cos(j.heading),
        sin: Math.sin(j.heading),
        radius: tpl.bellHalfW * j.scale * 0.80,
        born: sim.time,
        alpha: 0.24 + 0.14 * j.depth
      });
      if (sim.vortices.length > JELLY_CONFIG.maxVortices) sim.vortices.shift();
    }

    // 2. Diagonal lane steering & neighbor separation.
    const dxC = j.x - frame.cx;
    const dyC = j.y - frame.cy;
    const alongNow = dxC * frame.vx + dyC * frame.vy;
    const acrossNow = dxC * frame.nx + dyC * frame.ny;
    const targetLane = j.laneOffset * frame.halfAcross * laneSpread +
      Math.sin(sim.time * 0.42 + j.tiltPhase) * (12 + settings.sway * 18);
    const laneErr = targetLane - acrossNow;
    const corrAcross = Math.max(-1.0, Math.min(1.0, laneErr / Math.max(90, frame.halfAcross * 0.35)));

    let pushAlong = 0;
    let pushAcross = 0;
    for (const o of sim.jellies) {
      if (o.id === j.id) continue;
      const dx = j.x - o.x;
      const dy = j.y - o.y;
      const minD = (j.span + o.span) * 0.36 + 24 * sepWeight;
      const d = Math.hypot(dx, dy);
      if (d < minD && d > 0.001) {
        const w = ((minD - d) / minD) * 1.45;
        const ux = dx / d;
        const uy = dy / d;
        pushAlong += (ux * frame.vx + uy * frame.vy) * w;
        pushAcross += (ux * frame.nx + uy * frame.ny) * w;
      }
    }

    const wobble = Math.sin(sim.time * 0.58 + j.tiltPhase) * (0.075 + settings.sway * 0.035);
    const desiredHeading = wrapAngle(frame.angle + Math.atan2(corrAcross * 0.48 + pushAcross * 0.35, 1.0) + wobble);
    const diff = wrapAngle(desiredHeading - j.heading);
    const turnAuthority = 0.5 + 0.5 * pulse.contract;
    j.angularVel += (Math.max(-0.55, Math.min(0.55, diff * 1.8)) - j.angularVel) * Math.min(1, dt * 4.0);
    j.heading = wrapAngle(j.heading + j.angularVel * dt * speedMul * turnAuthority);

    // 3. Hydrodynamic forward pulse along the diagonal lane.
    const baseCruise = (22 + 12 * j.depth) * speedMul;
    const thrustStrength = (52 + 30 * j.depth) * flapMul;
    const surgeSpeed = (pulse.powerThrust + pulse.refillThrust) * thrustStrength;
    const forwardVel = Math.max(baseCruise * 0.45, baseCruise * 0.55 + surgeSpeed * 0.65) + pushAlong * 16;
    const crossVel = laneErr * 0.52 + pushAcross * 22;

    const targetVx = frame.vx * forwardVel + frame.nx * crossVel;
    const targetVy = frame.vy * forwardVel + frame.ny * crossVel;
    const dragBlend = 1 - Math.exp(-dt * JELLY_CONFIG.drag * 1.65);
    j.vx += (targetVx - j.vx) * dragBlend;
    j.vy += (targetVy - j.vy) * dragBlend;

    j.x += j.vx * dt;
    j.y += j.vy * dt;

    // 4. Seamless diagonal-to-diagonal wrap when exiting the far corner/edge.
    const margin = Math.max(95, j.span * 0.46);
    const newAlong = (j.x - frame.cx) * frame.vx + (j.y - frame.cy) * frame.vy;
    const travelLimit = frame.halfAlong + margin;
    if (newAlong > travelLimit || newAlong < -travelLimit) {
      const wrapS = newAlong > travelLimit
        ? -travelLimit + (newAlong - travelLimit)
        : travelLimit - (-travelLimit - newAlong);
      const wrapL = j.laneOffset * frame.halfAcross * laneSpread;
      j.x = frame.cx + frame.vx * wrapS + frame.nx * wrapL;
      j.y = frame.cy + frame.vy * wrapS + frame.ny * wrapL;
      j.heading = frame.angle;
      j.vx = frame.vx * baseCruise;
      j.vy = frame.vy * baseCruise;
      resetStrands(j, tpl, j.heading);
      j.s = wrapS;
      continue;
    }
    j.s = alongNow;
    j.lanePos = acrossNow;

    // 5. INDEPENDENT trailing physics chain for EVERY oral arm & marginal tentacle!
    const cosH = Math.cos(j.heading);
    const sinH = Math.sin(j.heading);
    const bx = -cosH;
    const by = -sinH;
    const perpX = -sinH;
    const perpY = cosH;
    const rimShift = (tpl.rimY - tpl.strandRim) * j.scale;
    const flapAmp = Math.min(1.5, Math.max(0.2, settings.flap));
    const userWave = 1 + settings.sway * 0.9 + settings.flutter * 1.1;

    for (const s of j.strands) {
      // Track the exact moving bell-margin attachment root (expands during refill, pulls inward on squeeze).
      const rimPull = 1 - 0.145 * flapAmp * j.contract + 0.095 * flapAmp * j.flare;
      const rootAcross = s.rootAcross * rimPull;
      const rx = j.x + cosH * rimShift + perpX * rootAcross * j.scale;
      const ry = j.y + sinH * rimShift + perpY * rootAcross * j.scale;
      const segLen = (s.length * j.scale) / (s.joints.length - 1);

      s.joints[0].x = rx;
      s.joints[0].y = ry;
      s.joints[0].cos = cosH;
      s.joints[0].sin = sinH;

      // Dynamic fan angle: arms open wider during passive refill/glide, streamline during power stroke.
      const dynamicFan = s.fanAngle * (1.0 + 0.72 * j.flare - 0.55 * j.contract);
      const fanBx = bx * Math.cos(dynamicFan) - by * Math.sin(dynamicFan);
      const fanBy = bx * Math.sin(dynamicFan) + by * Math.cos(dynamicFan);

      // Independent traveling wave unique to THIS oral arm / tentacle.
      const waveAmp = segLen * 0.24 * s.swayScale * userWave;

      for (let k = 1; k < s.joints.length; k++) {
        const prev = s.joints[k - 1];
        const curr = s.joints[k];
        const u = k / (s.joints.length - 1);

        const p1 = sim.time * s.freq - u * 3.4 + s.phase;
        const p2 = sim.time * s.subFreq - u * 1.8 + s.subPhase;
        const lateralForce = (Math.sin(p1) * 0.78 + Math.cos(p2) * 0.36) * waveAmp * Math.pow(u, 0.90);

        const refX = k === 1
          ? fanBx
          : (prev.x - s.joints[k - 2].x) / (Math.hypot(prev.x - s.joints[k - 2].x, prev.y - s.joints[k - 2].y) || 1);
        const refY = k === 1
          ? fanBy
          : (prev.y - s.joints[k - 2].y) / (Math.hypot(prev.x - s.joints[k - 2].x, prev.y - s.joints[k - 2].y) || 1);

        const stiff = s.stiffnessBase * Math.pow(1 - u, 1.15) + 0.14;
        const tx = prev.x + (fanBx * stiff + refX * (1 - stiff)) * segLen + perpX * lateralForce;
        const ty = prev.y + (fanBy * stiff + refY * (1 - stiff)) * segLen + perpY * lateralForce;

        const follow = 1 - Math.exp(-dt * (s.followRate - 1.9 * u) * Math.max(0.5, speedMul));
        curr.x += (tx - curr.x) * follow;
        curr.y += (ty - curr.y) * follow;

        // Exact inextensible constraint keeps every strand silk-smooth and unbroken.
        let dx = curr.x - prev.x;
        let dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy) || 1e-4;
        dx /= dist;
        dy /= dist;
        curr.x = prev.x + dx * segLen;
        curr.y = prev.y + dy * segLen;
        curr.cos = -dx;
        curr.sin = -dy;
      }
    }
  }

  sim.vortices = sim.vortices.filter((v) => sim.time - v.born < 3.4);
}
