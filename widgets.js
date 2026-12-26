// Modular Widgets sidebar:
// - Smooth top-layer slide drawer with @starting-style, allow-discrete, and data-closing exit fallback.
// - Persistent Clock, Open-Meteo Weather, Pomodoro Timer, Web Audio Sound Player, To-Do List, and Quick Notes.

const WIDGET_STORAGE_KEY = "stillwater.widgets.v1";
const WIDGET_DEFS = [
  { id: "clock", label: "Clock" },
  { id: "weather", label: "Weather" },
  { id: "pomodoro", label: "Pomodoro" },
  { id: "sound", label: "Sound" },
  { id: "todo", label: "To-Do" },
  { id: "notes", label: "Notes" }
];

const WEATHER_CODES = {
  0: ["Clear sky", "☀"],
  1: ["Mainly clear", "🌤"],
  2: ["Partly cloudy", "⛅"],
  3: ["Overcast", "☁"],
  45: ["Foggy", "🌫"],
  48: ["Rime fog", "🌫"],
  51: ["Light drizzle", "🌦"],
  53: ["Drizzle", "🌦"],
  55: ["Heavy drizzle", "🌧"],
  61: ["Light rain", "🌧"],
  63: ["Rain", "🌧"],
  65: ["Heavy rain", "⛈"],
  71: ["Light snow", "❄"],
  73: ["Snow", "❄"],
  75: ["Heavy snow", "❄"],
  80: ["Showers", "🌦"],
  81: ["Rain showers", "🌧"],
  82: ["Heavy showers", "⛈"],
  95: ["Thunderstorm", "⚡"],
  96: ["Thunderstorm", "⚡"],
  99: ["Severe storm", "⚡"]
};

const SOUND_TRACKS = [
  { id: "rain", label: "Rain" },
  { id: "ocean", label: "Ocean" },
  { id: "space", label: "Deep Space" },
  { id: "brown", label: "Brown Noise" },
  { id: "chimes", label: "Wind Chimes" }
];

function loadWidgetState() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(WIDGET_STORAGE_KEY));
  } catch {
    raw = null;
  }
  const visible = {};
  const collapsed = {};
  const pinned = {};
  const sizes = {};
  const defaultOrder = WIDGET_DEFS.map((w) => w.id);
  const rawOrder = Array.isArray(raw?.order) ? raw.order.filter((id) => defaultOrder.includes(id)) : [];
  const order = [...rawOrder, ...defaultOrder.filter((id) => !rawOrder.includes(id))];

  for (const w of WIDGET_DEFS) {
    visible[w.id] = typeof raw?.visible?.[w.id] === "boolean" ? raw.visible[w.id] : true;
    collapsed[w.id] = Boolean(raw?.collapsed?.[w.id]);
    const p = raw?.pinned?.[w.id];
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      pinned[w.id] = { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) };
    }
    const sz = raw?.sizes?.[w.id];
    if (sz && (Number.isFinite(sz.w) || Number.isFinite(sz.h))) {
      sizes[w.id] = {
        w: Number.isFinite(sz.w) ? Math.max(220, Math.min(540, Math.round(sz.w))) : null,
        h: Number.isFinite(sz.h) ? Math.max(120, Math.min(640, Math.round(sz.h))) : null
      };
    }
  }
  return {
    visible,
    collapsed,
    pinned,
    sizes,
    sheetWidth: Number.isFinite(raw?.sheetWidth) ? Math.max(320, Math.min(580, Math.round(raw.sheetWidth))) : null,
    order,
    clock24h: Boolean(raw?.clock24h),
    weatherUnit: raw?.weatherUnit === "F" ? "F" : "C",
    weatherPlace: raw?.weatherPlace && typeof raw.weatherPlace.lat === "number" ? raw.weatherPlace : null,
    pomoMins: {
      focus: clampInt(raw?.pomoMins?.focus, 1, 90, 25),
      short: clampInt(raw?.pomoMins?.short, 1, 30, 5),
      long: clampInt(raw?.pomoMins?.long, 5, 60, 15)
    },
    pomoSessions: clampInt(raw?.pomoSessions, 0, 9999, 0),
    soundTrack: SOUND_TRACKS.some((t) => t.id === raw?.soundTrack) ? raw.soundTrack : "rain",
    soundVolume: typeof raw?.soundVolume === "number" ? Math.max(0, Math.min(1, raw.soundVolume)) : 0.45,
    todoFilter: ["all", "active", "done"].includes(raw?.todoFilter) ? raw.todoFilter : "all",
    todos: Array.isArray(raw?.todos)
      ? raw.todos.filter((t) => typeof t?.id === "string" && typeof t?.text === "string").slice(0, 100)
      : [],
    note: typeof raw?.note === "string" ? raw.note.slice(0, 4000) : ""
  };
}

function clampInt(val, min, max, fallback) {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, Math.round(val))) : fallback;
}

function saveWidgetState(state) {
  try {
    localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode failures cleanly.
  }
}

