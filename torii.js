// Pure white ASCII Torii gate logo with an ASCII Sun (day) or pale gold Crescent Moon (night)
// rising behind the upper-left corner on a single unified grid that merges with the ZEN canvas.

// Clean symmetric 41x27 Torii gate matrix (bold readable ASCII cells matching the reference silhouette).
const TORII_ROWS = [
  "###                                   ###",
  "######                             ######",
  "##########                     ##########",
  "     #####                     #####     ",
  "  #####################################  ",
  "  #####################################  ",
  "    ###############   ###############    ",
  "        #####     #####     #####        ",
  "        #####     #####     #####        ",
  "        #####     #####     #####        ",
  "   ## ############################# ##   ",
  "   ###################################   ",
  "         ########### ###########         ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "        #####               #####        ",
  "       ######               ######       ",
  "      #######               #######      ",
  "      #######               #######      ",
  "      #######               #######      ",
  "   ##########               ##########   ",
  " ####  ######               ######  #### "
];

const COLS = TORII_ROWS[0].length; // 41
const ROWS = TORII_ROWS.length;    // 27

// Unified symmetric canvas space gives room on both left & right for sunrise -> zenith -> sunset.
const PAD_LEFT = 11;
const PAD_RIGHT = 11;
const PAD_TOP = 12;
const PAD_BOTTOM = 3;
const TOTAL_COLS = COLS + PAD_LEFT + PAD_RIGHT;
const TOTAL_ROWS = ROWS + PAD_TOP + PAD_BOTTOM;

const GLYPHS_BODY = "#@8%o+*";
const GLYPHS_SUN = "@O*+o:";
const GLYPHS_MOON = "*+o:.";

function hash(a, b) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function getTimeOverride(date) {
  try {
    const param = new URLSearchParams(location.search).get("time");
    if (param !== null && param !== "") {
      const h = Number(param);
      if (Number.isFinite(h) && h >= 0 && h < 24) return h;
    }
  } catch {
    // Ignore non-browser environments
  }
  return date.getHours() + date.getMinutes() / 60;
}

export function getSkyState(date = new Date()) {
  const hour = getTimeOverride(date);
  const isDay = hour >= 6 && hour < 18;
  const pad = (n) => String(Math.floor(n)).padStart(2, "0");
  const clock = `${pad(hour)}:${pad((hour % 1) * 60)}`;

  if (!isDay) {
    // Nighttime progress 0 (18:00 moonrise left) -> 0.5 (00:00 midnight zenith) -> 1 (06:00 moonset right)
    const nightP = ((hour >= 18 ? hour - 18 : hour + 6) / 12);
    return {
      mode: "moon",
      progress: nightP,
      label: `Night moon · ${clock}`,
      hour,
      celC: 20.5 - Math.cos(nightP * Math.PI) * 19.5,
      celR: 13.8 - Math.sin(nightP * Math.PI) * 13.6,
      core: "#fff4cf",
      mid: "#f0d48f",
      outer: "#cfa85c",
      glow: "rgba(232, 198, 120, 0.44)"
    };
  }

  // Daytime progress 0 (06:00 sunrise left) -> 0.5 (12:00 noon zenith) -> 1 (18:00 sunset right)
  const dayP = (hour - 6) / 12;
  const celC = 20.5 - Math.cos(dayP * Math.PI) * 19.5;
  const celR = 13.8 - Math.sin(dayP * Math.PI) * 13.6;

  if (hour < 9.5) {
    return {
      mode: "sun",
      progress: dayP,
      label: `Morning sun · ${clock}`,
      hour,
      celC,
      celR,
      core: "#ffed8a",
      mid: "#ffc52e",
      outer: "#ff8c1a",
      glow: "rgba(255, 188, 42, 0.46)"
    };
  }
  if (hour < 16.0) {
    return {
      mode: "sun",
      progress: dayP,
      label: `Afternoon sun · ${clock}`,
      hour,
      celC,
      celR,
      core: "#fff28c",
      mid: "#ffd026",
      outer: "#ff9a16",
      glow: "rgba(255, 206, 46, 0.48)"
    };
  }
  return {
    mode: "sun",
    progress: dayP,
    label: `Evening sun · ${clock}`,
    hour,
    celC,
    celR,
    core: "#ffe27d",
    mid: "#ffa624",
    outer: "#f56f1c",
    glow: "rgba(255, 146, 40, 0.48)"
  };
}

