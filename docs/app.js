// SPDX-License-Identifier: MIT
// UI controller for the 8BitDo Ultimate 2 Patcher WebHID flasher, live tuning, and diagnostics.

import {
  APP_START,
  BOOTLOADER_SHA256,
  BOOT_PID,
  BootPadWebHID,
  ERASE_END,
  FULL_FLASH_SIZE,
  IMAGE_SIZE,
  LOGICAL_PID,
  METADATA_LEN,
  METADATA_START,
  SECTOR_SIZE,
  STOCK_IMAGE_SHA256,
  TAIL_SIZE,
  TunePadWebHID,
  VID,
  WRITE_CHUNK,
  applyPatchObject,
  bytesEqual,
  bytesToHex,
  decodeHomeRingCfg,
  detectControllerMode,
  detectInstalledConfig,
  expectedSectorBytes,
  isAllBytes,
  loadStockImage,
  parseHomeRingOption,
  parseMotionReport,
  sha256Hex,
  validateAndFixImage,
  validateUpdateMetadata,
} from "./u2w_boot.js";
import { deleteBackup, listBackups, saveBackup } from "./storage.js";

const $ = (id) => document.getElementById(id);

const ACCENT = "#3fc8b4";
const XBOX_CODE_NAMES = {
  1: "Series X|S",
  2: "Elite 2",
  3: "Elite 2 Legacy",
};
const WIRED_MODE_NAMES = ["XInput", "D-Input", "Switch"];
const SLOT_NAMES = ["Up", "Down", "Left", "Right"];
const NINTENDO_VID = 0x057e;

// Exact padok/8bit-modkit animated controller SVG: offset sticks, d-pad lower left, ABXY upper right, Home ring.
const svgStick = (x, y, k) => `<circle cx="${x}" cy="${y}" r="19" fill="#1c2026"/><g data-k="${k}"><circle cx="${x}" cy="${y}" r="13.5" fill="#4b525c"/><circle cx="${x}" cy="${y}" r="9" fill="#424851"/></g>`;
const svgFace = (x, y, t) => `<circle data-k="${t}" cx="${x}" cy="${y}" r="8.6" fill="#4b525c"/><text x="${x}" y="${y + 2.9}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#b9c0c9" font-family="-apple-system,sans-serif">${t}</text>`;
const padSvg = (led, dim, gradient = "g") => `<svg viewBox="0 0 300 172" fill="none" role="img" aria-label="Controller"><defs><linearGradient id="${gradient}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4049"/><stop offset="1" stop-color="#2a2f36"/></linearGradient></defs>
<path data-k="LB" d="M66 32c7-11 29-14 41-9" stroke="#454b54" stroke-width="9" stroke-linecap="round"/><path data-k="RB" d="M234 32c-7-11-29-14-41-9" stroke="#454b54" stroke-width="9" stroke-linecap="round"/>
<path d="M105 24L195 24C217.5 22 235.5 26 245.4 36C259.8 52 267 92 265.2 128C263.4 160 241.8 170 231 156C223.8 146 216.6 132 198.6 128L101.4 128C83.4 132 76.2 146 69 156C58.2 170 36.6 160 34.8 128C33 92 40.2 52 54.6 36C64.5 26 82.5 22 105 24Z" fill="url(#${gradient})" stroke="#4d545e" stroke-width="1.5" ${dim ? 'stroke-dasharray="5 4"' : ""}/>
${svgStick(81, 62, "LS")}${svgStick(182, 100, "RS")}
<circle cx="118" cy="100" r="20" fill="#30353d"/><path d="M112.5 85h11v9.5h9.5v11h-9.5v9.5h-11v-9.5h-9.5v-11h9.5z" fill="#4b525c"/>
<rect data-k="Up" x="112.5" y="85" width="11" height="9.5" fill="transparent"/><rect data-k="Down" x="112.5" y="105.5" width="11" height="9.5" fill="transparent"/><rect data-k="Left" x="103" y="94.5" width="9.5" height="11" fill="transparent"/><rect data-k="Right" x="123.5" y="94.5" width="9.5" height="11" fill="transparent"/>
${svgFace(215, 43, "Y")}${svgFace(198, 60, "X")}${svgFace(232, 60, "B")}${svgFace(215, 77, "A")}
<circle data-k="View" cx="120" cy="40" r="4.5" fill="#454b54"/><circle data-k="Menu" cx="180" cy="40" r="4.5" fill="#454b54"/><circle cx="135" cy="59" r="4.5" fill="#454b54"/><circle cx="165" cy="59" r="4.5" fill="#454b54"/><circle cx="150" cy="59" r="1.6" fill="#1c2026"/>
<circle data-k="Home" cx="150" cy="40" r="8" fill="#30353d" stroke="${led || "#4d545e"}" stroke-width="2.4"/>${led ? `<circle cx="150" cy="40" r="13" stroke="${led}" stroke-width="5" opacity=".18"/>` : ""}
</svg>`;

const STD_BUTTONS = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "L3", "R3", "Up", "Down", "Left", "Right", "Home"];
const CONTROLS_BASE = [
  "A", "B", "X", "Y",
  "Down", "Right", "Up", "Left",
  "LT", "RT", "LB", "RB",
  "View", "Home", "Menu",
  "LS", "L3", "RS", "R3",
];
const PADDLE_KEYS = ["PR", "PL", "L4", "R4"];
const CONTROLS_FULL = [...CONTROLS_BASE, ...PADDLE_KEYS];
const EXTRA_BUTTON_IDX = { R4: 17, PR: 18, L4: 19, PL: 20 };

function supportsPaddles(gp, modeName) {
  if (gp && gp.buttons.length > 17) return true;
  return Boolean(modeName.startsWith("8BitDo Stock") && state.motionDev && state.motionLast?.paddles);
}
const CONTROL_LABELS = {
  L3: "Left stick press",
  R3: "Right stick press",
  View: "− (Select)",
  Menu: "+ (Start)",
  Up: "D-pad up",
  Down: "D-pad down",
  Left: "D-pad left",
  Right: "D-pad right",
  LS: "Left stick",
  RS: "Right stick",
};
const STICK_SEEN = 0.5;
const TRIGGER_SEEN = 0.1;
const STICK_TRAVEL = 7;
const CIRC_BINS = 72;

const state = {
  pad: null,
  tunePad: null,
  tuneInfo: null,
  tunePreviewPct: 100,
  tuneRumblePct: 100,
  tuneSendTimer: null,
  tuneSending: false,
  tunePendingPct: null,
  motionDev: null,
  motionOwned: false,
  motionOnReport: null,
  motionLast: null,
  motionPaddles: { PR: false, PL: false, L4: false, R4: false },
  motionCount: 0,
  motionLastUi: 0,
  deviceInfo: null,
  variant: "switch2",
  xbox: "series",
  homeRing: "100",
  activeBackup: null,
  patchCache: new Map(),
  logs: [],
  busy: false,
  activeTab: "firmware",
  gpRaf: 0,
  gpMountedKey: "",
  gpSeen: new Set(),
  gpSessions: new Map(),
  gpLastId: "",
  gpSelectedIndex: null,
  gpListSig: "",
  gpAutoSwitchAt: 0,
  gpSnapshots: new Map(),
  gpCircDirty: true,
  gpMode: "",
  gpControls: CONTROLS_BASE,
  gpLastSeenSig: "",
  gpLastPressedSig: "",
  rumbleBusy: false,
  circL: new Float32Array(CIRC_BINS),
  circR: new Float32Array(CIRC_BINS),
  circPosL: [0, 0],
  circPosR: [0, 0],
  driftPeakL: 0,
  driftPeakR: 0,
  restSinceL: 0,
  restSinceR: 0,
  confirmResolve: null,
};

function log(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  state.logs.push(line);
  if (state.logs.length > 300) state.logs.shift();
  const el = $("log-output");
  el.textContent = state.logs.join("\n");
  el.scrollTop = el.scrollHeight;
  $("log-copy-btn").hidden = $("log-panel").hidden || state.logs.length === 0;
}

function addChip(container, text, cls = "") {
  const s = document.createElement("span");
  s.className = `chip ${cls}`;
  s.textContent = text;
  container.appendChild(s);
}

function setToggleGroup(selector, attr, activeValue) {
  document.querySelectorAll(selector).forEach((el) => {
    el.classList.toggle("on", el.dataset[attr] === String(activeValue));
  });
}

function setStatus(text, kind = "ok", pct = null) {
  $("dock-text").textContent = text;
  const dot = $("dock-dot");
  if (!text) {
    dot.hidden = true;
    dot.className = "";
  } else {
    dot.hidden = false;
    dot.className = kind === "busy" ? "busy" : kind === "err" ? "err" : "";
  }
  const wrap = $("progress-wrap");
  const bar = $("progress-bar");
  const pctEl = $("progress-pct");
  if (pct === null) {
    wrap.hidden = true;
    pctEl.hidden = true;
  } else {
    wrap.hidden = false;
    pctEl.hidden = false;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    bar.style.width = `${clamped}%`;
    pctEl.textContent = `${clamped}%`;
  }
}

function updateBadge() {
  renderGamepadSwitcher(getConnectedGamepads(), getActiveGamepad());
  const badge = $("conn-badge");
  const text = $("conn-text");
  if (state.pad && state.deviceInfo) {
    badge.className = "badge connected";
    text.textContent = "Bootloader 2dc8:3208";
  } else if (state.pad) {
    badge.className = "badge connected";
    text.textContent = "Bootloader";
  } else if (state.gpMode) {
    badge.className = "badge connected";
    text.textContent = state.gpMode;
  } else if (state.tunePad) {
    badge.className = "badge connected";
    text.textContent = detectControllerMode("", {
      vendorId: state.tunePad.device.vendorId,
      productId: state.tunePad.device.productId,
      tuneInfo: state.tuneInfo,
    });
  } else if (state.motionDev) {
    badge.className = "badge connected";
    text.textContent = detectControllerMode("", {
      vendorId: state.motionDev.vendorId,
      productId: state.motionDev.productId,
      tuneInfo: state.tuneInfo,
    });
  } else {
    badge.className = "badge";
    text.textContent = "Not connected";
  }
}

function updateHeroArt() {
  const art = $("hero-pad-art");
  if (!art) return;
  if (state.pad) {
    art.innerHTML = padSvg(ACCENT, false, "hero-g");
  } else {
    art.innerHTML = padSvg(null, true, "hero-g");
  }
}

function syncTuneButtons() {
  const off = state.busy || !state.tunePad;
  const hrOk = !state.tuneInfo || ((state.tuneInfo.features ?? 1) & 1) !== 0;
  $("tune-refresh-btn").disabled = off;
  $("tune-save-btn").disabled = off || !hrOk;
  $("tune-reset-btn").disabled = off || !hrOk;
  $("tune-ring-slider").disabled = state.busy || (Boolean(state.tuneInfo) && !hrOk);
  document.querySelectorAll("#tune-ring-presets button").forEach((b) => {
    b.disabled = state.busy || (Boolean(state.tuneInfo) && !hrOk);
  });
  $("tune-rumble-test-btn").disabled = off;
  $("tune-rumble-save-btn").disabled = off;
  $("tune-rumble-reset-btn").disabled = off;
}

function cancelPendingLiveRing() {
  if (state.tuneSendTimer) {
    clearTimeout(state.tuneSendTimer);
    state.tuneSendTimer = null;
  }
  state.tunePendingPct = null;
}