// Self-contained Web Audio API ambient sound synthesizer + timer chime (zero external audio dependencies).
function createAmbientAudio() {
  let ctx = null;
  let master = null;
  let stopFns = [];
  let timerId = null;
  let playing = false;
  let volume = 0.45;
  let currentTrack = "rain";

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function createNoiseBuffer(ac, brownian = false) {
    const len = ac.sampleRate * 3;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (brownian) {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      } else {
        data[i] = white * 0.45;
      }
    }
    return buf;
  }

  function clearNodes() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    for (const fn of stopFns) {
      try { fn(); } catch {}
    }
    stopFns = [];
  }

  function startTrack(trackId) {
    clearNodes();
    const ac = ensureContext();
    if (!ac) return false;
    currentTrack = trackId;

    if (trackId === "rain" || trackId === "brown" || trackId === "ocean") {
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, trackId !== "rain");
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = trackId === "rain" ? "bandpass" : "lowpass";
      filter.frequency.value = trackId === "rain" ? 1300 : trackId === "ocean" ? 420 : 280;
      filter.Q.value = trackId === "rain" ? 0.55 : 0.7;

      const subGain = ac.createGain();
      subGain.gain.value = trackId === "brown" ? 0.65 : trackId === "rain" ? 0.48 : 0.42;

      src.connect(filter);
      filter.connect(subGain);
      subGain.connect(master);
      src.start();
      stopFns.push(() => { src.stop(); src.disconnect(); filter.disconnect(); subGain.disconnect(); });

      if (trackId === "ocean") {
        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.frequency.value = 0.13;
        lfoGain.gain.value = 0.24;
        lfo.connect(lfoGain);
        lfoGain.connect(subGain.gain);
        lfo.start();
        stopFns.push(() => { lfo.stop(); lfo.disconnect(); lfoGain.disconnect(); });
      }
    } else if (trackId === "space") {
      const freqs = [65.41, 98.0, 130.81, 196.0];
      freqs.forEach((f, idx) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = idx % 2 === 0 ? "sine" : "triangle";
        osc.frequency.value = f + (idx - 1.5) * 0.25;
        gain.gain.value = idx === 0 ? 0.20 : 0.08;
        osc.connect(gain);
        gain.connect(master);
        osc.start();
        stopFns.push(() => { osc.stop(); osc.disconnect(); gain.disconnect(); });
      });
    } else if (trackId === "chimes") {
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, true);
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 340;
      const gWind = ac.createGain();
      gWind.gain.value = 0.22;
      src.connect(filter);
      filter.connect(gWind);
      gWind.connect(master);
      src.start();
      stopFns.push(() => { src.stop(); src.disconnect(); filter.disconnect(); gWind.disconnect(); });

      const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const strike = () => {
        if (!playing || !ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = notes[Math.floor(Math.random() * notes.length)];
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 2.5);
      };
      strike();
      timerId = setInterval(strike, 2200);
    }
    playing = true;
    return true;
  }

  function stop() {
    playing = false;
    clearNodes();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
  }

  function playChime() {
    const ac = ensureContext();
    if (!ac) return;
    [659.25, 880.0].forEach((freq, idx) => {
      const now = ac.currentTime + idx * 0.18;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 1.5);
    });
  }

  return {
    toggle(trackId) {
      if (playing && currentTrack === trackId) {
        stop();
        return false;
      }
      return startTrack(trackId);
    },
    switchTrack(trackId) {
      currentTrack = trackId;
      if (playing) startTrack(trackId);
    },
    setVolume,
    isPlaying: () => playing,
    playChime
  };
}