// Draw one crisp ASCII cell (subtle colored square tile + monospace glyph) matching the main scene.
function drawAsciiCell(ctx, x, y, cell, color, glyph, alpha, glyphColor, glyphAlpha) {
  const pad = Math.max(0.45, cell * 0.11);
  const size = Math.max(1.0, cell - pad * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.fillRect(x + pad, y + pad, size, size);

  if (glyph && glyphAlpha > 0.02) {
    ctx.fillStyle = glyphColor;
    ctx.globalAlpha = glyphAlpha;
    ctx.fillText(glyph, x + cell * 0.5, y + cell * 0.54, cell * 0.92);
  }
}

export function createToriiLogo(canvas) {
  if (!canvas) return { draw() {}, start() {} };
  const ctx = canvas.getContext("2d");
  const layer = document.createElement("canvas");
  const lctx = layer.getContext("2d");
  const bloom = document.createElement("canvas");
  const bctx = bloom.getContext("2d");
  if (!ctx || !lctx || !bctx) return { draw() {}, start() {} };

  let raf = 0;
  let running = false;
  let lastLabel = "";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function draw(now = performance.now()) {
    const cw = canvas.clientWidth || 228;
    const ch = canvas.clientHeight || 156;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw; canvas.height = ph;
      layer.width = pw; layer.height = ph;
      bloom.width = Math.max(56, Math.round(pw / 2));
      bloom.height = Math.max(40, Math.round(ph / 2));
    }

    const t = now * 0.001;
    const sky = getSkyState(new Date());
    if (sky.label !== lastLabel) {
      lastLabel = sky.label;
      canvas.setAttribute("aria-label", `ZEN Torii gate — ${sky.label}`);
      canvas.title = sky.label;
    }

    const cell = Math.min(cw / TOTAL_COLS, ch / TOTAL_ROWS);
    const ox = (cw - TOTAL_COLS * cell) * 0.5;
    const oy = (ch - TOTAL_ROWS * cell) * 0.5;
    const gx = (c) => ox + (PAD_LEFT + c) * cell;
    const gy = (r) => oy + (PAD_TOP + r) * cell;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.clearRect(0, 0, cw, ch);
    lctx.textAlign = "center";
    lctx.textBaseline = "middle";
    lctx.font = `600 ${Math.max(4.5, cell * 0.88)}px ui-monospace, Consolas, monospace`;

    // Live sun / moon position along the real-world rising -> zenith -> setting sky arc.
    const isMoon = sky.mode === "moon";
    const celC = sky.celC;
    const celR = sky.celR;
    const cx = gx(celC);
    const cy = gy(celR);
    const breathe = 0.93 + 0.07 * Math.sin(t * 1.15);

    // 1. Soft atmospheric aura behind the Sun / Moon and subtle neutral white glow behind the Torii gate.
    const celAuraR = cell * 15.5 * breathe;
    const celAura = ctx.createRadialGradient(cx, cy, 0, cx, cy, celAuraR);
    celAura.addColorStop(0, sky.glow);
    celAura.addColorStop(0.50, sky.glow.replace(/[\d.]+\)$/, "0.11)"));
    celAura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = celAura;
    ctx.fillRect(0, 0, cw, ch);

    const gateCX = gx(COLS * 0.5);
    const gateCY = gy(ROWS * 0.45);
    const gateAura = ctx.createRadialGradient(gateCX, gateCY, 0, gateCX, gateCY, COLS * cell * 0.68);
    gateAura.addColorStop(0, "rgba(255, 255, 255, 0.24)");
    gateAura.addColorStop(0.55, "rgba(235, 240, 245, 0.08)");
    gateAura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gateAura;
    ctx.fillRect(0, 0, cw, ch);

    // 2. ASCII Sun (day) OR pale gold ASCII Crescent Moon (night) moving along the full sky arc BEHIND the gate.
    const rMin = -PAD_TOP;
    const rMax = ROWS;
    const cMin = -PAD_LEFT;
    const cMax = COLS + PAD_RIGHT;

    if (isMoon) {
      // Dramatic sweeping pale gold crescent moon:
      // wraps behind top-left eave with its inner lower tip peeking through the left window.
      const outerR = 11.4;
      const cutX = 3.8;
      const cutY = -1.6;
      const cutR = 9.4;

      for (let r = rMin; r < rMax; r++) {
        for (let c = cMin; c < cMax; c++) {
          const dc = c - celC;
          const dr = r - celR;
          const dOut = Math.hypot(dc, dr);
          const dCut = Math.hypot(dc - cutX, dr - cutY);
          if (dOut > outerR || dCut < cutR) continue;
          const edge = Math.min(outerR - dOut, dCut - cutR);
          const col = edge > 1.25 ? sky.core : (edge > 0.55 ? sky.mid : sky.outer);
          const glyph = GLYPHS_MOON[Math.floor((1 - Math.min(1, edge / 2.6)) * (GLYPHS_MOON.length - 1))];
          drawAsciiCell(lctx, gx(c), gy(r), cell, col, glyph, 1.0, "#4b3510", 0.34);
        }
      }

      // Subtle balanced starlight specks across both sides of the night sky.
      const stars = [[-8.5, -5.0], [-4.2, -8.5], [15.5, -9.2], [35.0, -7.8], [46.5, -3.5], [44.2, 10.5], [-8.8, 9.2]];
      stars.forEach(([sc, sr], idx) => {
        const tw = 0.30 + 0.70 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.5 + idx * 0.35) + idx * 1.9), 2);
        lctx.fillStyle = idx % 2 === 0 ? "#fff8e2" : "#e8d094";
        lctx.globalAlpha = tw * 0.82;
        lctx.fillText(idx % 3 === 0 ? "+" : ".", gx(sc) + cell * 0.5, gy(sr) + cell * 0.5, cell * 0.95);
      });
    } else {
      // Bold radiant golden-amber ASCII Sun disc matching reference image 3:
      // rises behind the upper-left corner and glows through the left window.
      const sunR = 10.6;
      for (let r = rMin; r < rMax; r++) {
        for (let c = cMin; c < cMax; c++) {
          const dc = c - celC;
          const dr = r - celR;
          const dist = Math.hypot(dc, dr);
          if (dist > sunR) continue;
          const norm = dist / sunR;
          const col = norm < 0.48 ? sky.core : (norm < 0.80 ? sky.mid : sky.outer);
          const glyph = GLYPHS_SUN[Math.min(GLYPHS_SUN.length - 1, Math.floor(norm * GLYPHS_SUN.length * 0.92))];
          drawAsciiCell(lctx, gx(c), gy(r), cell, col, glyph, 1.0, "#4f2700", 0.30);
        }
      }
    }

    // 3. Pure WHITE ASCII Torii gate sitting cleanly IN FRONT of the Sun / Moon.
    for (let r = 0; r < ROWS; r++) {
      const row = TORII_ROWS[r];
      for (let c = 0; c < COLS; c++) {
        if (row[c] !== "#") continue;
        const edgeX = c === 0 || row[c - 1] !== "#" || c === COLS - 1 || row[c + 1] !== "#";
        const edgeY = r === 0 || TORII_ROWS[r - 1][c] !== "#" || r === ROWS - 1 || TORII_ROWS[r + 1][c] !== "#";
        const isEdge = edgeX || edgeY;
        const n = hash(c + 3, r + 7);
        const col = isEdge ? "#edf0f3" : "#ffffff";
        const glyph = GLYPHS_BODY[Math.floor(n * GLYPHS_BODY.length)];

        // Clear any sun/moon pixel directly behind the solid white Torii bars for crisp foreground contrast.
        lctx.clearRect(gx(c), gy(r), cell, cell);
        drawAsciiCell(lctx, gx(c), gy(r), cell, col, glyph, 1.0, "#22262b", 0.16);
      }
    }
    lctx.globalAlpha = 1;

    // 4. Composite sharp ASCII layer + soft additive luminous glow halo (merges naturally into dark canvas).
    ctx.drawImage(layer, 0, 0, cw, ch);

    bctx.save();
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, bloom.width, bloom.height);
    if ("filter" in bctx) bctx.filter = "blur(4.5px)";
    bctx.drawImage(layer, 0, 0, bloom.width, bloom.height);
    bctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.72;
    ctx.drawImage(bloom, 0, 0, cw, ch);
    ctx.restore();
  }

  function loop(now) {
    if (!running || document.hidden) return;
    draw(now);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    draw();
    cancelAnimationFrame(raf);
    if (reducedMotion.matches) {
      running = false;
      return;
    }
    running = true;
    raf = requestAnimationFrame(loop);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && running) loop(performance.now());
  });
  window.addEventListener("resize", () => draw());

  return { draw, start };
}