function setBusy(busy) {
  state.busy = busy;
  document.querySelectorAll(".job").forEach((b) => { b.disabled = busy; });
  document.querySelectorAll("#opt-variant button, #opt-xbox button, #opt-ring-presets button").forEach((b) => {
    b.disabled = busy;
  });
  $("opt-ring-slider").disabled = busy;
  $("opt-recover").disabled = busy;
  $("download-patched-btn").disabled = busy;
  $("connect-btn").disabled = busy || !("hid" in navigator);
  $("read-btn").disabled = busy || !state.pad;
  $("tune-connect-btn").disabled = busy || !("hid" in navigator);
  syncTuneButtons();
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = old; }, 1200);
  } catch (err) {
    log(`Clipboard copy failed: ${err.message}`);
    setStatus("Clipboard copy blocked by browser", "err", null);
  }
}

function downloadBytes(name, bytes) {
  const blob = new Blob([bytes], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fetchPatch(variant) {
  if (state.patchCache.has(variant)) return state.patchCache.get(variant);
  const urls = [`./dist/u2w-v1.10-${variant}.patch.json`, `../dist/u2w-v1.10-${variant}.patch.json`];
  let lastErr = null;
  for (const url of urls) {
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const doc = await resp.json();
      state.patchCache.set(variant, doc);
      return doc;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Could not load patch JSON for ${variant}: ${lastErr?.message || lastErr}`);
}

function updateRingOrb(pct) {
  const orb = $("ring-orb");
  const clamped = Math.max(0, Math.min(100, pct));
  const alpha = clamped / 100;
  orb.style.borderColor = `rgba(255, 255, 255, ${0.08 + alpha * 0.87})`;
  orb.style.boxShadow = alpha > 0 ? `0 0 ${8 + alpha * 24}px rgba(255, 255, 255, ${alpha * 0.55})` : "none";
}

function updateTuneUi() {
  const info = state.tuneInfo;
  const connected = Boolean(state.tunePad && info);
  const chips = $("tune-chips");
  const pill = $("tune-mode-pill");
  const saveState = $("tune-save-state");

  syncTuneButtons();

  if (!connected) {
    $("tune-title").textContent = "Live Tuning (USB D-Input)";
    $("tune-note").innerHTML = "Requires updated custom firmware. Hold <strong>B</strong> and plug in USB (D-Input), then click <strong>Connect Controller</strong>.";
    chips.hidden = true;
    pill.textContent = "Preview only";
    saveState.innerHTML = "Dragging previews live in RAM. Save persists in <code>S2BD</code> across reboots.";
    $("tune-rumble-pill").textContent = "Preview only";
    $("tune-rumble-label").textContent = `${state.tuneRumblePct}%`;
    $("tune-rumble-state").innerHTML = "Scales Switch 1/2, Xbox &amp; D-Input (2% steps). Saved in <code>S2BD</code>.";
    updateRingOrb(state.tunePreviewPct);
    $("tune-ring-label").textContent = `${state.tunePreviewPct}% PWM`;
    updateBadge();
    return;
  }

  const rumbleLiveDirty = info.activeRumblePct !== info.savedRumblePct;
  const rumblePending = state.tuneRumblePct !== info.savedRumblePct;
  $("tune-rumble-pill").textContent = rumblePending
    ? "Unsaved change"
    : rumbleLiveDirty
      ? "Unsaved live preview"
      : "Synced with flash";
  $("tune-rumble-label").textContent = `${state.tuneRumblePct}%`;
  $("tune-rumble-state").textContent = rumblePending
    ? `Selected ${state.tuneRumblePct}% (saved ${info.savedRumblePct}%). Save to persist.`
    : rumbleLiveDirty
      ? `Live ${info.activeRumblePct}% (saved ${info.savedRumblePct}%). Save to persist.`
      : `Saved: ${info.savedRumblePct}%. Applies to Switch 1/2, Xbox & D-Input.`;

  const varName = info.variant === 1 ? "Switch 1 Pro" : info.variant === 2 ? "Switch 2 Pro" : `Variant ${info.variant}`;
  const xboxName = XBOX_CODE_NAMES[info.xboxProfile] || "";
  const wiredName = WIRED_MODE_NAMES[info.wiredMode] || `Mode ${info.wiredMode}`;
  const btName = info.btMode === 0
    ? (info.variant === 1 ? "Switch 1" : info.variant === 2 ? "Switch 2" : "Switch")
    : info.btMode === 1
      ? "Stock 8BitDo"
      : info.btMode === 2
        ? (xboxName ? `Xbox ${xboxName}` : "Xbox")
        : `Mode ${info.btMode}`;
  const slotName = SLOT_NAMES[info.btSlot] || `Slot ${info.btSlot}`;
  const savedHr = decodeHomeRingCfg(info.savedHrCfg);
  const activeHr = decodeHomeRingCfg(info.activeHrCfg);
  const hrSupported = ((info.features ?? 1) & 1) !== 0;
  const dirty = hrSupported && info.activeHrCfg !== info.savedHrCfg;

  $("tune-title").textContent = xboxName ? `Connected — ${varName} · ${xboxName}` : `Connected — ${varName}`;
  $("tune-note").textContent = "Wired D-Input active. Changes apply over USB without reflashing.";
  pill.textContent = !hrSupported ? "Stock GPIO (disabled)" : dirty ? "Unsaved live preview" : "Synced with flash";

  chips.hidden = false;
  chips.innerHTML = "";
  addChip(chips, `USB: ${wiredName}`, "ok");
  addChip(chips, `BT slot: ${slotName} (${btName})`);
  if (info.batteryPct !== null && info.batteryPct <= 100) addChip(chips, `Battery: ${info.batteryPct}%`, "ok");
  if (!hrSupported) {
    addChip(chips, "Ring: Stock GPIO");
  } else if (dirty) {
    addChip(chips, `Ring saved: ${savedHr.label}`, "warn");
    addChip(chips, `Ring live: ${activeHr.label}`, "warn");
  } else {
    addChip(chips, `Ring: ${savedHr.label}`, "ok");
  }
  if (rumbleLiveDirty) {
    addChip(chips, `Rumble saved: ${info.savedRumblePct}%`, "warn");
    addChip(chips, `Rumble live: ${info.activeRumblePct}%`, "warn");
  } else if (rumblePending) {
    addChip(chips, `Rumble: ${info.savedRumblePct}% → ${state.tuneRumblePct}%`, "warn");
  } else {
    addChip(chips, `Rumble: ${info.savedRumblePct}%`, "ok");
  }

  saveState.textContent = !hrSupported
    ? "Flashed with Stock GPIO. Reflash with PWM to enable live dimming."
    : dirty
      ? `Live ${activeHr.label} (saved ${savedHr.label}). Save to persist.`
      : savedHr.mode === "default"
        ? "Using flash default. Move slider to preview a live override."
        : `Saved override: ${savedHr.label}. Persists across reboots.`;

  $("tune-ring-label").textContent = `${state.tunePreviewPct}% PWM`;
  updateRingOrb(state.tunePreviewPct);
  updateBadge();
}

function updateRingAndReview() {
  const hr = parseHomeRingOption(state.homeRing);
  $("opt-ring-label").textContent = hr.mode === "stock" ? "Stock GPIO (100%)" : `${hr.label} PWM`;
  if (!state.tunePad) {
    const pct = hr.mode === "stock" ? 100 : Math.round((hr.ticks / 10000) * 100);
    state.tunePreviewPct = pct;
    $("tune-ring-slider").value = String(pct);
    setToggleGroup("#tune-ring-presets button", "ring", pct);
    updateRingOrb(pct);
    $("tune-ring-label").textContent = `${pct}% PWM`;
  }
  updateReviewSummary();
}

function formatVariantShort(v) {
  return v === "switch2" ? "Switch 2 Pro" : v === "switch1" ? "Switch 1 Pro" : "Unknown";
}

function formatXboxShort(x) {
  return x === "series" ? "Series X|S" : x === "elite" ? "Elite 2" : x === "elite-legacy" ? "Elite 2 Legacy" : "Unknown";
}

function setOptionDiff(id, cur, next) {
  const el = $(id);
  if (!el) return;
  if (!cur) {
    el.hidden = true;
    el.className = "opt-diff";
    el.textContent = "";
    return;
  }
  const changed = cur !== next;
  el.hidden = false;
  el.className = changed ? "opt-diff changed" : "opt-diff";
  el.textContent = changed ? `Changed (was ${cur})` : "Current";
}

function preselectFromInstalled(cfg) {
  if (!cfg || cfg.kind === "stock") return;
  if (cfg.variant === "switch1" || cfg.variant === "switch2") {
    state.variant = cfg.variant;
    setToggleGroup("#opt-variant button", "value", state.variant);
  }
  if (cfg.xbox === "series" || cfg.xbox === "elite" || cfg.xbox === "elite-legacy") {
    state.xbox = cfg.xbox;
    setToggleGroup("#opt-xbox button", "value", state.xbox);
  }
  if (cfg.homeRingMode === "stock") {
    state.homeRing = "stock";
    setToggleGroup("#opt-ring-presets button", "ring", "stock");
  } else if (cfg.homeRingMode === "pwm" && typeof cfg.homeRingPct === "number") {
    const pct = String(Math.round(cfg.homeRingPct));
    state.homeRing = pct;
    $("opt-ring-slider").value = pct;
    setToggleGroup("#opt-ring-presets button", "ring", pct);
  }
  updateRingAndReview();
}

function updateBaseAutoNote() {
  const el = $("base-auto-note");
  if (!el) return;
  if (state.activeBackup) {
    el.textContent = "Base: saved stock v1.10 backup.";
    return;
  }
  if (state.deviceInfo && state.deviceInfo.curSha === STOCK_IMAGE_SHA256) {
    el.textContent = "Base: connected stock v1.10 device (save a backup in Step 1 first).";
    return;
  }
  el.innerHTML = `No stock v1.10 backup loaded — use Step 1 or <button type="button" id="base-import-inline">import .bin / .dat</button>`;
  const btn = $("base-import-inline");
  if (btn) btn.onclick = () => $("base-file-input").click();
}

function updateReviewSummary() {
  updateBaseAutoNote();
  const hr = parseHomeRingOption(state.homeRing);
  const xboxLabels = {
    series: "Series X|S (045e:0b13)",
    elite: "Elite 2 (045e:0b22)",
    "elite-legacy": "Elite 2 Legacy (045e:0b05)",
  };
  const info = state.deviceInfo;
  const cfg = info?.installedCfg || null;
  const isCustom = Boolean(cfg && cfg.kind !== "stock");
  const nextVariantLabel = formatVariantShort(state.variant);
  const nextXboxLabel = formatXboxShort(state.xbox);
  const nextHrLabel = hr.mode === "stock" ? "Stock GPIO" : `${hr.label} PWM`;

  const curVariant = isCustom && cfg.variant ? formatVariantShort(cfg.variant) : null;
  const curXbox = isCustom && cfg.xbox ? formatXboxShort(cfg.xbox) : null;
  const curHr = isCustom && cfg.homeRingMode !== "unknown" ? cfg.homeRingLabel : null;

  setOptionDiff("diff-variant", curVariant, nextVariantLabel);
  setOptionDiff("diff-xbox", curXbox, nextXboxLabel);
  setOptionDiff("diff-ring", curHr, nextHrLabel);

  const heading = $("changes-heading");
  const empty = $("changes-empty");
  const ul = $("review-summary");

  const installBtn = $("install-btn");
  const setInstallMode = (mode) => {
    // mode: "default" (primary green), "changed" (amber, matches Changed badge), "anyway" (primary green)
    installBtn.textContent = mode === "anyway" ? "Install Anyway" : "Install Firmware";
    installBtn.className = mode === "changed" ? "btn warn job" : "btn primary job";
  };

  if (!info) {
    setInstallMode("default");
    heading.textContent = "Changes";
    empty.hidden = false;
    empty.textContent = "Connect in Bootloader mode to preview changes.";
    ul.hidden = true;
    ul.innerHTML = "";
    return;
  }

  empty.hidden = true;
  ul.hidden = false;
  heading.textContent = isCustom ? "Changes" : "Will install";

  const items = [];
  if (isCustom) {
    if (curVariant && curVariant !== nextVariantLabel) {
      items.push({ text: `Switch: ${curVariant} → ${nextVariantLabel}` });
    } else if (!curVariant) {
      items.push({ text: `Switch: ${state.variant === "switch2" ? "Switch 2 Pro (057e:2069)" : "Switch 1 Pro (057e:2009)"}` });
    }
    if (curXbox && curXbox !== nextXboxLabel) {
      items.push({ text: `Xbox: ${curXbox} → ${xboxLabels[state.xbox] || nextXboxLabel}` });
    } else if (!curXbox) {
      items.push({ text: `Xbox: ${xboxLabels[state.xbox] || nextXboxLabel}` });
    }
    if (curHr && curHr !== nextHrLabel) {
      items.push({ text: `Home Ring: ${curHr} → ${nextHrLabel}` });
    } else if (!curHr) {
      items.push({ text: `Home Ring: ${nextHrLabel}` });
    }
    if (cfg.kind === "older") {
      items.push({ text: "Build: update to latest release" });
    }
    if (items.length === 0) {
      setInstallMode("anyway");
      items.push({ text: "No changes — matches installed build.", cls: "no-changes" });
    } else {
      setInstallMode("changed");
    }
  } else {
    setInstallMode("default");
    items.push({ text: `Switch: ${state.variant === "switch2" ? "Switch 2 Pro (057e:2069)" : "Switch 1 Pro (057e:2009)"}` });
    items.push({ text: `Xbox: ${xboxLabels[state.xbox] || nextXboxLabel}` });
    items.push({ text: `Home Ring: ${nextHrLabel}` });
  }

  ul.innerHTML = "";
  for (const item of items) {
    const li = document.createElement("li");
    if (item.cls) li.className = item.cls;
    li.textContent = item.text;
    ul.appendChild(li);
  }
}

function updateBackupStatus(count = null) {
  const el = $("backup-status");
  if (state.activeBackup) {
    el.hidden = false;
    el.className = "pill accent";
    el.textContent = "Active stock v1.10";
  } else if (count !== null && count > 0) {
    el.hidden = false;
    el.className = "pill";
    el.textContent = `${count} backup(s) stored`;
  } else {
    el.hidden = true;
    el.textContent = "";
  }
}

function renderDeviceInfo() {
  const info = state.deviceInfo;
  const chips = $("fw-chips");
  const kv = $("details-kv");
  updateBadge();
  updateHeroArt();
  if (!info) {
    $("fw-title").textContent = "No controller connected";
    $("fw-note").innerHTML = "Power off, hold <strong>LB + RB</strong>, and plug in USB to enter boot mode (<code>2dc8:3208</code>).";
    chips.hidden = true;
    kv.innerHTML = "<div><dt>Device</dt><dd>Not read yet</dd></div>";
    return;
  }
  const isStock = info.curSha === STOCK_IMAGE_SHA256;
  $("fw-title").textContent = info.pid !== LOGICAL_PID
    ? `Unsupported PID 0x${info.pid.toString(16)}`
    : isStock
      ? "Ultimate 2 Wireless — Stock v1.10"
      : "Ultimate 2 Wireless — Custom v1.10";
  $("fw-note").textContent = isStock
    ? "Verified stock v1.10 bootloader, metadata, and app."
    : "Custom firmware detected. Use your stock v1.10 backup to update or restore.";

  chips.hidden = false;
  chips.innerHTML = "";
  addChip(chips, `PID 0x${info.pid.toString(16).padStart(4, "0")}`, info.pid === LOGICAL_PID ? "ok" : "warn");
  addChip(chips, info.bootSha === BOOTLOADER_SHA256 ? "Bootloader OK" : "Bootloader mismatch", info.bootSha === BOOTLOADER_SHA256 ? "ok" : "warn");
  addChip(chips, info.metaOk ? "Metadata OK" : "Metadata error", info.metaOk ? "ok" : "warn");
  const cfg = info.installedCfg;
  if (isStock) {
    addChip(chips, "Stock v1.10", "ok");
  } else if (cfg && cfg.kind !== "stock") {
    if (cfg.variant) addChip(chips, formatVariantShort(cfg.variant), cfg.kind === "exact" ? "ok" : "");
    if (cfg.xbox) addChip(chips, formatXboxShort(cfg.xbox), cfg.kind === "exact" ? "ok" : "");
    if (cfg.homeRingLabel) addChip(chips, `Ring: ${cfg.homeRingLabel}`, cfg.kind === "exact" ? "ok" : "");
    if (cfg.kind === "exact") addChip(chips, "Latest build", "ok");
    else if (cfg.kind === "older") addChip(chips, "Older build", "warn");
  } else {
    addChip(chips, "Modified app");
  }
  if (info.hasTail) addChip(chips, ".cave_ext present");

  const rows = [
    ["Logical PID", `0x${info.pid.toString(16).padStart(4, "0")}`],
    ["Bootloader SHA-256", info.bootSha],
    ["Update Metadata", info.metaOk ? "OK (idle)" : info.metaMsg],
    ["App SHA-256", info.curSha],
    ["Tail [0x28800, 0x29000)", info.hasTail ? "Contains .cave_ext data" : "Erased (0xff)"],
  ];
  if (cfg && cfg.kind !== "stock") {
    rows.push(["Detected Variant", cfg.variant ? formatVariantShort(cfg.variant) : "Unknown"]);
    rows.push(["Detected Xbox Profile", cfg.xbox ? formatXboxShort(cfg.xbox) : "Unknown"]);
    rows.push(["Detected Home Ring", cfg.homeRingLabel]);
    rows.push(["Build Match", cfg.kind === "exact" ? "Matches latest dist" : "Older / custom build"]);
  }
  kv.innerHTML = "";
  for (const [k, v] of rows) {
    const div = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = k;
    dd.textContent = v;
    div.append(dt, dd);
    kv.appendChild(div);
  }
}

async function readDeviceState({ quiet = false } = {}) {
  if (!state.pad) throw new Error("Connect bootloader first");
  if (!quiet) setStatus("Reading controller info", "busy", 0);
  const pid = await state.pad.identify();
  log(`identify: logical PID 0x${pid.toString(16).padStart(4, "0")}`);
  if (pid !== LOGICAL_PID) {
    throw new Error(`Unsupported logical PID 0x${pid.toString(16).padStart(4, "0")} (expected 0x6012)`);
  }

  const totalBytes = APP_START + METADATA_LEN + (ERASE_END - APP_START);
  let baseDone = 0;

  const bootRegion = await state.pad.readRange(0, APP_START, (d) => {
    if (!quiet) setStatus("Reading bootloader", "busy", ((baseDone + d) / totalBytes) * 100);
  });
  baseDone += APP_START;
  const bootSha = await sha256Hex(bootRegion);
  log(`bootloader SHA-256: ${bootSha}`);

  const metaRegion = await state.pad.readRange(METADATA_START, METADATA_LEN);
  baseDone += METADATA_LEN;
  let metaOk = true;
  let metaMsg = "OK";
  try {
    validateUpdateMetadata(metaRegion);
  } catch (err) {
    metaOk = false;
    metaMsg = err.message;
  }

  const appAndTail = await state.pad.readRange(APP_START, ERASE_END - APP_START, (d) => {
    if (!quiet) setStatus("Reading app & tail", "busy", ((baseDone + d) / totalBytes) * 100);
  });
  const curApp = appAndTail.slice(0, IMAGE_SIZE);
  const curTail = appAndTail.slice(IMAGE_SIZE);
  const curSha = await sha256Hex(curApp);
  const hasTail = !isAllBytes(curTail, 0xff);
  log(`app SHA-256: ${curSha}${hasTail ? " (tail has .cave_ext data)" : ""}`);

  let installedCfg = null;
  if (curSha === STOCK_IMAGE_SHA256 && !hasTail) {
    installedCfg = { kind: "stock" };
  } else {
    try {
      const [sw1Doc, sw2Doc] = await Promise.all([fetchPatch("switch1"), fetchPatch("switch2")]);
      const stockBytes = state.activeBackup ? new Uint8Array(state.activeBackup.bytes) : null;
      installedCfg = detectInstalledConfig(appAndTail, { switch1: sw1Doc, switch2: sw2Doc }, stockBytes);
      log(
        `detected config: ${installedCfg.kind}` +
        (installedCfg.variant ? ` variant=${installedCfg.variant}` : "") +
        (installedCfg.xbox ? ` xbox=${installedCfg.xbox}` : "") +
        (installedCfg.homeRingLabel ? ` home-ring=${installedCfg.homeRingLabel}` : "")
      );
    } catch (err) {
      log(`Config detection skipped: ${err.message}`);
    }
  }

  const hadSameSha = state.deviceInfo && state.deviceInfo.curSha === curSha;
  state.deviceInfo = { pid, bootSha, metaOk, metaMsg, curApp, curTail, curSha, appAndTail, hasTail, installedCfg };
  if (!hadSameSha && installedCfg && installedCfg.kind !== "stock") {
    preselectFromInstalled(installedCfg);
  }
  renderDeviceInfo();
  updateReviewSummary();
  if (!quiet) setStatus("Ready", "ok", null);
  return state.deviceInfo;
}

async function resolveStockBase() {
  if (state.activeBackup) {
    return loadStockImage(state.activeBackup.bytes);
  }
  if (state.deviceInfo && state.deviceInfo.curSha === STOCK_IMAGE_SHA256) {
    return loadStockImage(state.deviceInfo.curApp);
  }
  throw new Error("No stock v1.10 backup loaded. Back up your stock controller or import a .bin/.dat file in Step 1.");
}

async function runPlan(isRestore, execute) {
  const variant = state.variant;
  const xbox = state.xbox;
  const homeRing = state.homeRing;
  const recoverUnknown = $("opt-recover").checked;

  const info = state.deviceInfo || (state.pad ? await readDeviceState() : null);
  if (!info) throw new Error("Connect bootloader first");
  if (info.pid !== LOGICAL_PID) throw new Error(`Wrong PID 0x${info.pid.toString(16)}`);
  if (info.bootSha !== BOOTLOADER_SHA256) throw new Error("Bootloader SHA-256 mismatch — aborting");
  if (!info.metaOk) throw new Error(info.metaMsg);

  const stock = await resolveStockBase();
  if (info.curSha !== STOCK_IMAGE_SHA256) {
    try {
      validateAndFixImage(info.curApp, stock, { fixSums: false });
    } catch (err) {
      if (!recoverUnknown) {
        throw new Error(`${err.message} (enable recovery checkbox if recovering an interrupted flash with a verified stock backup)`);
      }
      log(`WARNING: recovery enabled; overwriting unrecognized app (${err.message})`);
    }
  } else if (info.hasTail) {
    throw new Error("Stock v1.10 has unexpected non-erased bytes in tail [0x28800, 0x29000)");
  }

  let target;
  let tail;
  if (isRestore) {
    target = stock;
    tail = new Uint8Array(0);
  } else {
    const doc = await fetchPatch(variant);
    const res = await applyPatchObject(stock, doc, { xbox }, homeRing);
    target = res.image;
    tail = res.tail;
  }

  const targetSha = await sha256Hex(target);
  const flashLen = target.length + tail.length;
  const order = [];
  for (let addr = APP_START + SECTOR_SIZE; addr < ERASE_END; addr += SECTOR_SIZE) order.push(addr);
  order.push(APP_START);

  const planned = [];
  for (const addr of order) {
    const off = addr - APP_START;
    const cur = info.appAndTail.subarray(off, off + SECTOR_SIZE);
    const exp = expectedSectorBytes(target, addr, tail);
    if (!bytesEqual(cur, exp)) planned.push(addr);
  }

  log(`target app SHA-256: ${targetSha}`);
  if (tail.length > 0) log(`target tail SHA-256: ${await sha256Hex(tail)} (${tail.length} B)`);
  log(`planned sectors (${planned.length}): ${planned.map((a) => `0x${a.toString(16)}`).join(", ") || "none"}`);

  let forceReflash = false;
  if (planned.length === 0) {
    if (!isRestore && execute) {
      forceReflash = true;
      for (const addr of order) {
        if (addr < APP_START + flashLen) planned.push(addr);
      }
      log(`Force reinstall requested: rewriting ${planned.length} sector(s) (0x5000 last)`);
    } else {
      setStatus("Already matches target image — nothing to write", "ok", null);
      return;
    }
  }
  if (!execute) {
    setStatus(`Check passed: ${planned.length} sector(s) would update`, "ok", null);
    return;
  }

  const ok = await confirmModal(
    isRestore
      ? "Restore stock U2W v1.10?"
      : forceReflash
        ? "Reinstall custom firmware anyway?"
        : "Install custom firmware?",
    `This will erase, program, and verify ${planned.length} flash sector(s). Header sector 0x5000 is written last.`,
    isRestore
      ? ["Stock v1.10", `${planned.length} sector(s)`]
      : [variant, `xbox=${xbox}`, `home-ring=${parseHomeRingOption(homeRing).label}`, `${planned.length} sector(s)`],
    isRestore ? "Restore Stock" : forceReflash ? "Install Anyway" : "Write Firmware"
  );
  if (!ok) {
    setStatus("Cancelled", "ok", null);
    return;
  }

  const combined = new Uint8Array(flashLen);
  combined.set(target, 0);
  if (tail.length > 0) combined.set(tail, target.length);

  for (let idx = 0; idx < planned.length; idx++) {
    const addr = planned[idx];
    const exp = expectedSectorBytes(target, addr, tail);
    const off = addr - APP_START;
    const progLen = Math.min(SECTOR_SIZE, flashLen - off);
    const pctBase = (idx / planned.length) * 90;

    setStatus(`[${idx + 1}/${planned.length}] Erasing 0x${addr.toString(16)}`, "busy", pctBase);
    log(`sector 0x${addr.toString(16)}: erasing`);
    await state.pad.eraseSector(addr);

    for (let c = 0; c < progLen; c += WRITE_CHUNK) {
      const chunk = combined.subarray(off + c, off + Math.min(c + WRITE_CHUNK, progLen));
      await state.pad.writeChunk(addr + c, chunk);
      if (c % 256 === 0) {
        setStatus(
          `[${idx + 1}/${planned.length}] Writing 0x${addr.toString(16)}`,
          "busy",
          pctBase + (c / progLen) * (80 / planned.length)
        );
      }
    }

    const got = await state.pad.readRange(addr, SECTOR_SIZE);
    if (!bytesEqual(got, exp)) {
      throw new Error(`Readback mismatch on sector 0x${addr.toString(16)}`);
    }
    log(`sector 0x${addr.toString(16)}: OK`);
  }

  setStatus("Verifying full app & tail", "busy", 92);
  const post = await state.pad.readRange(APP_START, ERASE_END - APP_START, (d, t) => {
    setStatus("Verifying full app & tail", "busy", 92 + (d / t) * 8);
  });
  if (!bytesEqual(post.subarray(0, IMAGE_SIZE), target)) {
    throw new Error("Final app readback does not match target image");
  }
  const expTail = new Uint8Array(TAIL_SIZE);
  expTail.fill(0xff);
  expTail.set(tail, 0);
  if (!bytesEqual(post.subarray(IMAGE_SIZE), expTail)) {
    throw new Error("Final tail readback does not match expected .cave_ext / 0xff tail");
  }

  await readDeviceState({ quiet: true });
  log(`SUCCESS: ${planned.length} sector(s) flashed and verified.`);
  setStatus(`SUCCESS: ${planned.length} sector(s) flashed and verified! Unplug & power-cycle.`, "ok", 100);
}

function confirmModal(title, body, chips, okLabel = "Write Firmware") {
  $("confirm-title").textContent = title;
  $("confirm-body").textContent = body;
  $("confirm-ok-btn").textContent = okLabel;
  const wrap = $("confirm-chips");
  wrap.innerHTML = "";
  for (const text of chips) {
    const span = document.createElement("span");
    span.className = "chip ok";
    span.textContent = text;
    wrap.appendChild(span);
  }
  $("confirm-dialog").showModal();
  return new Promise((resolve) => { state.confirmResolve = resolve; });
}

async function refreshBackupsUi() {
  const rows = await listBackups();
  if (!state.activeBackup) {
    const stock = rows.find((r) => r.sha === STOCK_IMAGE_SHA256);
    if (stock) state.activeBackup = stock;
  }
  updateBackupStatus(rows.length);

  const list = $("backups-list");
  list.innerHTML = "";
  if (rows.length === 0) {
    list.innerHTML = `<p class="muted sm">No backups saved in this browser yet.</p>`;
    return;
  }
  for (const row of rows) {
    const item = document.createElement("div");
    item.className = "backup-item";
    const meta = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = row.name;
    const sub = document.createElement("span");
    sub.className = "muted mono sm";
    sub.textContent = `${row.sha.slice(0, 16)} · ${row.bytes.byteLength} B`;
    meta.append(strong, document.createElement("br"), sub);
    const btns = document.createElement("div");
    btns.className = "actions";
    const dl = document.createElement("button");
    dl.className = "btn secondary xs";
    dl.textContent = "Download";
    dl.onclick = () => downloadBytes(row.name, new Uint8Array(row.bytes));
    const use = document.createElement("button");
    use.className = "btn ghost xs";
    use.textContent = "Use";
    use.onclick = () => {
      state.activeBackup = row;
      updateBackupStatus(rows.length);
      updateReviewSummary();
      $("backups-dialog").close();
    };
    const del = document.createElement("button");
    del.className = "btn danger xs";
    del.textContent = "Delete";
    del.onclick = async () => {
      await deleteBackup(row.id);
      if (state.activeBackup?.id === row.id) state.activeBackup = null;
      await refreshBackupsUi();
      updateReviewSummary();
    };
    btns.append(use, dl, del);
    item.append(meta, btns);
    list.appendChild(item);
  }
}

async function runJob(fn) {
  if (state.busy) return;
  setBusy(true);
  try {
    await fn();
  } catch (err) {
    log(`ERROR: ${err.message}`);
    setStatus(err.message, "err", null);
  } finally {
    setBusy(false);
  }
}

// ============================================================================
// Diagnostics: Exact padok animated controller + mode detection + rumble + circularity
// ============================================================================

function getConnectedGamepads() {
  return navigator.getGamepads
    ? Array.from(navigator.getGamepads()).filter((g) => g && g.connected)
    : [];
}

function getActiveGamepad() {
  const pads = getConnectedGamepads();
  if (state.gpSelectedIndex !== null) {
    const chosen = pads.find((g) => g.index === state.gpSelectedIndex);
    if (chosen) return chosen;
    state.gpSelectedIndex = null;
  }
  return pads.find((g) => g.mapping === "standard") || pads[0] || null;
}

function loadGamepadSession(gpKey) {
  let rec = state.gpSessions.get(gpKey);
  if (!rec) {
    rec = {
      seen: new Set(),
      circL: new Float32Array(CIRC_BINS),
      circR: new Float32Array(CIRC_BINS),
      circPosL: [0, 0],
      circPosR: [0, 0],
      driftPeakL: 0,
      driftPeakR: 0,
    };
    state.gpSessions.set(gpKey, rec);
  }
  state.gpSeen = rec.seen;
  state.circL = rec.circL;
  state.circR = rec.circR;
  state.circPosL = rec.circPosL;
  state.circPosR = rec.circPosR;
  state.driftPeakL = rec.driftPeakL;
  state.driftPeakR = rec.driftPeakR;
  state.restSinceL = 0;
  state.restSinceR = 0;
}

function selectGamepad(index, { refreshBadge = true } = {}) {
  state.gpSelectedIndex = index;
  state.gpListSig = "";
  state.gpLastId = "";
  state.gpCircDirty = true;
  const next = getActiveGamepad();
  if (next) {
    state.gpMode = detectControllerMode(next.id, { tuneInfo: state.tuneInfo });
    if (refreshBadge) updateBadge();
  }
  return next;
}

// Delta-based activity check: ignores resting non-standard axes (e.g. neutral D-pad hat at 1.2857
// or resting triggers at -1.0) so an idle second controller never steals focus or causes lag.
function gamepadDidActivate(gp) {
  if (!gp) return false;
  const key = `${gp.index}:${gp.id}`;
  const btnLen = gp.buttons.length;
  const axLen = Math.min(4, gp.axes.length);
  const prev = state.gpSnapshots.get(key);

  let activated = false;
  if (prev && prev.btns.length === btnLen && prev.axes.length === axLen) {
    for (let i = 0; i < btnLen; i++) {
      const b = gp.buttons[i];
      const pressed = Boolean(b && (b.pressed || b.value > 0.5));
      if (pressed && !prev.btns[i]) activated = true;
      prev.btns[i] = pressed ? 1 : 0;
    }
    for (let i = 0; i < axLen; i++) {
      const v = gp.axes[i] || 0;
      if (Math.abs(v - prev.axes[i]) > 0.25) activated = true;
      prev.axes[i] = v;
    }
    return activated;
  }

  const btns = new Uint8Array(btnLen);
  for (let i = 0; i < btnLen; i++) {
    const b = gp.buttons[i];
    btns[i] = b && (b.pressed || b.value > 0.5) ? 1 : 0;
  }
  const axes = new Float32Array(axLen);
  for (let i = 0; i < axLen; i++) axes[i] = gp.axes[i] || 0;
  state.gpSnapshots.set(key, { btns, axes });
  return false;
}

function renderGamepadSwitcher(pads, active) {
  const wrap = $("gp-switcher");
  if (!wrap) return;
  if (pads.length < 2) {
    if (!wrap.hidden) {
      wrap.hidden = true;
      wrap.innerHTML = "";
      state.gpListSig = "";
    }
    return;
  }
  const activeIdx = active ? active.index : -1;
  const sig = `${activeIdx}|` + pads.map((g) => `${g.index}:${g.id}`).join("||");
  if (sig === state.gpListSig) return;
  state.gpListSig = sig;
  wrap.hidden = false;
  wrap.innerHTML = "";
  for (const g of pads) {
    const mode = detectControllerMode(g.id, { tuneInfo: state.tuneInfo });
    const b = document.createElement("button");
    b.type = "button";
    b.className = g.index === activeIdx ? "on" : "";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(g.index === activeIdx));
    b.textContent = `#${g.index + 1}`;
    b.title = `#${g.index + 1}: ${mode} — ${g.id}`;
    b.setAttribute("aria-label", `Controller ${g.index + 1}: ${mode}`);
    b.onclick = () => {
      selectGamepad(g.index);
    };
    wrap.appendChild(b);
  }
}

function mountGamepadEmpty(msg) {
  state.gpMountedKey = `empty:${msg}`;
  $("gamepad-area").innerHTML = `<div class="test"><div class="test-pic-col"><div class="test-pic dimmed">${padSvg(null, false, "test-g")}</div><h2 class="test-caption">Controller Test</h2></div><div class="test-span-rest"><p class="muted">${msg}</p></div></div>`;
}

function mountGamepadLive(gp, modeName) {
  const area = $("gamepad-area");
  const hasRumble = Boolean(gp.vibrationActuator);
  const showPaddles = supportsPaddles(gp, modeName);
  state.gpControls = showPaddles ? CONTROLS_FULL : CONTROLS_BASE;

  const cleanName = gp.id.replace(/\s*\(.*$/, "").trim() || gp.id;
  const vibText = hasRumble ? "Available (left & right)" : "Not available here";
  const btn = (op, label) => `<button class="btn secondary sm" data-op="${op}"${hasRumble ? "" : " disabled"}>${label}</button>`;

  area.innerHTML = `<div class="test">
    <div class="test-pic-col">
      <div class="test-pic" id="test-pic">${padSvg(ACCENT, false, "test-g")}</div>
      <h2 class="test-caption">Controller Test</h2>
    </div>
    <div class="test-info">
      <dl class="rows">
        <dt>Active mode</dt><dd id="test-mode"></dd>
        <dt>Device</dt><dd id="test-name"></dd>
        <dt>Mapping</dt><dd id="test-mapping"></dd>
        <dt>Vibration</dt><dd id="test-vibration"></dd>
      </dl>
      <div class="rum">${btn("both", "Vibrate Both")}${btn("left", "Left Motor")}${btn("right", "Right Motor")}</div>
      <p class="res" id="test-res">Vibrates briefly (~1 s). Read-only test.</p>
    </div>
    <div class="test-inputs">
      <div class="tg">
        <div><div class="tg-row"><span>LT</span><span class="mono sm" id="test-lt-pct">0%</span></div><i><i id="test-lt"></i></i></div>
        <div><div class="tg-row"><span>RT</span><span class="mono sm" id="test-rt-pct">0%</span></div><i><i id="test-rt"></i></i></div>
      </div>
      <div class="seen" id="test-seen">${state.gpControls.map((c) => `<span data-c="${c}">${CONTROL_LABELS[c] || c}</span>`).join("")}<span class="count-inline" id="test-count"></span></div>
      <p class="res">PR, PL, L4, R4 work via WebHID in Stock / D-Input. Xbox Elite paddles need Steam/SDL.</p>
    </div>
  </div>`;

  $("test-mode").textContent = modeName;
  $("test-name").textContent = cleanName;
  $("test-mapping").textContent = gp.mapping === "standard" ? "Standard layout" : "Non-standard layout";
  $("test-vibration").textContent = vibText;

  area.querySelectorAll("#test-pic [data-k]").forEach((el) => {
    el.dataset.off = el.getAttribute(el.tagName === "path" ? "stroke" : "fill") || "";
  });
  area.querySelectorAll("[data-op]").forEach((b) => {
    b.onclick = () => runRumble(b.dataset.op);
  });
  paintSeen();
}

function paintSeen() {
  let checked = 0;
  for (const c of state.gpControls) {
    if (state.gpSeen.has(c)) checked++;
  }
  document.querySelectorAll("#test-seen [data-c]").forEach((el) => el.classList.toggle("s", state.gpSeen.has(el.dataset.c)));
  const count = $("test-count");
  if (count) count.innerHTML = `<b>${checked} of ${state.gpControls.length}</b> controls checked`;
}

async function runRumble(op) {
  const gp = getActiveGamepad();
  const res = $("test-res");
  if (state.rumbleBusy || !gp || !gp.vibrationActuator) {
    if (res) res.textContent = "Vibration is not available for this controller/browser.";
    return;
  }
  state.rumbleBusy = true;
  document.querySelectorAll("#gamepad-area [data-op]").forEach((b) => { b.disabled = true; });
  try {
    const strong = op === "right" ? 0 : 1;
    const weak = op === "left" ? 0 : 1;
    await gp.vibrationActuator.playEffect("dual-rumble", {
      duration: 1000,
      strongMagnitude: strong,
      weakMagnitude: weak,
    });
    if (res) res.textContent = "Sent vibration pulse. Did you feel it?";
  } catch (err) {
    if (res) res.textContent = `Vibration error: ${err.message}`;
  } finally {
    state.rumbleBusy = false;
    const hasRumble = Boolean(getActiveGamepad()?.vibrationActuator);
    document.querySelectorAll("#gamepad-area [data-op]").forEach((b) => { b.disabled = !hasRumble; });
  }
}

function updateCircSample(bins, x, y) {
  const r = Math.hypot(x, y);
  // Ignore inner travel (< 0.70) so flicking across center doesn't pollute unvisited rim angles.
  if (r < 0.7) return false;
  let ang = Math.atan2(y, x);
  if (ang < 0) ang += Math.PI * 2;
  const idx = Math.floor((ang / (Math.PI * 2)) * CIRC_BINS) % CIRC_BINS;
  const clamped = Math.min(r, 1.4);
  if (clamped > bins[idx]) {
    bins[idx] = clamped;
    return true;
  }
  return false;
}

function errColor(pct, warnAt, errAt) {
  return pct <= warnAt ? "#3fc8b4" : pct <= errAt ? "#e3b25a" : "#e8695b";
}

function errClass(pct, warnAt, errAt) {
  return pct <= warnAt ? "stat-ok" : pct <= errAt ? "stat-warn" : "stat-err";
}

function drawCircCanvas(canvasId, errId, driftId, bins, pos, peakRest) {
  const canvas = $(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const rad = 68;
  const step = (Math.PI * 2) / CIRC_BINS;

  ctx.clearRect(0, 0, w, h);

  // Inner concentric guides (50%, 75%) & crosshair
  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.lineWidth = 1;
  for (const frac of [0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - rad - 10, cy);
  ctx.lineTo(cx + rad + 10, cy);
  ctx.moveTo(cx, cy - rad - 10);
  ctx.lineTo(cx, cy + rad + 10);
  ctx.stroke();

  // Compute filled bins, RMS error, and overshoot slivers outside r = 1.0
  let filled = 0;
  let sqErr = 0;
  let firstIdx = -1;
  for (let i = 0; i < CIRC_BINS; i++) {
    const val = bins[i];
    if (val > 0) {
      filled++;
      sqErr += (val - 1) * (val - 1);
      if (firstIdx < 0) firstIdx = i;
    }
  }

  if (firstIdx >= 0) {
    // Soft outer-envelope polygon fill
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= CIRC_BINS; i++) {
      const idx = i % CIRC_BINS;
      const val = bins[idx];
      if (val > 0) {
        const a = idx * step;
        const px = cx + Math.cos(a) * Math.min(val, 1.24) * rad;
        const py = cy + Math.sin(a) * Math.min(val, 1.24) * rad;
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(63, 200, 180, 0.14)";
    ctx.fill();

    // Highlight only segments extending outside the ideal unit circle (r > 1.0)
    for (let i = 0; i < CIRC_BINS; i++) {
      const val = bins[i];
      if (val <= 1.0) continue;
      const overPct = (val - 1) * 100;
      const a0 = i * step;
      const a1 = a0 + step + 0.008;
      const rr = Math.min(val, 1.24) * rad;
      ctx.fillStyle = overPct <= 8
        ? "rgba(63, 200, 180, 0.28)"
        : overPct <= 15
          ? "rgba(227, 178, 90, 0.36)"
          : "rgba(232, 105, 91, 0.42)";
      ctx.beginPath();
      ctx.arc(cx, cy, rr, a0, a1);
      ctx.arc(cx, cy, rad, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }

    // Color-graded outer trace over contiguous visited arcs (gaps stay open)
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    for (let s = 0; s < CIRC_BINS; s++) {
      const i0 = (firstIdx + s) % CIRC_BINS;
      const i1 = (i0 + 1) % CIRC_BINS;
      const v0 = bins[i0];
      const v1 = bins[i1];
      if (v0 <= 0 || v1 <= 0) continue;
      const devPct = Math.max(Math.abs(v0 - 1), Math.abs(v1 - 1)) * 100;
      ctx.strokeStyle = errColor(devPct, 8, 15);
      const a0 = i0 * step;
      const a1 = i1 * step;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * Math.min(v0, 1.24) * rad, cy + Math.sin(a0) * Math.min(v0, 1.24) * rad);
      ctx.lineTo(cx + Math.cos(a1) * Math.min(v1, 1.24) * rad, cy + Math.sin(a1) * Math.min(v1, 1.24) * rad);
      ctx.stroke();
    }
  }

  // Dashed ideal unit circle (r = 1.0) on top
  ctx.strokeStyle = "#9aa1ab";
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Live stick position line + dot
  const lx = cx + pos[0] * rad;
  const ly = cy + pos[1] * rad;
  ctx.strokeStyle = "rgba(232, 234, 237, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(lx, ly);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#101215";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(lx, ly, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const errEl = $(errId);
  if (errEl) {
    const covPct = Math.round((filled / CIRC_BINS) * 100);
    if (filled < 12) {
      errEl.className = "mono";
      errEl.textContent = covPct > 0 ? `${covPct}% swept` : "—";
    } else {
      const pct = Math.sqrt(sqErr / filled) * 100;
      errEl.className = `mono ${errClass(pct, 8, 15)}`;
      errEl.textContent = covPct < 98 ? `${pct.toFixed(1)}% · ${covPct}%` : `${pct.toFixed(1)}%`;
    }
  }

  const driftEl = $(driftId);
  if (driftEl) {
    const rPct = Math.hypot(pos[0], pos[1]) * 100;
    const peakPct = peakRest * 100;
    driftEl.className = `mono sm ${rPct <= 25 ? errClass(Math.max(rPct, peakPct), 3, 8) : ""}`;
    driftEl.textContent = rPct <= 25
      ? `${rPct.toFixed(1)}% / ${peakPct.toFixed(1)}%`
      : `— / ${peakPct.toFixed(1)}%`;
  }
}

function drawCircPlots() {
  drawCircCanvas("circ-left", "circ-left-err", "circ-left-drift", state.circL, state.circPosL, state.driftPeakL);
  drawCircCanvas("circ-right", "circ-right-err", "circ-right-drift", state.circR, state.circPosR, state.driftPeakR);
  state.gpCircDirty = false;
}

function resetCircularity() {
  state.circL.fill(0);
  state.circR.fill(0);
  state.driftPeakL = 0;
  state.driftPeakR = 0;
  state.restSinceL = 0;
  state.restSinceR = 0;
  const rec = state.gpSessions.get(state.gpLastId);
  if (rec) {
    rec.driftPeakL = 0;
    rec.driftPeakR = 0;
  }
  drawCircPlots();
}

function stopGamepadPolling() {
  if (state.gpRaf) {
    cancelAnimationFrame(state.gpRaf);
    state.gpRaf = 0;
  }
}

function startGamepadPolling() {
  if (state.activeTab !== "diagnostics" || state.gpRaf) return;
  const render = () => {
    if (state.activeTab !== "diagnostics") {
      state.gpRaf = 0;
      return;
    }
    const pads = getConnectedGamepads();
    let gp = getActiveGamepad();
    if (pads.length >= 2 && gp) {
      const now = performance.now();
      let activeChanged = false;
      let otherActivated = null;
      for (const g of pads) {
        const changed = gamepadDidActivate(g);
        if (g.index === gp.index) {
          if (changed) activeChanged = true;
        } else if (changed && !otherActivated) {
          otherActivated = g;
        }
      }
      if (otherActivated && !activeChanged && now - state.gpAutoSwitchAt > 300) {
        state.gpAutoSwitchAt = now;
        gp = selectGamepad(otherActivated.index);
      }
    }
    renderGamepadSwitcher(pads, gp);
  if (!gp) {
    if (state.gpMode) {
      state.gpMode = "";
      updateBadge();
    }
    const hidDev = state.motionDev || state.tunePad?.device || null;
    if (state.pad) {
      const msg = "Exit bootloader mode (unplug and power on normally) to test the controller.";
      if (state.gpMountedKey !== `empty:${msg}`) mountGamepadEmpty(msg);
    } else if (hidDev) {
      const modeName = detectControllerMode("", {
        vendorId: hidDev.vendorId,
        productId: hidDev.productId,
        tuneInfo: state.tuneInfo,
      });
      const msg = `Connected (${modeName}). Press any button once so the browser unlocks live Gamepad API input.`;
      const key = `hid-wait:${modeName}`;
      if (state.gpMountedKey !== key) {
        state.gpMountedKey = key;
        $("gamepad-area").innerHTML = `<div class="test"><div class="test-pic-col"><div class="test-pic">${padSvg(ACCENT, false, "test-g")}</div><h2 class="test-caption">Controller Test</h2></div><div class="test-span-rest"><dl class="rows"><dt>Active mode</dt><dd>${modeName}</dd><dt>Status</dt><dd>Connected via WebHID</dd></dl><p class="res">${msg}</p></div></div>`;
      }
    } else {
      const msg = "No controller detected yet. Connect by Bluetooth, cable, or 2.4 GHz, then press any button.";
      if (state.gpMountedKey !== `empty:${msg}`) mountGamepadEmpty(msg);
    }
    state.gpRaf = requestAnimationFrame(render);
    return;
  }

  const modeName = detectControllerMode(gp.id, { tuneInfo: state.tuneInfo });
  if (state.gpMode !== modeName) {
    state.gpMode = modeName;
    updateBadge();
  }
  const gpKey = `${gp.index}:${gp.id}`;
  if (gpKey !== state.gpLastId) {
    state.gpLastId = gpKey;
    loadGamepadSession(gpKey);
    state.gpLastSeenSig = "";
    state.gpLastPressedSig = "";
    drawCircPlots();
    paintSeen();
  }
  const liveKey = `live:${gpKey}:${modeName}:${Boolean(gp.vibrationActuator)}:${supportsPaddles(gp, modeName)}`;
  if (state.gpMountedKey !== liveKey) {
    state.gpMountedKey = liveKey;
    state.gpLastSeenSig = "";
    state.gpLastPressedSig = "";
    mountGamepadLive(gp, modeName);
  }

  const pressed = new Set();
  STD_BUTTONS.forEach((name, i) => {
    if (gp.buttons[i] && gp.buttons[i].pressed) {
      pressed.add(name);
      state.gpSeen.add(name);
    }
  });
  if (modeName.startsWith("8BitDo Stock")) {
    for (const k of PADDLE_KEYS) {
      if (state.motionPaddles[k]) {
        pressed.add(k);
        state.gpSeen.add(k);
      }
    }
  }
  for (const [k, i] of Object.entries(EXTRA_BUTTON_IDX)) {
    if (gp.buttons[i] && gp.buttons[i].pressed) {
      pressed.add(k);
      state.gpSeen.add(k);
    }
  }
  const lx = gp.axes[0] || 0;
  const ly = gp.axes[1] || 0;
  const rx = gp.axes[2] || 0;
  const ry = gp.axes[3] || 0;
  const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
  const rt = gp.buttons[7] ? gp.buttons[7].value : 0;

  if (Math.hypot(lx, ly) > STICK_SEEN) state.gpSeen.add("LS");
  if (Math.hypot(rx, ry) > STICK_SEEN) state.gpSeen.add("RS");
  if (lt > TRIGGER_SEEN) state.gpSeen.add("LT");
  if (rt > TRIGGER_SEEN) state.gpSeen.add("RT");

  // Animate exact padok SVG controls
  document.querySelectorAll("#test-pic [data-k]").forEach((el) => {
    const k = el.dataset.k;
    if (k === "LS" || k === "RS") {
      const [x, y] = k === "LS" ? [lx, ly] : [rx, ry];
      el.setAttribute("transform", `translate(${+(x * STICK_TRAVEL).toFixed(2)} ${+(y * STICK_TRAVEL).toFixed(2)})`);
      el.children[1].setAttribute("fill", pressed.has(k === "LS" ? "L3" : "R3") ? ACCENT : "#424851");
    } else {
      el.setAttribute(el.tagName === "path" ? "stroke" : "fill", pressed.has(k) ? ACCENT : el.dataset.off);
    }
  });
  const pressedSig = Array.from(pressed).sort().join(",");
  if (pressedSig !== state.gpLastPressedSig) {
    state.gpLastPressedSig = pressedSig;
    document.querySelectorAll("#test-seen [data-c]").forEach((el) => el.classList.toggle("now", pressed.has(el.dataset.c)));
  }
  const seenSig = String(state.gpSeen.size);
  if (seenSig !== state.gpLastSeenSig) {
    state.gpLastSeenSig = seenSig;
    paintSeen();
  }
  const ltPct = Math.round(lt * 100);
  const rtPct = Math.round(rt * 100);
  const ltBar = $("test-lt");
  const rtBar = $("test-rt");
  const ltTxt = $("test-lt-pct");
  const rtTxt = $("test-rt-pct");
  if (ltBar) ltBar.style.width = `${ltPct}%`;
  if (rtBar) rtBar.style.width = `${rtPct}%`;
  if (ltTxt) ltTxt.textContent = `${ltPct}%`;
  if (rtTxt) rtTxt.textContent = `${rtPct}%`;

    // Update stick circularity & settled resting center drift/noise
    const prevLx = state.circPosL[0];
    const prevLy = state.circPosL[1];
    const prevRx = state.circPosR[0];
    const prevRy = state.circPosR[1];
    const dlx = lx - prevLx;
    const dly = ly - prevLy;
    const drx = rx - prevRx;
    const dry = ry - prevRy;
    const posChanged =
      Math.abs(dlx) > 0.002 ||
      Math.abs(dly) > 0.002 ||
      Math.abs(drx) > 0.002 ||
      Math.abs(dry) > 0.002;
    state.circPosL[0] = lx;
    state.circPosL[1] = ly;
    state.circPosR[0] = rx;
    state.circPosR[1] = ry;
    const nowMs = performance.now();
    const rl = Math.hypot(lx, ly);
    const rr = Math.hypot(rx, ry);
    let driftChanged = false;
    // Ignore snap-release transit frames: require stick to stay inside r<0.20 at low velocity for >=180 ms.
    if (rl < 0.2 && Math.hypot(dlx, dly) < 0.015) {
      if (!state.restSinceL) state.restSinceL = nowMs;
      if (nowMs - state.restSinceL >= 180 && rl > state.driftPeakL) {
        state.driftPeakL = rl;
        const rec = state.gpSessions.get(state.gpLastId);
        if (rec) rec.driftPeakL = rl;
        driftChanged = true;
      }
    } else {
      state.restSinceL = 0;
    }
    if (rr < 0.2 && Math.hypot(drx, dry) < 0.015) {
      if (!state.restSinceR) state.restSinceR = nowMs;
      if (nowMs - state.restSinceR >= 180 && rr > state.driftPeakR) {
        state.driftPeakR = rr;
        const rec = state.gpSessions.get(state.gpLastId);
        if (rec) rec.driftPeakR = rr;
        driftChanged = true;
      }
    } else {
      state.restSinceR = 0;
    }
    const binL = updateCircSample(state.circL, lx, ly);
    const binR = updateCircSample(state.circR, rx, ry);
    if (posChanged || binL || binR || driftChanged || state.gpCircDirty) {
      drawCircPlots();
    }

    state.gpRaf = requestAnimationFrame(render);
  };
  state.gpRaf = requestAnimationFrame(render);
}

// ============================================================================
// Motion (Gyroscope & Accelerometer) via WebHID
// ============================================================================

function setSignedBar(id, value, scale) {
  const el = $(id);
  if (!el) return;
  const norm = Math.max(-1, Math.min(1, value / scale));
  const half = Math.abs(norm) * 50;
  el.style.left = norm >= 0 ? "50%" : `${50 - half}%`;
  el.style.width = `${half}%`;
}

function updateMotionUi(sample) {
  if (!sample) return;
  $("m-ax").textContent = String(sample.ax);
  $("m-ay").textContent = String(sample.ay);
  $("m-az").textContent = String(sample.az);
  $("m-gx").textContent = String(sample.gx);
  $("m-gy").textContent = String(sample.gy);
  $("m-gz").textContent = String(sample.gz);
  setSignedBar("m-ax-bar", sample.ax, sample.scaleA);
  setSignedBar("m-ay-bar", sample.ay, sample.scaleA);
  setSignedBar("m-az-bar", sample.az, sample.scaleA);
  setSignedBar("m-gx-bar", sample.gx, sample.scaleG);
  setSignedBar("m-gy-bar", sample.gy, sample.scaleG);
  setSignedBar("m-gz-bar", sample.gz, sample.scaleG);
  const pill = $("motion-source-pill");
  pill.textContent = sample.source;
  pill.className = "pill ok";
  const battNote = sample.battery !== null ? ` · raw battery=${sample.battery}` : "";
  $("motion-meta").textContent = `Packets: ${state.motionCount}${battNote}`;
  $("motion-hex").textContent = bytesToHex(sample.raw).match(/.{1,2}/g)?.join(" ") || "—";
}

async function detachMotion() {
  if (state.motionDev && state.motionOnReport) {
    state.motionDev.removeEventListener("inputreport", state.motionOnReport);
  }
  if (state.motionDev && state.motionOwned) {
    try {
      if (state.motionDev.opened) await state.motionDev.close();
    } catch {
      // Ignore unplug close errors.
    }
  }
  state.motionDev = null;
  state.motionOwned = false;
  state.motionOnReport = null;
  state.motionPaddles = { PR: false, PL: false, L4: false, R4: false };
  state.motionCount = 0;
  $("motion-disconnect-btn").disabled = true;
  $("motion-connect-btn").hidden = false;
  const pill = $("motion-source-pill");
  pill.textContent = "Disconnected";
  pill.className = "pill";
  updateBadge();
}

function switch1OutputReportLength(dev) {
  for (const col of dev.collections || []) {
    for (const rep of col.outputReports || []) {
      if (rep.reportId === 0x01 && Array.isArray(rep.items) && rep.items.length) {
        const bits = rep.items.reduce((sum, it) => sum + (it.reportSize || 0) * (it.reportCount || 0), 0);
        const bytes = Math.ceil(bits / 8);
        if (bytes >= 11) return bytes;
      }
    }
  }
  return null;
}

async function sendSwitch1EnableImu(dev) {
  const detectedLen = switch1OutputReportLength(dev);
  const lengths = detectedLen ? [...new Set([detectedLen, 48, 63])] : [48, 63];
  let lastErr = null;
  for (const len of lengths) {
    try {
      // Switch 1 Pro subcommand 0x40 (Enable IMU) = 0x01 via Output Report 0x01 (48 B BLE, 63 B USB)
      const pkt = new Uint8Array(len);
      pkt.set([0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40], 1);
      pkt[9] = 0x40;
      pkt[10] = 0x01;
      await dev.sendReport(0x01, pkt);
      log(`Auto-sent Switch 1 Enable IMU subcommand (0x40 0x01, ${len} B)`);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  log(`Switch 1 IMU auto-enable failed: ${lastErr ? lastErr.message : "unknown error"}`);
}

function clearMotionUi() {
  for (const ax of ["ax", "ay", "az", "gx", "gy", "gz"]) {
    const val = $(`m-${ax}`);
    const bar = $(`m-${ax}-bar`);
    if (val) val.textContent = "0";
    if (bar) { bar.style.left = "50%"; bar.style.width = "0%"; }
  }
  const meta = $("motion-meta");
  const hex = $("motion-hex");
  if (meta) meta.textContent = "Waiting for sensor packets";
  if (hex) hex.textContent = "—";
}

async function attachMotionDevice(dev, owned) {
  await detachMotion();
  clearMotionUi();
  state.motionLast = null;
  if (!dev.opened) await dev.open();
  state.motionDev = dev;
  state.motionOwned = owned;
  state.motionCount = 0;
  state.motionOnReport = (ev) => {
    const view = ev.data;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const sample = parseMotionReport(ev.reportId, bytes);
    if (!sample) return;
    state.motionCount++;
    state.motionLast = sample;
    if (sample.paddles) state.motionPaddles = sample.paddles;
    const now = performance.now();
    if (now - state.motionLastUi >= 33) {
      state.motionLastUi = now;
      updateMotionUi(sample);
    }
  };
  dev.addEventListener("inputreport", state.motionOnReport);
  $("motion-disconnect-btn").disabled = false;
  $("motion-connect-btn").hidden = true;
  if (dev.vendorId === NINTENDO_VID && dev.productId === 0x2009) {
    await sendSwitch1EnableImu(dev);
  }
  const pill = $("motion-source-pill");
  pill.textContent = `Listening (${detectControllerMode("", { vendorId: dev.vendorId, productId: dev.productId })})`;
  pill.className = "pill accent";
  log(`Motion sensor attached: VID=0x${dev.vendorId.toString(16)} PID=0x${dev.productId.toString(16)}`);
  updateBadge();
}

async function tryAutoAttachMotion() {
  if (!("hid" in navigator) || state.motionDev || state.pad) return;
  try {
    if (state.tunePad) {
      await attachMotionDevice(state.tunePad.device, false);
      return;
    }
    const devs = await navigator.hid.getDevices();
    const candidate = devs.find(
      (d) => (d.vendorId === VID && d.productId !== BOOT_PID) || d.vendorId === NINTENDO_VID
    );
    if (candidate) {
      await attachMotionDevice(candidate, true);
    }
  } catch (err) {
    log(`Motion auto-attach skipped: ${err.message}`);
  }
}

function setupTabs() {
  const tabs = [
    ["tab-btn-firmware", "panel-firmware", "firmware"],
    ["tab-btn-tuning", "panel-tuning", "tuning"],
    ["tab-btn-diagnostics", "panel-diagnostics", "diagnostics"],
  ];
  for (const [btnId, panelId, name] of tabs) {
    $(btnId).onclick = () => {
      state.activeTab = name;
      for (const [b, p] of tabs) {
        const active = b === btnId;
        $(b).classList.toggle("active", active);
        $(b).setAttribute("aria-selected", String(active));
        $(p).hidden = !active;
      }
      if (name === "diagnostics") {
        startGamepadPolling();
        drawCircPlots();
        tryAutoAttachMotion();
      } else {
        stopGamepadPolling();
      }
    };
  }
  $("goto-firmware-btn").onclick = () => $("tab-btn-firmware").click();
}

function scheduleLiveHomeRing(pct) {
  if (state.busy) return;
  state.tunePendingPct = pct;
  if (state.tuneSendTimer) return;
  state.tuneSendTimer = setTimeout(async () => {
    state.tuneSendTimer = null;
    if (!state.tunePad || state.busy || state.tuneSending || state.tunePendingPct === null) return;
    const target = state.tunePendingPct;
    state.tunePendingPct = null;
    state.tuneSending = true;
    try {
      const reply = await state.tunePad.setHomeRing(target, false);
      state.tuneInfo = reply;
      updateTuneUi();
    } catch (err) {
      log(`Live Home Ring preview error: ${err.message}`);
      setStatus(err.message, "err", null);
    } finally {
      state.tuneSending = false;
      if (state.tunePendingPct !== null && state.tunePad && !state.busy) {
        scheduleLiveHomeRing(state.tunePendingPct);
      }
    }
  }, 55);
}

function syncTunePresets(pct) {
  setToggleGroup("#tune-ring-presets button", "ring", pct);
}

function applyTuneInfo(reply) {
  state.tuneInfo = reply;
  const active = decodeHomeRingCfg(reply.activeHrCfg);
  const pct = active.mode === "override" ? active.pct : 100;
  state.tunePreviewPct = pct;
  $("tune-ring-slider").value = String(pct);
  syncTunePresets(pct);
  const rPct = reply.activeRumblePct ?? 100;
  state.tuneRumblePct = rPct;
  $("tune-rumble-slider").value = String(rPct);
  setToggleGroup("#tune-rumble-presets button", "rumble", rPct);
  updateTuneUi();
}

function setupOptions() {
  document.querySelectorAll("#opt-variant button").forEach((btn) => {
    btn.onclick = () => {
      state.variant = btn.dataset.value;
      setToggleGroup("#opt-variant button", "value", state.variant);
      updateRingAndReview();
    };
  });
  document.querySelectorAll("#opt-xbox button").forEach((btn) => {
    btn.onclick = () => {
      state.xbox = btn.dataset.value;
      setToggleGroup("#opt-xbox button", "value", state.xbox);
      updateRingAndReview();
    };
  });
  const slider = $("opt-ring-slider");
  slider.oninput = () => {
    state.homeRing = slider.value;
    setToggleGroup("#opt-ring-presets button", "ring", state.homeRing);
    updateRingAndReview();
  };
  document.querySelectorAll("#opt-ring-presets button").forEach((btn) => {
    btn.onclick = () => {
      state.homeRing = btn.dataset.ring;
      if (btn.dataset.ring !== "stock") slider.value = btn.dataset.ring;
      setToggleGroup("#opt-ring-presets button", "ring", state.homeRing);
      updateRingAndReview();
    };
  });

  const tuneSlider = $("tune-ring-slider");
  const setRingPreview = (pct) => {
    state.tunePreviewPct = pct;
    tuneSlider.value = String(pct);
    syncTunePresets(pct);
    $("tune-ring-label").textContent = `${pct}% PWM`;
    updateRingOrb(pct);
    if (state.tunePad) scheduleLiveHomeRing(pct);
  };
  tuneSlider.oninput = () => setRingPreview(Number(tuneSlider.value));
  document.querySelectorAll("#tune-ring-presets button").forEach((btn) => {
    btn.onclick = () => setRingPreview(Number(btn.dataset.ring));
  });

  const rumbleSlider = $("tune-rumble-slider");
  const setRumblePreview = (pct) => {
    state.tuneRumblePct = pct;
    rumbleSlider.value = String(pct);
    setToggleGroup("#tune-rumble-presets button", "rumble", pct);
    $("tune-rumble-label").textContent = `${pct}%`;
    if (state.tunePad && state.tuneInfo) updateTuneUi();
  };
  rumbleSlider.oninput = () => setRumblePreview(Number(rumbleSlider.value));
  document.querySelectorAll("#tune-rumble-presets button").forEach((btn) => {
    btn.onclick = () => setRumblePreview(Number(btn.dataset.rumble));
  });

  $("base-file-input").onchange = async (ev) => {
    const input = ev.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await runJob(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const img = await loadStockImage(bytes);
      const sha = await sha256Hex(img);
      const rec = { id: `import-${Date.now()}`, name: file.name, sha, bytes: img, createdAt: new Date().toISOString() };
      await saveBackup(rec);
      state.activeBackup = rec;
      await refreshBackupsUi();
      updateReviewSummary();
      setStatus(`Imported verified stock v1.10 image: ${file.name}`, "ok", null);
    });
  };
}

function setupDialogsAndButtons() {
  $("log-toggle").onclick = () => {
    const panel = $("log-panel");
    panel.hidden = !panel.hidden;
    $("log-copy-btn").hidden = panel.hidden || state.logs.length === 0;
    $("log-toggle").textContent = panel.hidden ? "Show Log ▴" : "Hide Log ▾";
  };
  $("log-copy-btn").onclick = () => copyText($("log-output").textContent, $("log-copy-btn"));
  $("help-open").onclick = () => {
    $("help-dialog").showModal();
    $("help-top")?.focus();
  };
  $("help-close-btn").onclick = () => $("help-dialog").close();
  document.querySelectorAll("#help-dialog [data-help]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.help;
      document.querySelectorAll("#help-dialog [data-help]").forEach((b) => b.classList.toggle("on", b === btn));
      document.querySelectorAll("#help-dialog [data-hsec]").forEach((sec) => {
        sec.hidden = sec.dataset.hsec !== target;
      });
      const body = $("help-body");
      if (body) body.scrollTop = 0;
    };
  });
  $("backups-open-btn").onclick = async () => {
    await refreshBackupsUi();
    $("backups-dialog").showModal();
  };
  $("backups-close-btn").onclick = () => $("backups-dialog").close();
  $("backup-import-input").onchange = async (ev) => {
    const input = ev.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await runJob(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const img = await loadStockImage(bytes);
      const sha = await sha256Hex(img);
      const rec = { id: `import-${Date.now()}`, name: file.name, sha, bytes: img, createdAt: new Date().toISOString() };
      await saveBackup(rec);
      state.activeBackup = rec;
      await refreshBackupsUi();
      updateReviewSummary();
      setStatus("Imported verified stock v1.10 backup", "ok", null);
    });
  };
  $("confirm-dialog").addEventListener("close", () => {
    if (state.confirmResolve) {
      const r = state.confirmResolve;
      state.confirmResolve = null;
      r(false);
    }
  });
  $("confirm-cancel-btn").onclick = () => {
    $("confirm-dialog").close();
    if (state.confirmResolve) { state.confirmResolve(false); state.confirmResolve = null; }
  };
  $("confirm-ok-btn").onclick = () => {
    const r = state.confirmResolve;
    state.confirmResolve = null;
    $("confirm-dialog").close();
    if (r) r(true);
  };
  $("report-open-btn").onclick = () => {
    const lines = [
      "8BitDo Ultimate 2 Patcher Web Flasher",
      `UserAgent: ${navigator.userAgent}`,
      `WebHID supported: ${"hid" in navigator}`,
      `Detected mode: ${state.gpMode || "none"}`,
      `Options: variant=${state.variant} xbox=${state.xbox} home-ring=${state.homeRing}`,
      state.deviceInfo
        ? `BootDevice: PID=0x${state.deviceInfo.pid.toString(16)} bootSha=${state.deviceInfo.bootSha} metaOk=${state.deviceInfo.metaOk} appSha=${state.deviceInfo.curSha} hasTail=${state.deviceInfo.hasTail}`
        : "BootDevice: not connected",
      state.tuneInfo
        ? `TuneDevice: proto=v${state.tuneInfo.protoVer} variant=${state.tuneInfo.variant} xbox=${state.tuneInfo.xboxProfile} wired=${state.tuneInfo.wiredMode} btMode=${state.tuneInfo.btMode} slot=${state.tuneInfo.btSlot} batt=${state.tuneInfo.batteryPct} hrActive=0x${state.tuneInfo.activeHrCfg.toString(16)} hrSaved=0x${state.tuneInfo.savedHrCfg.toString(16)} rumbleActive=${state.tuneInfo.activeRumblePct} rumbleSaved=${state.tuneInfo.savedRumblePct}`
        : "TuneDevice: not connected",
      state.motionLast
        ? `Motion: ${state.motionLast.source} packets=${state.motionCount}`
        : "Motion: none",
      "--- Recent Log ---",
      ...state.logs.slice(-40),
    ];
    $("report-text").textContent = lines.join("\n");
    $("report-dialog").showModal();
  };
  $("report-copy-btn").onclick = () => copyText($("report-text").textContent, $("report-copy-btn"));
  $("report-close-btn").onclick = () => $("report-dialog").close();

  $("circ-reset-btn").onclick = () => resetCircularity();

  $("connect-btn").onclick = () => runJob(async () => {
    const devs = await navigator.hid.requestDevice({ filters: [{ vendorId: VID, productId: BOOT_PID }] });
    if (!devs || devs.length === 0) return;
    if (state.pad) await state.pad.close();
    state.pad = new BootPadWebHID(devs[0]);
    await state.pad.open();
    $("read-btn").disabled = false;
    log("Connected WebHID bootloader 2dc8:3208");
    await readDeviceState();
  });
  $("read-btn").onclick = () => runJob(() => readDeviceState());
  $("backup-btn").onclick = () => runJob(async () => {
    const info = state.deviceInfo || await readDeviceState();
    if (info.curSha !== STOCK_IMAGE_SHA256) {
      throw new Error("Controller is not on stock v1.10; refusing to overwrite stock backup slot. Use Full 512 KiB Dump to snapshot current flash.");
    }
    const rec = {
      id: `stock-${info.curSha.slice(0, 12)}`,
      name: "u2w-stock-v1.10.image.bin",
      sha: info.curSha,
      bytes: info.curApp,
      createdAt: new Date().toISOString(),
    };
    await saveBackup(rec);
    state.activeBackup = rec;
    await refreshBackupsUi();
    downloadBytes(rec.name, rec.bytes);
    log("Saved stock v1.10 backup to browser IndexedDB and triggered download.");
    setStatus("Stock v1.10 backup saved", "ok", null);
  });
  $("backup-full-btn").onclick = () => runJob(async () => {
    if (!state.pad) throw new Error("Connect bootloader first");
    const full = await state.pad.readRange(0, FULL_FLASH_SIZE, (d, t) => {
      setStatus("Reading full 512 KiB flash", "busy", (d / t) * 100);
    });
    const sha = await sha256Hex(full);
    log(`full 512 KiB dump SHA-256: ${sha}`);
    downloadBytes("u2w-full-512k.bin", full);
    setStatus("Full 512 KiB dump downloaded", "ok", 100);
  });
  $("dry-run-btn").onclick = () => runJob(() => runPlan(false, false));
  $("install-btn").onclick = () => runJob(() => runPlan(false, true));
  $("restore-dry-btn").onclick = () => runJob(() => runPlan(true, false));
  $("restore-btn").onclick = () => runJob(() => runPlan(true, true));
  $("download-patched-btn").onclick = () => runJob(async () => {
    const stock = await resolveStockBase();
    const doc = await fetchPatch(state.variant);
    const { image, tail } = await applyPatchObject(stock, doc, { xbox: state.xbox }, state.homeRing);
    const hrTag = parseHomeRingOption(state.homeRing).label.replace("%", "pct");
    downloadBytes(`u2w-1.10-${state.variant}-${state.xbox}-hr${hrTag}.image.bin`, image);
    if (tail.length > 0) {
      downloadBytes(`u2w-1.10-${state.variant}-${state.xbox}-hr${hrTag}.tail.bin`, tail);
    }
    log(`Downloaded patched ${state.variant} image (${await sha256Hex(image)})`);
    setStatus("Patched image downloaded", "ok", null);
  });

  // Match all 8BitDo PIDs (wired D-Input puts vendor reports 0x02/0x81 inside Gamepad collection 0x01/0x05).
  $("tune-connect-btn").onclick = () => runJob(async () => {
    const devs = await navigator.hid.requestDevice({ filters: [{ vendorId: VID }] });
    if (!devs || devs.length === 0) return;
    const dev = devs.find((d) => d.productId !== BOOT_PID);
    if (!dev) {
      throw new Error("That is bootloader mode (2dc8:3208). Unplug, hold B, and plug USB again for wired D-Input mode.");
    }
    if (state.tunePad) {
      cancelPendingLiveRing();
      if (state.motionDev && !state.motionOwned && state.motionDev === state.tunePad.device) {
        await detachMotion();
      }
      await state.tunePad.close();
    }
    state.tunePad = new TunePadWebHID(dev);
    await state.tunePad.open();
    log(`Connected WebHID controller 0x${dev.vendorId.toString(16)}:0x${dev.productId.toString(16)}`);
    setStatus("Querying controller live tuning info", "busy", null);
    try {
      const info = await state.tunePad.getInfo();
      applyTuneInfo(info);
      log(`U2T v${info.protoVer}: variant=${info.variant} wired=${info.wiredMode} activeHr=0x${info.activeHrCfg.toString(16)} savedHr=0x${info.savedHrCfg.toString(16)}`);
      setStatus("Live Tuning connected", "ok", null);
      if (!state.motionDev) await attachMotionDevice(dev, false);
    } catch (err) {
      await state.tunePad.close();
      state.tunePad = null;
      state.tuneInfo = null;
      updateTuneUi();
      throw err;
    }
  });
  $("tune-refresh-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    const info = await state.tunePad.getInfo();
    applyTuneInfo(info);
    setStatus("Live Tuning refreshed", "ok", null);
  });
  $("tune-save-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    setStatus("Saving Home Ring brightness to flash", "busy", null);
    const reply = await state.tunePad.setHomeRing(state.tunePreviewPct, true);
    applyTuneInfo(reply);
    log(`Saved live Home Ring brightness: ${state.tunePreviewPct}% PWM`);
    setStatus(`Saved Home Ring brightness (${state.tunePreviewPct}% PWM) to controller`, "ok", null);
  });
  $("tune-reset-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    setStatus("Resetting Home Ring to flash default", "busy", null);
    const reply = await state.tunePad.resetHomeRing(true);
    applyTuneInfo(reply);
    log("Reset live Home Ring override to flash default");
    setStatus("Home Ring reset to flash default", "ok", null);
  });
  $("tune-rumble-test-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    const reply = await state.tunePad.setRumble(state.tuneRumblePct, false, true);
    applyTuneInfo(reply);
    setStatus(`Sent rumble test pulse at ${state.tuneRumblePct}%`, "ok", null);
  });
  $("tune-rumble-save-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    setStatus("Saving rumble strength to flash", "busy", null);
    const reply = await state.tunePad.setRumble(state.tuneRumblePct, true, false);
    applyTuneInfo(reply);
    log(`Saved live rumble strength: ${reply.savedRumblePct}%`);
    setStatus(`Saved rumble strength (${reply.savedRumblePct}%) to controller`, "ok", null);
  });
  $("tune-rumble-reset-btn").onclick = () => runJob(async () => {
    if (!state.tunePad) return;
    cancelPendingLiveRing();
    const reply = await state.tunePad.resetRumble(true);
    applyTuneInfo(reply);
    log("Reset rumble strength to 100%");
    setStatus("Rumble strength reset to 100%", "ok", null);
  });

  $("motion-connect-btn").onclick = () => runJob(async () => {
    if (state.tunePad) {
      await attachMotionDevice(state.tunePad.device, false);
      setStatus("Listening for IMU packets on connected controller", "ok", null);
      return;
    }
    const devs = await navigator.hid.requestDevice({
      filters: [{ vendorId: VID }, { vendorId: NINTENDO_VID }],
    });
    if (!devs || devs.length === 0) return;
    const dev = devs.find((d) => !(d.vendorId === VID && d.productId === BOOT_PID));
    if (!dev) {
      throw new Error("Bootloader mode does not expose motion sensors. Connect normally via D-Input or Switch mode.");
    }
    await attachMotionDevice(dev, true);
    setStatus("Motion sensor connected", "ok", null);
  });
  $("motion-disconnect-btn").onclick = () => runJob(async () => {
    await detachMotion();
    setStatus("Motion sensor disconnected", "ok", null);
  });
}