export function initWidgets({ openButton, drawer, pinnedLayer }) {
  const sheet = drawer.querySelector(".widgets-sheet");
  const backdrop = drawer.querySelector("[data-widgets-backdrop]");
  const closeButton = drawer.querySelector("[data-widgets-close]");
  const chipsContainer = drawer.querySelector(".widgets-chips");
  const bodyContainer = drawer.querySelector(".widgets-body");
  const bgLandmarks = document.querySelectorAll("header.top, main, footer, #pinned-widgets");
  const state = loadWidgetState();
  const audio = createAmbientAudio();
  audio.setVolume(state.soundVolume);

  let pomoRunning = false;
  let suppressBackdropClick = false;
  const isDrawerOpen = () => drawer.classList.contains("is-open");

  // Helpful subtle drag hint beneath toggle chips
  const hint = document.createElement("p");
  hint.className = "widgets-hint";
  hint.textContent = "Drag any widget onto the page, or click ▾ to drop down.";
  sheet.insertBefore(hint, bodyContainer);

  function syncTriggerBadge() {
    openButton.classList.toggle("has-active", audio.isPlaying() || pomoRunning);
  }

  function setBackgroundInert(flag) {
    for (const el of bgLandmarks) el.inert = flag;
  }

  function openDrawer() {
    drawer.inert = false;
    drawer.setAttribute("aria-hidden", "false");
    drawer.classList.add("is-open");
    setBackgroundInert(true);
    openButton.setAttribute("aria-expanded", "true");
    closeButton.focus({ preventScroll: true });
  }

  function closeDrawer() {
    if (!isDrawerOpen()) return;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    drawer.inert = true;
    setBackgroundInert(false);
    openButton.setAttribute("aria-expanded", "false");
    openButton.focus({ preventScroll: true });
  }

  openButton.addEventListener("click", () => {
    if (isDrawerOpen()) closeDrawer();
    else openDrawer();
  });
  closeButton.addEventListener("click", closeDrawer);
  backdrop.addEventListener("click", () => {
    if (suppressBackdropClick) {
      suppressBackdropClick = false;
      return;
    }
    closeDrawer();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isDrawerOpen()) {
      event.preventDefault();
      closeDrawer();
    }
  });

  const cards = new Map();
  const stubs = new Map();
  const pinBtns = new Map();
  const collapseBtns = new Map();

  function clampPinnedPx(card, pxX, pxY) {
    const w = card.offsetWidth || 292;
    const h = card.offsetHeight || 120;
    const maxX = Math.max(12, window.innerWidth - w - 12);
    const maxY = Math.max(12, window.innerHeight - h - 12);
    return {
      x: Math.max(12, Math.min(maxX, pxX)),
      y: Math.max(12, Math.min(maxY, pxY)),
      maxX,
      maxY
    };
  }

  function applyPinnedCoords(id, card) {
    const p = state.pinned[id];
    if (!p) return;
    const w = card.offsetWidth || 292;
    const h = card.offsetHeight || 120;
    const maxX = Math.max(12, window.innerWidth - w - 12);
    const maxY = Math.max(12, window.innerHeight - h - 12);
    const pxX = Math.round(12 + p.x * Math.max(0, maxX - 12));
    const pxY = Math.round(12 + p.y * Math.max(0, maxY - 12));
    card.style.left = `${pxX}px`;
    card.style.top = `${pxY}px`;
  }

  function syncPlacement() {
    // Keep sidebar cards/stubs cleanly ordered while mounting pinned cards onto #pinned-widgets.
    for (const id of state.order) {
      const card = cards.get(id);
      const stub = stubs.get(id);
      if (!card || !stub) continue;
      const isVis = Boolean(state.visible[id]);
      const isPinned = Boolean(state.pinned[id]) && isVis;
      const pinBtn = pinBtns.get(id);
      const colBtn = collapseBtns.get(id);
      const isCollapsed = Boolean(state.collapsed[id]);

      card.classList.toggle("is-collapsed", isCollapsed);
      if (colBtn) {
        colBtn.setAttribute("aria-expanded", String(!isCollapsed));
        colBtn.title = isCollapsed ? "Drop down widget" : "Collapse widget";
      }

      if (isPinned) {
        card.hidden = false;
        card.classList.add("is-floating");
        const sz = state.sizes[id];
        card.style.width = sz?.w ? `${sz.w}px` : "";
        card.style.minHeight = (!isCollapsed && sz?.h) ? `${sz.h}px` : "";
        if (pinBtn) {
          pinBtn.textContent = "↩";
          pinBtn.title = "Return to sidebar";
          pinBtn.setAttribute("aria-label", `Return ${id} to sidebar`);
        }
        pinnedLayer.append(card);
        applyPinnedCoords(id, card);
        stub.hidden = false;
        bodyContainer.append(stub);
      } else {
        card.classList.remove("is-floating");
        card.style.left = "";
        card.style.top = "";
        card.style.width = "";
        const sz = state.sizes[id];
        card.style.minHeight = (!isCollapsed && sz?.h) ? `${sz.h}px` : "";
        card.hidden = !isVis;
        if (pinBtn) {
          pinBtn.textContent = "↗";
          pinBtn.title = "Drop onto UI";
          pinBtn.setAttribute("aria-label", `Drop ${id} onto UI`);
        }
        stub.hidden = true;
        bodyContainer.append(card);
      }
    }
  }

  for (const def of WIDGET_DEFS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "widget-chip";
    chip.textContent = def.label;
    chip.setAttribute("aria-pressed", String(state.visible[def.id]));
    chip.addEventListener("click", () => {
      state.visible[def.id] = !state.visible[def.id];
      chip.setAttribute("aria-pressed", String(state.visible[def.id]));
      saveWidgetState(state);
      syncPlacement();
    });
    chipsContainer.append(chip);
  }

  function pinWidgetAt(id, pxX, pxY) {
    const card = cards.get(id);
    if (!card) return;
    card.classList.add("is-floating");
    pinnedLayer.append(card);
    const { x, y, maxX, maxY } = clampPinnedPx(card, pxX, pxY);
    state.pinned[id] = {
      x: maxX > 12 ? (x - 12) / (maxX - 12) : 0,
      y: maxY > 12 ? (y - 12) / (maxY - 12) : 0
    };
    saveWidgetState(state);
    syncPlacement();
  }

  function unpinWidget(id) {
    delete state.pinned[id];
    saveWidgetState(state);
    syncPlacement();
  }

  function makeCard(id, title, actionEl) {
    const card = document.createElement("section");
    card.className = `widget-card widget-${id}`;
    card.dataset.widgetId = id;

    const head = document.createElement("header");
    head.className = "widget-head";
    const grip = document.createElement("span");
    grip.className = "widget-grip";
    grip.setAttribute("aria-hidden", "true");
    grip.textContent = "⋮⋮";
    const h3 = document.createElement("h3");
    h3.textContent = title;

    const headActions = document.createElement("div");
    headActions.className = "widget-head-actions";
    if (actionEl) headActions.append(actionEl);

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "widget-icon-btn widget-collapse-btn";
    collapseBtn.textContent = "▾";
    collapseBtn.setAttribute("aria-label", `Toggle ${title}`);
    collapseBtn.addEventListener("click", () => {
      state.collapsed[id] = !state.collapsed[id];
      saveWidgetState(state);
      syncPlacement();
    });
    collapseBtns.set(id, collapseBtn);

    const pinBtn = document.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "widget-icon-btn widget-pin-btn";
    pinBtn.addEventListener("click", () => {
      if (state.pinned[id]) {
        unpinWidget(id);
      } else {
        // Place nicely along right/left edge without covering center search box.
        const idx = Object.keys(state.pinned).length;
        const pxX = window.innerWidth - 316 - (idx % 2) * 20;
        const pxY = 82 + (idx % 4) * 140;
        pinWidgetAt(id, pxX, pxY);
        closeDrawer();
      }
    });
    pinBtns.set(id, pinBtn);

    headActions.append(collapseBtn, pinBtn);
    head.append(grip, h3, headActions);
    card.append(head);

    // Sidebar stub shown when widget is dropped onto the main UI canvas.
    const stub = document.createElement("div");
    stub.className = "widget-pinned-stub";
    stub.hidden = true;
    const stubTxt = document.createElement("span");
    stubTxt.textContent = `${title} is on the UI`;
    const recallBtn = document.createElement("button");
    recallBtn.type = "button";
    recallBtn.className = "widget-mini";
    recallBtn.textContent = "Return";
    recallBtn.addEventListener("click", () => unpinWidget(id));
    stub.append(stubTxt, recallBtn);

    // Unified pointer drag: reorder inside sidebar, drop onto main UI canvas, or move floating card!
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button, input, select, a")) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const rect = card.getBoundingClientRect();
      const grabX = startX - rect.left;
      const grabY = startY - rect.top;
      const wasPinned = Boolean(state.pinned[id]);
      let dragging = false;
      let placeholder = null;

      function onMove(ev) {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragging && dist < 6) return;
        if (!dragging) {
          dragging = true;
          card.style.width = `${rect.width}px`;
          card.classList.add("is-dragging");
          if (!wasPinned) {
            placeholder = document.createElement("div");
            placeholder.className = "widget-drag-placeholder";
            placeholder.style.height = `${rect.height}px`;
            card.after(placeholder);
          }
        }

        const nx = ev.clientX - grabX;
        const ny = ev.clientY - grabY;
        card.style.left = `${nx}px`;
        card.style.top = `${ny}px`;

        if (!wasPinned && isDrawerOpen()) {
          const sRect = sheet.getBoundingClientRect();
          const overUI = ev.clientX < sRect.left - 16;
          drawer.toggleAttribute("data-drop-ready", overUI);
          if (!overUI && placeholder) {
            // Reorder placeholder among visible unpinned sidebar cards
            const siblings = [...bodyContainer.querySelectorAll(".widget-card:not(.is-dragging):not([hidden])")];
            let placed = false;
            for (const sib of siblings) {
              const b = sib.getBoundingClientRect();
              if (ev.clientY < b.top + b.height * 0.5) {
                bodyContainer.insertBefore(placeholder, sib);
                placed = true;
                break;
              }
            }
            if (!placed) bodyContainer.append(placeholder);
          }
        }
      }

      function onEnd(ev) {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onEnd);
        window.removeEventListener("pointercancel", onEnd);
        if (!dragging) return;

        suppressBackdropClick = true;
        setTimeout(() => { suppressBackdropClick = false; }, 60);
        drawer.removeAttribute("data-drop-ready");
        card.classList.remove("is-dragging");
        card.style.width = "";

        const dropX = ev.clientX - grabX;
        const dropY = ev.clientY - grabY;

        if (wasPinned) {
          if (placeholder) placeholder.remove();
          pinWidgetAt(id, dropX, dropY);
          return;
        }

        const sRect = sheet.getBoundingClientRect();
        if (isDrawerOpen() && ev.clientX < sRect.left - 16) {
          if (placeholder) placeholder.remove();
          pinWidgetAt(id, dropX, dropY);
          closeDrawer();
        } else {
          if (placeholder) {
            placeholder.replaceWith(card);
            // Persist updated sidebar card order
            const nextOrder = [];
            for (const el of bodyContainer.children) {
              const wid = el.dataset?.widgetId || [...stubs.entries()].find(([, st]) => st === el)?.[0];
              if (wid && !nextOrder.includes(wid)) nextOrder.push(wid);
            }
            for (const wid of state.order) if (!nextOrder.includes(wid)) nextOrder.push(wid);
            state.order = nextOrder;
            saveWidgetState(state);
          }
          syncPlacement();
        }
      }

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onEnd);
      window.addEventListener("pointercancel", onEnd);
    });

    cards.set(id, card);
    stubs.set(id, stub);
    bodyContainer.append(card);
    return card;
  }

  // 1. Clock Widget
  {
    const fmtBtn = document.createElement("button");
    fmtBtn.type = "button";
    fmtBtn.className = "widget-mini";
    fmtBtn.textContent = state.clock24h ? "24h" : "12h";
    const card = makeCard("clock", "Clock", fmtBtn);

    const timeEl = document.createElement("div");
    timeEl.className = "clock-time";
    const dateEl = document.createElement("div");
    dateEl.className = "clock-date";
    const worldEl = document.createElement("div");
    worldEl.className = "clock-world";
    card.append(timeEl, dateEl, worldEl);

    const zones = [
      { label: "UTC", tz: "UTC" },
      { label: "TYO", tz: "Asia/Tokyo" },
      { label: "NYC", tz: "America/New_York" }
    ];

    function tickClock() {
      const now = new Date();
      timeEl.textContent = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: !state.clock24h
      });
      dateEl.textContent = now.toLocaleDateString([], {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric"
      });
      worldEl.replaceChildren(...zones.map((z) => {
        const span = document.createElement("span");
        const t = now.toLocaleTimeString([], {
          timeZone: z.tz,
          hour: "2-digit",
          minute: "2-digit",
          hour12: !state.clock24h
        });
        span.textContent = `${z.label} ${t}`;
        return span;
      }));
    }

    fmtBtn.addEventListener("click", () => {
      state.clock24h = !state.clock24h;
      fmtBtn.textContent = state.clock24h ? "24h" : "12h";
      saveWidgetState(state);
      tickClock();
    });
    tickClock();
    setInterval(tickClock, 1000);
  }

  // 2. Weather Widget (Redesigned sleek atmospheric card + 3-tile metrics + hourly strip)
  {
    const headTools = document.createElement("div");
    headTools.className = "wx-head-tools";
    const searchToggleBtn = document.createElement("button");
    searchToggleBtn.type = "button";
    searchToggleBtn.className = "widget-mini";
    searchToggleBtn.textContent = "City";
    searchToggleBtn.title = "Change city";
    const locHeaderBtn = document.createElement("button");
    locHeaderBtn.type = "button";
    locHeaderBtn.className = "widget-mini";
    locHeaderBtn.textContent = "Locate";
    locHeaderBtn.title = "Use current location";
    const unitBtn = document.createElement("button");
    unitBtn.type = "button";
    unitBtn.className = "widget-mini";
    unitBtn.textContent = `°${state.weatherUnit}`;
    headTools.append(searchToggleBtn, locHeaderBtn, unitBtn);

    const card = makeCard("weather", "Weather", headTools);

    const form = document.createElement("form");
    form.className = "weather-search";
    form.hidden = true;
    const cityInput = document.createElement("input");
    cityInput.type = "text";
    cityInput.placeholder = "Enter city name…";
    cityInput.setAttribute("aria-label", "Search city for weather");
    const searchBtn = document.createElement("button");
    searchBtn.type = "submit";
    searchBtn.className = "widget-btn primary-chip";
    searchBtn.textContent = "Go";
    form.append(cityInput, searchBtn);

    const view = document.createElement("div");
    view.className = "wx-body";
    view.textContent = "Loading weather…";
    card.append(form, view);

    let lastData = null;

    function formatTemp(c, withUnit = true) {
      const val = state.weatherUnit === "F" ? Math.round(c * 9 / 5 + 32) : Math.round(c);
      return withUnit ? `${val}°${state.weatherUnit}` : `${val}°`;
    }

    function weatherTone(code) {
      if (code <= 1) return "clear";
      if (code <= 3 || code === 45 || code === 48) return "cloud";
      if (code >= 71 && code <= 77) return "snow";
      return "rain";
    }

    function renderWeather() {
      if (!lastData) return;
      const { name, cur, hi, lo, hourly } = lastData;
      const [desc, icon] = WEATHER_CODES[cur.weather_code] || ["Weather", "🌡"];
      card.dataset.wxTone = weatherTone(cur.weather_code);
      view.replaceChildren();

      const hero = document.createElement("div");
      hero.className = "wx-hero";
      const iconEl = document.createElement("div");
      iconEl.className = "wx-icon";
      iconEl.setAttribute("aria-hidden", "true");
      iconEl.textContent = icon;
      const tempEl = document.createElement("div");
      tempEl.className = "wx-temp";
      tempEl.textContent = formatTemp(cur.temperature_2m, false);
      const info = document.createElement("div");
      info.className = "wx-info";
      const cityEl = document.createElement("div");
      cityEl.className = "wx-city";
      cityEl.textContent = name;
      const condEl = document.createElement("div");
      condEl.className = "wx-cond";
      condEl.textContent = `${desc} · Feels ${formatTemp(cur.apparent_temperature, false)}`;
      info.append(cityEl, condEl);
      hero.append(iconEl, tempEl, info);

      const metrics = document.createElement("div");
      metrics.className = "wx-metrics";
      const metricItems = [
        ["Humidity", `${cur.relative_humidity_2m}%`],
        ["Wind", `${Math.round(cur.wind_speed_10m)} km/h`],
        ["H / L", `${formatTemp(hi, false)} / ${formatTemp(lo, false)}`]
      ];
      for (const [lbl, val] of metricItems) {
        const box = document.createElement("div");
        box.className = "wx-metric";
        const k = document.createElement("span");
        k.textContent = lbl;
        const v = document.createElement("strong");
        v.textContent = val;
        box.append(k, v);
        metrics.append(box);
      }

      view.append(hero, metrics);

      if (hourly?.length) {
        const strip = document.createElement("div");
        strip.className = "wx-hourly";
        for (const slot of hourly) {
          const cell = document.createElement("div");
          cell.className = "wx-hour";
          const [, hIcon] = WEATHER_CODES[slot.code] || ["", "🌡"];
          const tEl = document.createElement("span");
          tEl.textContent = slot.label;
          const icEl = document.createElement("span");
          icEl.className = "wx-h-icon";
          icEl.textContent = hIcon;
          const tmpEl = document.createElement("strong");
          tmpEl.textContent = formatTemp(slot.temp, false);
          cell.append(tEl, icEl, tmpEl);
          strip.append(cell);
        }
        view.append(strip);
      }
    }

    async function fetchWeatherByCoords(lat, lon, label) {
      view.textContent = "Updating weather…";
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto`;
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();

        // Pick 4 upcoming forecast slots (+3h, +6h, +9h, +12h from current time)
        const nowIso = data.current?.time?.slice(0, 13) || "";
        const times = data.hourly?.time || [];
        let startIdx = times.findIndex((t) => t.slice(0, 13) >= nowIso);
        if (startIdx < 0) startIdx = 0;
        const hourly = [];
        for (const offset of [3, 6, 9, 12]) {
          const idx = startIdx + offset;
          if (idx < times.length) {
            hourly.push({
              label: times[idx].slice(11, 16),
              temp: data.hourly.temperature_2m[idx],
              code: data.hourly.weather_code[idx]
            });
          }
        }

        lastData = {
          name: label,
          cur: data.current,
          hi: data.daily.temperature_2m_max[0],
          lo: data.daily.temperature_2m_min[0],
          hourly
        };
        state.weatherPlace = { lat, lon, name: label };
        saveWidgetState(state);
        renderWeather();
      } catch {
        view.textContent = "Weather unavailable offline. Click City to retry.";
      }
    }

    async function geocodeCity(queryText) {
      const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(queryText)}&count=1&language=en&format=json`);
      if (!geo.ok) throw new Error(`HTTP ${geo.status}`);
      const data = await geo.json();
      return data.results?.[0] || null;
    }

    searchToggleBtn.addEventListener("click", () => {
      form.hidden = !form.hidden;
      if (!form.hidden) cityInput.focus();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = cityInput.value.trim();
      if (!q) return;
      view.textContent = `Finding ${q}…`;
      try {
        const hit = await geocodeCity(q);
        if (!hit) {
          view.textContent = `No match for "${q}".`;
          return;
        }
        form.hidden = true;
        const label = [hit.name, hit.country_code].filter(Boolean).join(", ");
        await fetchWeatherByCoords(hit.latitude, hit.longitude, label);
      } catch {
        view.textContent = "Weather lookup unavailable offline.";
      }
    });

    locHeaderBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        view.textContent = "Geolocation unsupported. Click City instead.";
        return;
      }
      view.textContent = "Locating…";
      navigator.geolocation.getCurrentPosition(
        (pos) => fetchWeatherByCoords(pos.coords.latitude, pos.coords.longitude, "Local"),
        () => {
          form.hidden = false;
          view.textContent = "Location denied — search a city above.";
        },
        { timeout: 8000 }
      );
    });

    unitBtn.addEventListener("click", () => {
      state.weatherUnit = state.weatherUnit === "C" ? "F" : "C";
      unitBtn.textContent = `°${state.weatherUnit}`;
      saveWidgetState(state);
      renderWeather();
    });

    if (state.weatherPlace) {
      fetchWeatherByCoords(state.weatherPlace.lat, state.weatherPlace.lon, state.weatherPlace.name);
    } else {
      // Auto-resolve city from browser IANA timezone (e.g. Asia/Calcutta -> Kolkata, America/New_York -> New York)
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      let guess = (tz.split("/").pop() || "London").replace(/_/g, " ");
      if (guess === "Calcutta") guess = "Kolkata";
      geocodeCity(guess)
        .then((hit) => hit
          ? fetchWeatherByCoords(hit.latitude, hit.longitude, [hit.name, hit.country_code].filter(Boolean).join(", "))
          : fetchWeatherByCoords(51.5072, -0.1276, "London, GB"))
        .catch(() => {
          view.textContent = "Search a city or tap Locate for live weather.";
        });
    }
  }

  // 3. Pomodoro Timer Widget
  {
    const sessBadge = document.createElement("span");
    sessBadge.className = "pomo-badge";
    const card = makeCard("pomodoro", "Pomodoro", sessBadge);

    const modes = document.createElement("div");
    modes.className = "pomo-modes";
    const modeDefs = [
      { id: "focus", label: "Focus" },
      { id: "short", label: "Short Break" },
      { id: "long", label: "Long Break" }
    ];
    let mode = "focus";
    let totalSec = state.pomoMins.focus * 60;
    let remainingSec = totalSec;
    let timerHandle = null;

    const ringWrap = document.createElement("div");
    ringWrap.className = "pomo-ring-wrap";
    const r = 42;
    const circ = 2 * Math.PI * r;
    ringWrap.innerHTML = `<svg class="pomo-svg" viewBox="0 0 100 100" aria-hidden="true">
      <circle class="pomo-track" cx="50" cy="50" r="${r}"/>
      <circle class="pomo-prog" cx="50" cy="50" r="${r}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="0"/>
    </svg>`;
    const timeReadout = document.createElement("div");
    timeReadout.className = "pomo-time";
    const progCircle = ringWrap.querySelector(".pomo-prog");
    ringWrap.append(timeReadout);

    const controls = document.createElement("div");
    controls.className = "pomo-controls";
    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "widget-btn";
    minusBtn.textContent = "-1m";
    const startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "widget-btn primary-chip";
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "widget-btn";
    resetBtn.textContent = "Reset";
    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "widget-btn";
    plusBtn.textContent = "+1m";
    controls.append(minusBtn, startBtn, resetBtn, plusBtn);

    card.append(modes, ringWrap, controls);

    const modeButtons = new Map();
    function updatePomoUI() {
      const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
      const ss = String(remainingSec % 60).padStart(2, "0");
      timeReadout.textContent = `${mm}:${ss}`;
      const frac = totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0;
      progCircle.style.strokeDashoffset = (circ * (1 - frac)).toFixed(2);
      startBtn.textContent = pomoRunning ? "Pause" : "Start";
      minusBtn.disabled = pomoRunning;
      plusBtn.disabled = pomoRunning;
      sessBadge.textContent = `${state.pomoSessions} done`;
      for (const [id, btn] of modeButtons) {
        btn.setAttribute("aria-pressed", String(id === mode));
      }
      syncTriggerBadge();
    }

    function stopPomo() {
      pomoRunning = false;
      if (timerHandle) {
        clearInterval(timerHandle);
        timerHandle = null;
      }
      updatePomoUI();
    }

    function setMode(next) {
      stopPomo();
      mode = next;
      totalSec = state.pomoMins[mode] * 60;
      remainingSec = totalSec;
      updatePomoUI();
    }

    for (const m of modeDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "widget-chip";
      btn.textContent = m.label;
      btn.addEventListener("click", () => setMode(m.id));
      modeButtons.set(m.id, btn);
      modes.append(btn);
    }

    startBtn.addEventListener("click", () => {
      if (pomoRunning) {
        stopPomo();
        return;
      }
      if (remainingSec <= 0) remainingSec = totalSec;
      pomoRunning = true;
      updatePomoUI();
      timerHandle = setInterval(() => {
        remainingSec = Math.max(0, remainingSec - 1);
        if (remainingSec === 0) {
          stopPomo();
          audio.playChime();
          if (mode === "focus") {
            state.pomoSessions += 1;
            saveWidgetState(state);
          }
          updatePomoUI();
          return;
        }
        updatePomoUI();
      }, 1000);
    });

    resetBtn.addEventListener("click", () => setMode(mode));
    minusBtn.addEventListener("click", () => {
      state.pomoMins[mode] = clampInt(state.pomoMins[mode] - 1, 1, 90, 25);
      saveWidgetState(state);
      setMode(mode);
    });
    plusBtn.addEventListener("click", () => {
      state.pomoMins[mode] = clampInt(state.pomoMins[mode] + 1, 1, 90, 25);
      saveWidgetState(state);
      setMode(mode);
    });

    updatePomoUI();
  }

  // 4. Ambient Sound Player Widget
  {
    const statusPill = document.createElement("span");
    statusPill.className = "sound-status";
    const card = makeCard("sound", "Sound Player", statusPill);

    const trackGrid = document.createElement("div");
    trackGrid.className = "sound-tracks";
    const trackBtns = new Map();

    const controls = document.createElement("div");
    controls.className = "sound-controls";
    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "widget-btn primary-chip";
    const volLabel = document.createElement("label");
    volLabel.className = "sound-vol";
    volLabel.textContent = "Vol";
    const volInput = document.createElement("input");
    volInput.type = "range";
    volInput.min = "0";
    volInput.max = "1";
    volInput.step = "0.02";
    volInput.value = String(state.soundVolume);
    volInput.setAttribute("aria-label", "Sound player volume");
    volLabel.append(volInput);
    controls.append(playBtn, volLabel);
    card.append(trackGrid, controls);

    function updateSoundUI() {
      const playing = audio.isPlaying();
      playBtn.textContent = playing ? "Pause" : "Play";
      statusPill.textContent = playing ? "Playing" : "Off";
      statusPill.classList.toggle("active", playing);
      for (const [id, btn] of trackBtns) {
        btn.setAttribute("aria-pressed", String(id === state.soundTrack));
      }
      syncTriggerBadge();
    }

    for (const tr of SOUND_TRACKS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "widget-chip";
      btn.textContent = tr.label;
      btn.addEventListener("click", () => {
        if (state.soundTrack === tr.id) {
          audio.toggle(tr.id);
        } else {
          state.soundTrack = tr.id;
          saveWidgetState(state);
          if (!audio.isPlaying()) audio.toggle(tr.id);
          else audio.switchTrack(tr.id);
        }
        updateSoundUI();
      });
      trackBtns.set(tr.id, btn);
      trackGrid.append(btn);
    }

    playBtn.addEventListener("click", () => {
      audio.toggle(state.soundTrack);
      updateSoundUI();
    });

    volInput.addEventListener("input", () => {
      state.soundVolume = volInput.valueAsNumber;
      audio.setVolume(state.soundVolume);
      saveWidgetState(state);
    });

    updateSoundUI();
  }

  // 5. To-Do List Widget
  {
    const countSpan = document.createElement("span");
    countSpan.className = "todo-count";
    const card = makeCard("todo", "To-Do List", countSpan);

    const form = document.createElement("form");
    form.className = "todo-form";
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 120;
    input.placeholder = "Add a task…";
    input.setAttribute("aria-label", "New task");
    const addBtn = document.createElement("button");
    addBtn.type = "submit";
    addBtn.className = "widget-btn primary-chip";
    addBtn.textContent = "＋";
    addBtn.setAttribute("aria-label", "Add task");
    form.append(input, addBtn);

    const filterBar = document.createElement("div");
    filterBar.className = "todo-filters";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "widget-mini";
    clearBtn.textContent = "Clear done";

    const list = document.createElement("ul");
    list.className = "todo-list";
    card.append(form, filterBar, list);

    const filterBtns = new Map();
    for (const f of ["all", "active", "done"]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "widget-chip";
      btn.textContent = f[0].toUpperCase() + f.slice(1);
      btn.addEventListener("click", () => {
        state.todoFilter = f;
        saveWidgetState(state);
        renderTodos();
      });
      filterBtns.set(f, btn);
      filterBar.append(btn);
    }
    filterBar.append(clearBtn);

    function renderTodos() {
      const remaining = state.todos.filter((t) => !t.done).length;
      const doneCount = state.todos.length - remaining;
      countSpan.textContent = `${remaining} left`;
      clearBtn.hidden = doneCount === 0;
      for (const [f, btn] of filterBtns) {
        btn.setAttribute("aria-pressed", String(state.todoFilter === f));
      }

      const shown = state.todos.filter((t) => (
        state.todoFilter === "all" ? true : state.todoFilter === "active" ? !t.done : t.done
      ));
      list.replaceChildren();
      if (!shown.length) {
        const empty = document.createElement("li");
        empty.className = "todo-empty";
        empty.textContent = state.todos.length ? "No tasks in this view." : "Nothing queued yet.";
        list.append(empty);
        return;
      }

      for (const item of shown) {
        const li = document.createElement("li");
        li.className = item.done ? "is-done" : "";
        const label = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = Boolean(item.done);
        cb.addEventListener("change", () => {
          item.done = cb.checked;
          saveWidgetState(state);
          renderTodos();
        });
        const span = document.createElement("span");
        span.textContent = item.text;
        label.append(cb, span);

        const del = document.createElement("button");
        del.type = "button";
        del.className = "todo-del";
        del.textContent = "×";
        del.setAttribute("aria-label", `Delete ${item.text}`);
        del.addEventListener("click", () => {
          state.todos = state.todos.filter((t) => t.id !== item.id);
          saveWidgetState(state);
          renderTodos();
        });
        li.append(label, del);
        list.append(li);
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      state.todos.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, done: false });
      input.value = "";
      saveWidgetState(state);
      renderTodos();
    });

    clearBtn.addEventListener("click", () => {
      state.todos = state.todos.filter((t) => !t.done);
      saveWidgetState(state);
      renderTodos();
    });

    renderTodos();
  }

  // 6. Quick Notes Widget
  {
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "widget-mini";
    clearBtn.textContent = "Clear";
    const card = makeCard("notes", "Quick Notes", clearBtn);

    const ta = document.createElement("textarea");
    ta.className = "notes-area";
    ta.rows = 3;
    ta.maxLength = 4000;
    ta.placeholder = "Jot a thought…";
    ta.setAttribute("aria-label", "Quick notes");
    ta.value = state.note;
    card.append(ta);

    ta.addEventListener("input", () => {
      state.note = ta.value;
      saveWidgetState(state);
    });
    clearBtn.addEventListener("click", () => {
      ta.value = "";
      state.note = "";
      saveWidgetState(state);
    });
  }

  // Wrap each widget's body after its header inside a collapsible grid container and add corner resize handle.
  for (const [id, card] of cards) {
    const children = [...card.children].slice(1);
    const collapse = document.createElement("div");
    collapse.className = "widget-collapse";
    const inner = document.createElement("div");
    inner.className = "widget-inner";
    inner.append(...children);
    collapse.append(inner);

    const resizeBtn = document.createElement("button");
    resizeBtn.type = "button";
    resizeBtn.className = "widget-resize";
    resizeBtn.title = "Drag to resize · Double-click to reset";
    resizeBtn.setAttribute("aria-label", `Resize ${id} panel`);

    resizeBtn.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      delete state.sizes[id];
      saveWidgetState(state);
      syncPlacement();
    });

    resizeBtn.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const rect = card.getBoundingClientRect();
      const isFloating = Boolean(state.pinned[id]);
      card.classList.add("is-resizing");

      function onMove(ev) {
        const nextH = Math.max(120, Math.min(640, Math.round(rect.height + (ev.clientY - startY))));
        card.style.minHeight = `${nextH}px`;
        if (isFloating) {
          const maxW = Math.min(540, window.innerWidth - rect.left - 12);
          const nextW = Math.max(220, Math.min(maxW, Math.round(rect.width + (ev.clientX - startX))));
          card.style.width = `${nextW}px`;
        }
      }

      function onUp(ev) {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        card.classList.remove("is-resizing");
        const nextH = Math.max(120, Math.min(640, Math.round(rect.height + (ev.clientY - startY))));
        const nextW = isFloating
          ? Math.max(220, Math.min(Math.min(540, window.innerWidth - rect.left - 12), Math.round(rect.width + (ev.clientX - startX))))
          : (state.sizes[id]?.w ?? null);
        state.sizes[id] = { w: nextW, h: nextH };
        saveWidgetState(state);
        syncPlacement();
      }

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });

    card.append(collapse, resizeBtn);
  }

  // Also allow adjusting the Widgets sidebar width smoothly via its left border handle.
  if (state.sheetWidth) sheet.style.width = `min(${state.sheetWidth}px, 92vw)`;
  const edgeHandle = document.createElement("div");
  edgeHandle.className = "widgets-edge-resize";
  edgeHandle.title = "Drag to resize sidebar · Double-click to reset";
  sheet.append(edgeHandle);
  edgeHandle.addEventListener("dblclick", () => {
    state.sheetWidth = null;
    sheet.style.width = "";
    saveWidgetState(state);
  });
  edgeHandle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = sheet.getBoundingClientRect().width;
    function onMove(ev) {
      const nextW = Math.max(320, Math.min(580, Math.round(startW + (startX - ev.clientX))));
      sheet.style.width = `min(${nextW}px, 92vw)`;
    }
    function onUp(ev) {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      state.sheetWidth = Math.max(320, Math.min(580, Math.round(startW + (startX - ev.clientX))));
      saveWidgetState(state);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });

  window.addEventListener("resize", () => {
    for (const [id, card] of cards) {
      if (state.pinned[id]) applyPinnedCoords(id, card);
    }
  });

  syncPlacement();
}