function setupDisconnectListener() {
  if (!("hid" in navigator)) return;
  navigator.hid.addEventListener("disconnect", async (ev) => {
    if (state.pad && ev.device === state.pad.device) {
      await state.pad.close();
      state.pad = null;
      state.deviceInfo = null;
      renderDeviceInfo();
      updateReviewSummary();
      $("read-btn").disabled = true;
      log("Bootloader disconnected");
      setStatus("Bootloader disconnected", "ok", null);
    }
    if (state.motionDev && ev.device === state.motionDev) {
      await detachMotion();
      log("Motion sensor disconnected");
    }
    if (state.tunePad && ev.device === state.tunePad.device) {
      if (state.tuneSendTimer) {
        clearTimeout(state.tuneSendTimer);
        state.tuneSendTimer = null;
      }
      state.tunePendingPct = null;
      await state.tunePad.close();
      state.tunePad = null;
      state.tuneInfo = null;
      updateTuneUi();
      log("Live Tuning controller disconnected");
      setStatus("Controller disconnected", "ok", null);
    }
  });
}

async function init() {
  if (!("hid" in navigator)) {
    $("nohid-banner").hidden = false;
    $("connect-btn").disabled = true;
    $("tune-connect-btn").disabled = true;
    $("motion-connect-btn").disabled = true;
  }
  updateHeroArt();
  setupTabs();
  setupOptions();
  setupDialogsAndButtons();
  setupDisconnectListener();
  window.addEventListener("gamepadconnected", () => {
    const gp = getActiveGamepad();
    if (gp) {
      state.gpMode = detectControllerMode(gp.id, { tuneInfo: state.tuneInfo });
      updateBadge();
    }
    startGamepadPolling();
  });
  window.addEventListener("gamepaddisconnected", () => {
    const gp = getActiveGamepad();
    state.gpMode = gp ? detectControllerMode(gp.id, { tuneInfo: state.tuneInfo }) : "";
    updateBadge();
  });
  updateRingAndReview();
  updateTuneUi();
  resetCircularity();
  await refreshBackupsUi().catch((e) => log(`IndexedDB unavailable: ${e.message}`));
  updateReviewSummary();
}

init();
