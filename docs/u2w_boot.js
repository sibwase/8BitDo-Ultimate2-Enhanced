// SPDX-License-Identifier: MIT
// Pure-JS WebHID protocol and patch validation helpers for 8BitDo Ultimate 2 Wireless (v1.10).
// Exact port of tools/u2w_boot.py — contains no proprietary 8BitDo firmware bytes.

export const STOCK_DAT_SHA256 = "968edee528c23d56e2059288f90c109fa5135f060de5b403e72d0b6c50f5eb87";
export const STOCK_IMAGE_SHA256 = "43d8cd222586f8a118d867cb60b0711dee504aed1354d548958d0e985dac30e7";
export const BOOTLOADER_SHA256 = "faab5fff75e88556749d15980f84926592fc04329da2866e9af36919af529fa5";

export const VID = 0x2dc8;
export const BOOT_PID = 0x3208;
export const LOGICAL_PID = 0x6012;
export const VERSION = 110;

export const CLASS = 0x05;
export const CMD_WRITE = 0x0003;
export const CMD_ERASE = 0x0004;
export const CMD_READ = 0x0005;
export const CMD_IDENTIFY = 0x0008;

export const REPORT_SIZE = 64;
export const HEADER = 18;
export const READ_CHUNK = 46;
export const WRITE_CHUNK = 32;

export const APP_START = 0x5000;
export const IMAGE_SIZE = 0x23800;
export const APP_END = APP_START + IMAGE_SIZE;
export const SECTOR_SIZE = 0x1000;
export const ERASE_END = (APP_END + SECTOR_SIZE - 1) & -SECTOR_SIZE;
export const TAIL_SIZE = ERASE_END - APP_END;
export const METADATA_START = 0x31000;
export const METADATA_LEN = 0x34;
export const PENDING_UPDATE_MAGIC = 0xaeb14d6c;
export const WRAPPER_SIZE = 28;
export const FULL_FLASH_SIZE = 0x80000;

export const CAVE_FLASH_START = 0x0a040;
export const CAVE_FLASH_END = 0x0d000;

export const HOME_RING_HOOK_SECTIONS = new Set([
  ".hook_home_ring_blink_off",
  ".hook_home_ring_blink_on",
  ".hook_home_ring_solid_off",
  ".hook_home_ring_solid_on",
  ".hook_home_ring_init",
]);
export const HOME_RING_PWM_PERIOD = 10000;
export const HOME_RING_DEFAULT_DUTY_TICKS = 10000; // 100% (0x27102710)
export const HOME_RING_DEFAULT_WORD = ((HOME_RING_PWM_PERIOD << 16) | HOME_RING_DEFAULT_DUTY_TICKS) >>> 0;

export const PATCH_SECTIONS = [
  [".hook_profile_leds", 0x057d4, 4],
  [".elite_stack_top", 0x050d4, 4],
  [".cave", CAVE_FLASH_START, CAVE_FLASH_END - CAVE_FLASH_START],
  [".hook_conn_mtu", 0x0d48a, 4],
  [".hook_conn_param", 0x0d496, 4],
  [".hook_disconn", 0x0d4ea, 4],
  [".hook_bt_mac_init", 0x0d570, 4],
  [".hook_ble_init", 0x0d58e, 4],
  [".hook_gatt_init", 0x0d59a, 4],
  [".hook_smp_init", 0x0d5aa, 4],
  [".hook_adv_data", 0x0d5b2, 4],
  [".hook_scan_rsp", 0x0d5ba, 4],
  [".hook_bond_count", 0x0d5be, 4],
  [".hook_adv_enable", 0x0d632, 4],
  [".hook_batt_notify", 0x0d6d4, 4],
  [".hook_input_report", 0x0d6da, 4],
  [".hook_ble_app_loop", 0x0d74c, 4],
  [".hook_usb_init", 0x0d94a, 4],
  [".hook_usb_poll", 0x0d9a8, 4],
  [".hook_usb_vbus", 0x0d9c2, 4],
  [".hook_24g_init", 0x0d9ec, 4],
  [".hook_start_pairing", 0x0e174, 4],
  [".hook_batt_refresh", 0x0e1d0, 4],
  [".hook_elite_notify", 0x0e460, 4],
  [".hook_home_ring_blink_off", 0x0f54a, 12],
  [".hook_home_ring_blink_on", 0x0f566, 16],
  [".hook_home_ring_solid_off", 0x0f5ca, 4],
  [".hook_home_ring_solid_on", 0x0f5ea, 4],
  [".hook_home_ring_init", 0x0f71c, 10],
  [".hook_pair_mac_inc", 0x0fab0, 4],
  [".hook_usb_out", 0x13b0e, 4],
  [".hook_usb_cfg_desc", 0x13700, 4],
  [".hook_usb_dev_desc", 0x13714, 4],
  [".hook_usb_str_mfr", 0x1372c, 4],
  [".hook_usb_str_product", 0x13738, 4],
  [".hook_usb_hid_desc", 0x13786, 4],
  [".hook_usb_report_desc", 0x13796, 4],
  [".hook_usb_setup", 0x139f8, 4],
  [".hook_usb_setup_data", 0x13a32, 4],
  [".hook_usb_ep6_rx", 0x13b52, 4],
  [".hook_usb_ep6_vendor", 0x13b58, 4],
  [".hook_conn_interval", 0x15b5c, 4],
  [".hook_phy_update", 0x16d0c, 4],
  [".elite_name_ptr", 0x1b61c, 4],
  [".elite_pnp_ptr", 0x1b724, 4],
  [".elite_rumble_ptr", 0x1b8f0, 4],
  [".elite_map_len", 0x1b92c, 4],
  [".elite_map_ptr", 0x1b934, 4],
  [".wired_dinput_desc", 0x1bc8c, 145],
  [".cave_elite", 0x1c75c, 0x300],
  [".cave_tail", 0x286b0, 0x150],
  [".cave_ext", APP_END, TAIL_SIZE],
];

export const PATCH_SECTION_MAP = new Map(
  PATCH_SECTIONS.map(([name, addr, maxLen]) => [name, { addr, maxLen }])
);

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes, start = 0, end = bytes.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function crc16Modbus(bytes, start = 0, end = bytes.length) {
  let crc = 0xffff;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
    }
  }
  return crc & 0xffff;
}

export function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(v)) {
      throw new Error(`Invalid hex byte at offset ${i * 2}`);
    }
    out[i] = v;
  }
  return out;
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isAllBytes(bytes, value) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== value) return false;
  }
  return true;
}

export function readU16LE(bytes, off) {
  return (bytes[off] | (bytes[off + 1] << 8)) >>> 0;
}

export function readU32LE(bytes, off) {
  return (
    bytes[off] |
    (bytes[off + 1] << 8) |
    (bytes[off + 2] << 16) |
    (bytes[off + 3] << 24)
  ) >>> 0;
}

export function writeU16LE(bytes, off, val) {
  bytes[off] = val & 0xff;
  bytes[off + 1] = (val >>> 8) & 0xff;
}

export function writeU32LE(bytes, off, val) {
  bytes[off] = val & 0xff;
  bytes[off + 1] = (val >>> 8) & 0xff;
  bytes[off + 2] = (val >>> 16) & 0xff;
  bytes[off + 3] = (val >>> 24) & 0xff;
}

export async function sha256Hex(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return bytesToHex(new Uint8Array(digest));
}

export async function loadStockImage(rawBytes) {
  const data = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  let image;
  if (data.length === WRAPPER_SIZE + IMAGE_SIZE) {
    const datSha = await sha256Hex(data);
    if (datSha !== STOCK_DAT_SHA256) {
      throw new Error(".dat does not match pinned U2W v1.10 SHA-256");
    }
    if (
      readU32LE(data, 0) !== VERSION ||
      readU32LE(data, 4) !== APP_START ||
      readU32LE(data, 8) !== IMAGE_SIZE ||
      readU32LE(data, 12) !== LOGICAL_PID
    ) {
      throw new Error(".dat header does not match U2W v1.10 layout");
    }
    image = data.slice(WRAPPER_SIZE);
  } else if (data.length === FULL_FLASH_SIZE) {
    const bootSha = await sha256Hex(data.subarray(0, APP_START));
    if (bootSha !== BOOTLOADER_SHA256) {
      throw new Error("512 KiB dump bootloader does not match U2W v1.10");
    }
    image = data.slice(APP_START, APP_START + IMAGE_SIZE);
  } else if (data.length === IMAGE_SIZE) {
    image = new Uint8Array(data);
  } else {
    throw new Error(
      `Expected ${IMAGE_SIZE} bytes (raw app), ${WRAPPER_SIZE + IMAGE_SIZE} bytes (.dat), or ${FULL_FLASH_SIZE} bytes (512 KiB dump), got ${data.length}`
    );
  }
  const imgSha = await sha256Hex(image);
  if (imgSha !== STOCK_IMAGE_SHA256) {
    throw new Error("App image SHA-256 does not match stock U2W v1.10");
  }
  return image;
}

export function validateAndFixImage(candidate, stock, { fixSums = false } = {}) {
  const out = new Uint8Array(candidate);
  if (out.length !== IMAGE_SIZE) {
    throw new Error(`Image size 0x${out.length.toString(16)} != 0x${IMAGE_SIZE.toString(16)}`);
  }
  if (
    out[0x08] !== 0x4b ||
    out[0x09] !== 0x4e ||
    out[0x0a] !== 0x4c ||
    out[0x0b] !== 0x54
  ) {
    throw new Error("Missing KNLT magic at +0x08");
  }
  const ver = readU16LE(out, 0x02);
  if (ver === 0 || ver === 0xffff) {
    throw new Error(`Invalid version word 0x${ver.toString(16).padStart(4, "0")} at +0x02`);
  }
  const loadSize = readU16LE(out, 0x0c) * 16;
  if (loadSize > 0x7200) {
    throw new Error(`Load size 0x${loadSize.toString(16)} exceeds 0x7200`);
  }
  const pid = readU16LE(out, 0x1c);
  if (pid !== LOGICAL_PID) {
    throw new Error(`PID 0x${pid.toString(16).padStart(4, "0")} at +0x1c != 0x${LOGICAL_PID.toString(16)}`);
  }
  if (out[0x1e] !== stock[0x1e]) {
    throw new Error("Sum-enable flag at +0x1e must remain unchanged");
  }
  const n = readU32LE(out, 0x18);
  const stockN = readU32LE(stock, 0x18);
  if (n !== stockN) {
    throw new Error(`Code length N=0x${n.toString(16)} differs from stock 0x${stockN.toString(16)}`);
  }
  const d = n + 4;
  const m = readU32LE(stock, n + 0x18);
  if (!bytesEqual(out.subarray(d, d + m + 4), stock.subarray(d, d + m + 4))) {
    throw new Error("RISC-V peer image / data sum differs from stock (refusing)");
  }

  // Match Python's `zlib.crc32(data) ^ 0xffffffff`
  const calcCrc = (crc32(out, 0, n - 4) ^ 0xffffffff) >>> 0;
  let calcSum = 0;
  for (let i = 0; i < n - 4; i++) {
    calcSum = (calcSum + out[i]) >>> 0;
  }
  const storedCrc = readU32LE(out, n - 4);
  const storedSum = readU32LE(out, n);

  if (fixSums) {
    writeU32LE(out, n - 4, calcCrc);
    writeU32LE(out, n, calcSum);
  } else {
    if (storedCrc !== calcCrc) {
      throw new Error(
        `CRC-32 mismatch at +0x${(n - 4).toString(16)}: stored 0x${storedCrc.toString(16)} != 0x${calcCrc.toString(16)}`
      );
    }
    if (storedSum !== calcSum) {
      throw new Error(
        `Code sum mismatch at +0x${n.toString(16)}: stored 0x${storedSum.toString(16)} != 0x${calcSum.toString(16)}`
      );
    }
  }
  return out;
}

export function validateUpdateMetadata(meta) {
  if (meta.length !== METADATA_LEN) {
    throw new Error(`Update metadata length ${meta.length} != ${METADATA_LEN}`);
  }
  if (isAllBytes(meta, 0xff)) {
    return; // Factory-erased metadata: no staged update.
  }
  const storedCrc = readU16LE(meta, 0x30);
  const calcCrc = crc16Modbus(meta, 0, 0x30);
  if (storedCrc !== calcCrc) {
    throw new Error(
      `Update metadata CRC-16 mismatch (0x${storedCrc.toString(16)} != 0x${calcCrc.toString(16)})`
    );
  }
  const pending = readU32LE(meta, 0x18);
  if (pending === PENDING_UPDATE_MAGIC) {
    throw new Error(
      "A staged firmware update is pending in [0x31000, 0x31034) and would overwrite the app on reboot. Boot normally once to let it complete first."
    );
  }
  if (pending !== 0) {
    throw new Error(`Unexpected non-idle update metadata pending flag 0x${pending.toString(16)}`);
  }
}

export function parseHomeRingOption(value) {
  const raw = String(value).trim();
  if (raw.toLowerCase() === "stock") {
    return { mode: "stock", ticks: null, label: "stock" };
  }
  const pctStr = raw.endsWith("%") ? raw.slice(0, -1).trim() : raw;
  if (!pctStr) {
    throw new Error(`Invalid --home-ring value "${value}"; expected 0..100 or "stock"`);
  }
  const pct = Number(pctStr);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new Error(`Home Ring percentage ${pctStr} must be between 0 and 100`);
  }
  const ticks = Math.max(0, Math.min(HOME_RING_PWM_PERIOD, Math.round((pct * HOME_RING_PWM_PERIOD) / 100)));
  const actualPct = Number(((ticks * 100) / HOME_RING_PWM_PERIOD).toFixed(2));
  return { mode: "pwm", ticks, label: `${actualPct}%` };
}

function applySections(stock, sections, skipNames = new Set()) {
  const buf = new Uint8Array(stock);
  let tail = new Uint8Array(0);
  const seen = new Set();
  const placed = [];
  const caveRanges = [];

  for (const sec of sections) {
    const name = sec.name;
    const spec = PATCH_SECTION_MAP.get(name);
    if (!spec) throw new Error(`Unexpected patch section "${name}"`);
    if (seen.has(name)) throw new Error(`Duplicate patch section "${name}"`);
    seen.add(name);

    const flashAddr = Number(sec.flash_addr);
    if (flashAddr !== spec.addr) {
      throw new Error(`Section ${name} address 0x${flashAddr.toString(16)} != expected 0x${spec.addr.toString(16)}`);
    }
    const blob = hexToBytes(sec.data_hex);
    if (blob.length === 0 || blob.length > spec.maxLen) {
      throw new Error(`Section ${name} size ${blob.length} outside 1..${spec.maxLen}`);
    }
    if (skipNames.has(name)) continue;

    if (name === ".cave_ext") {
      tail = new Uint8Array(blob);
      caveRanges.push({ name, start: flashAddr, length: blob.length });
      continue;
    }

    const imgOff = flashAddr - APP_START;
    const imgEnd = imgOff + blob.length;
    if (imgOff < 0 || imgEnd > IMAGE_SIZE) {
      throw new Error(`Section ${name} out of bounds at 0x${flashAddr.toString(16)}`);
    }
    for (const prev of placed) {
      if (imgOff < prev.end && prev.start < imgEnd) {
        throw new Error(`Section ${name} overlaps ${prev.name}`);
      }
    }
    placed.push({ start: imgOff, end: imgEnd, name });

    if (name === ".cave" || name === ".cave_elite" || name === ".cave_tail") {
      if (!isAllBytes(buf.subarray(imgOff, imgEnd), 0)) {
        throw new Error(`Cave at 0x${flashAddr.toString(16)} is not all zeros in stock`);
      }
    }
    buf.set(blob, imgOff);
    if (name === ".cave") {
      caveRanges.push({ name, start: flashAddr, length: blob.length });
    }
  }
  return { buf, tail, caveRanges };
}

function findHomeRingDutyAddr(doc, buf, tail, caveRanges) {
  const needle = new Uint8Array(4);
  writeU32LE(needle, 0, HOME_RING_DEFAULT_WORD);

  if (doc.home_ring_duty_addr !== undefined && doc.home_ring_duty_addr !== null) {
    const addr = Number(doc.home_ring_duty_addr);
    if (addr % 4 !== 0) {
      throw new Error(`home_ring_duty_addr 0x${addr.toString(16)} is not 4-byte aligned`);
    }
    for (const r of caveRanges) {
      if (r.start <= addr && addr + 4 <= r.start + r.length) {
        const region = r.name === ".cave_ext" ? tail : buf;
        const off = addr - (r.name === ".cave_ext" ? APP_END : APP_START);
        if (!bytesEqual(region.subarray(off, off + 4), needle)) {
          throw new Error(`Unexpected word at home_ring_duty_addr 0x${addr.toString(16)}`);
        }
        return { secName: r.name, addr };
      }
    }
    throw new Error(`home_ring_duty_addr 0x${addr.toString(16)} outside .cave/.cave_ext`);
  }

  const matches = [];
  for (const r of caveRanges) {
    const region = r.name === ".cave_ext" ? tail : buf;
    const base = r.name === ".cave_ext" ? APP_END : APP_START;
    const secOff = r.start - base;
    for (let rel = 0; rel <= r.length - 4; rel += 4) {
      if (bytesEqual(region.subarray(secOff + rel, secOff + rel + 4), needle)) {
        matches.push({ secName: r.name, addr: r.start + rel });
      }
    }
  }
  if (matches.length !== 1) {
    throw new Error(
      `Expected 1 Home Ring duty word (0x${HOME_RING_DEFAULT_WORD.toString(16)}) in .cave/.cave_ext, found ${matches.length}`
    );
  }
  return matches[0];
}

export async function applyPatchObject(stock, doc, options = null, homeRing = null) {
  if (doc.format !== "u2w-telink-patch-v1") {
    throw new Error(`Unsupported patch format: ${String(doc.format)}`);
  }
  const stockSha = await sha256Hex(stock);
  if (doc.base_image_sha256 !== stockSha) {
    throw new Error("Stock image SHA-256 does not match patch base_image_sha256");
  }
  let expected = doc.patched_image_sha256;
  let expectedTail = doc.patched_tail_sha256 ?? null;

  if (!Array.isArray(doc.sections) || doc.sections.length === 0) {
    throw new Error("Patch file has no sections");
  }
  const declared = doc.options || {};
  const requested = options || {};
  for (const name of Object.keys(requested)) {
    if (!(name in declared)) {
      throw new Error(`Patch file has no option "${name}"`);
    }
  }
  const sections = [...doc.sections];
  for (const [name, opt] of Object.entries(declared)) {
    const choice = requested[name] ?? opt.default;
    const choices = opt.choices || {};
    if (!(choice in choices)) {
      throw new Error(`Option ${name}: unknown choice "${choice}"`);
    }
    sections.push(...choices[choice].sections);
    expected = choices[choice].patched_image_sha256;
    if ("patched_tail_sha256" in choices[choice]) {
      expectedTail = choices[choice].patched_tail_sha256;
    }
  }
  if (typeof expected !== "string" || expected.length !== 64) {
    throw new Error("Patch file is missing a valid 64-char patched_image_sha256");
  }

  const { buf, tail, caveRanges } = applySections(stock, sections);
  const patched = validateAndFixImage(buf, stock, { fixSums: true });
  const gotSha = await sha256Hex(patched);
  if (gotSha !== expected) {
    throw new Error(`Patched image SHA-256 ${gotSha} != expected ${expected}`);
  }
  if (tail.length > 0 || expectedTail !== null) {
    if (typeof expectedTail !== "string" || expectedTail.length !== 64) {
      throw new Error("Patch file with .cave_ext is missing a valid 64-char patched_tail_sha256");
    }
    if (tail.length === 0) {
      throw new Error("Patch file declares patched_tail_sha256 without a .cave_ext section");
    }
    const tailSha = await sha256Hex(tail);
    if (tailSha !== expectedTail) {
      throw new Error(`Patched tail SHA-256 ${tailSha} != expected ${expectedTail}`);
    }
  }

  if (homeRing === null || homeRing === undefined) {
    return { image: patched, tail };
  }

  const hr = parseHomeRingOption(homeRing);
  const secNames = new Set(sections.map((s) => s.name));
  for (const req of HOME_RING_HOOK_SECTIONS) {
    if (!secNames.has(req)) {
      throw new Error("Patch file does not include Home Ring PWM hooks");
    }
  }

  if (hr.mode === "stock") {
    const res = applySections(stock, sections, HOME_RING_HOOK_SECTIONS);
    return {
      image: validateAndFixImage(res.buf, stock, { fixSums: true }),
      tail: res.tail,
    };
  }

  if (hr.ticks === HOME_RING_DEFAULT_DUTY_TICKS) {
    return { image: patched, tail };
  }

  const loc = findHomeRingDutyAddr(doc, buf, tail, caveRanges);
  const newWord = new Uint8Array(4);
  writeU32LE(newWord, 0, ((HOME_RING_PWM_PERIOD << 16) | hr.ticks) >>> 0);
  if (loc.secName === ".cave_ext") {
    const outTail = new Uint8Array(tail);
    outTail.set(newWord, loc.addr - APP_END);
    return { image: patched, tail: outTail };
  }

  const outApp = new Uint8Array(patched);
  outApp.set(newWord, loc.addr - APP_START);
  return {
    image: validateAndFixImage(outApp, stock, { fixSums: true }),
    tail,
  };
}

/**
 * Inspect an installed [0x5000, 0x29000) flash dump against the published dist patch JSONs
 * (switch1 & switch2) to detect the flashed variant, Xbox BLE profile, and Home Ring default.
 * Zero proprietary bytes are needed; optional `stock` verifies exact "Stock GPIO" hook bytes.
 */
export function detectInstalledConfig(appAndTail, distDocs, stock = null) {
  const app = appAndTail.subarray(0, IMAGE_SIZE);
  const tail = appAndTail.subarray(IMAGE_SIZE);
  const readRegion = (addr, len) => {
    if (addr >= APP_END) {
      const off = addr - APP_END;
      return off + len <= tail.length ? tail.subarray(off, off + len) : null;
    }
    const off = addr - APP_START;
    return off >= 0 && off + len <= app.length ? app.subarray(off, off + len) : null;
  };
  const readDuty = (addr) => {
    const word = readRegion(addr, 4);
    if (!word) return null;
    const raw = readU32LE(word, 0);
    const period = raw >>> 16;
    const ticks = raw & 0xffff;
    if (period !== HOME_RING_PWM_PERIOD || ticks > HOME_RING_PWM_PERIOD) return null;
    const pct = Number(((ticks * 100) / HOME_RING_PWM_PERIOD).toFixed(2));
    return { mode: "pwm", ticks, pct, label: `${pct}%` };
  };
  const checkSections = (doc, choiceSections, dutyAddr) => {
    const allSecs = [...doc.sections, ...choiceSections];
    const hasHookPatch = allSecs.some((s) => HOME_RING_HOOK_SECTIONS.has(s.name));
    let hooksPatched = 0;
    let hooksStock = 0;
    let hooksTotal = 0;
    let extLen = 0;

    for (const sec of allSecs) {
      const expected = hexToBytes(sec.data_hex);
      const actual = readRegion(Number(sec.flash_addr), expected.length);
      if (!actual) return null;
      if (sec.name === ".cave_ext") extLen = expected.length;

      if (HOME_RING_HOOK_SECTIONS.has(sec.name)) {
        hooksTotal++;
        if (bytesEqual(actual, expected)) {
          hooksPatched++;
        } else if (stock) {
          const stkOff = Number(sec.flash_addr) - APP_START;
          if (bytesEqual(actual, stock.subarray(stkOff, stkOff + expected.length))) {
            hooksStock++;
          } else {
            return null;
          }
        } else {
          // Without stock image we can still recognize non-patched hooks conservatively later.
          hooksStock++;
        }
        continue;
      }

      if (dutyAddr !== null && (sec.name === ".cave" || sec.name === ".cave_ext")) {
        const base = Number(sec.flash_addr);
        if (base <= dutyAddr && dutyAddr + 4 <= base + expected.length) {
          const rel = dutyAddr - base;
          if (!bytesEqual(actual.subarray(0, rel), expected.subarray(0, rel))) return null;
          if (!bytesEqual(actual.subarray(rel + 4), expected.subarray(rel + 4))) return null;
          continue;
        }
      }

      if (!bytesEqual(actual, expected)) return null;
    }

    if (extLen > 0) {
      if (!isAllBytes(tail.subarray(extLen), 0xff)) return null;
    } else if (!isAllBytes(tail, 0xff)) {
      return null;
    }

    if (!hasHookPatch) {
      return { homeRingMode: "stock", homeRingPct: null, homeRingLabel: "Stock GPIO" };
    }
    if (hooksPatched === hooksTotal) {
      const duty = dutyAddr !== null ? readDuty(dutyAddr) : null;
      if (!duty) return null;
      return { homeRingMode: "pwm", homeRingPct: duty.pct, homeRingLabel: `${duty.label} PWM` };
    }
    if (hooksStock === hooksTotal) {
      return {
        homeRingMode: "stock",
        homeRingPct: null,
        homeRingLabel: stock ? "Stock GPIO" : "Stock GPIO (likely)",
        unverifiedStockHooks: !stock,
      };
    }
    return null;
  };

  for (const [variant, doc] of Object.entries(distDocs)) {
    if (!doc) continue;
    let dutyAddr = null;
    try {
      const { buf, tail: simTail, caveRanges } = applySections(
        new Uint8Array(IMAGE_SIZE),
        doc.sections
      );
      dutyAddr = findHomeRingDutyAddr(doc, buf, simTail, caveRanges).addr;
    } catch {
      dutyAddr = null;
    }
    const choices = doc.options?.xbox?.choices || {};
    for (const [xbox, ch] of Object.entries(choices)) {
      const matched = checkSections(doc, ch.sections || [], dutyAddr);
      if (matched) {
        const { unverifiedStockHooks, ...rest } = matched;
        return { kind: unverifiedStockHooks ? "older" : "exact", variant, xbox, ...rest };
      }
    }
  }

  // Fallback for older custom builds whose .cave/.cave_ext differs from latest dist.
  let variant = null;
  if (!isAllBytes(tail, 0xff) || !isAllBytes(app.subarray(0x286b0 - APP_START, 0x28800 - APP_START), 0)) {
    variant = "switch2";
  } else {
    const sw1Mfr = distDocs.switch1?.sections?.find((s) => s.name === ".hook_usb_str_mfr");
    const sw2Setup = distDocs.switch2?.sections?.find((s) => s.name === ".hook_usb_setup");
    if (sw1Mfr && bytesEqual(readRegion(Number(sw1Mfr.flash_addr), 4) || new Uint8Array(0), hexToBytes(sw1Mfr.data_hex))) {
      variant = "switch1";
    } else if (sw2Setup && bytesEqual(readRegion(Number(sw2Setup.flash_addr), 4) || new Uint8Array(0), hexToBytes(sw2Setup.data_hex))) {
      variant = "switch2";
    }
  }

  let xbox = null;
  const guessDoc = variant ? distDocs[variant] : (distDocs.switch2 || distDocs.switch1);
  if (guessDoc?.options?.xbox?.choices) {
    for (const [choiceName, ch] of Object.entries(guessDoc.options.xbox.choices)) {
      const caveElite = (ch.sections || []).find((s) => s.name === ".cave_elite");
      if (!caveElite) continue;
      const exp = hexToBytes(caveElite.data_hex);
      const act = readRegion(Number(caveElite.flash_addr), exp.length);
      if (act && bytesEqual(act, exp)) {
        xbox = choiceName;
        break;
      }
    }
  }
  // Stable fallback across builds: .elite_map_len at 0x1b92c (198=series, 219=elite, 113=elite-legacy).
  if (!xbox) {
    const mapLenByte = readRegion(0x1b92c, 1);
    if (mapLenByte) {
      const m = mapLenByte[0];
      if (m === 198) xbox = "series";
      else if (m === 219) xbox = "elite";
      else if (m === 113) xbox = "elite-legacy";
    }
  }

  // Locate Home Ring duty word via adjacent [home_ring_duty_on, home_ring_duty_zero] literal pair.
  const scanHomeRingPair = (bytes) => {
    const hits = [];
    for (let i = 0; i + 8 <= bytes.length; i += 4) {
      const w0 = readU32LE(bytes, i);
      const w1 = readU32LE(bytes, i + 4);
      if ((w0 >>> 16) === HOME_RING_PWM_PERIOD && (w0 & 0xffff) <= HOME_RING_PWM_PERIOD &&
          w1 === ((HOME_RING_PWM_PERIOD << 16) >>> 0)) {
        hits.push(w0 & 0xffff);
      }
    }
    return hits.length === 1 ? hits[0] : null;
  };

  let homeRingMode = "unknown";
  let homeRingPct = null;
  let homeRingLabel = "Unknown (older build)";
  if (variant && distDocs[variant]) {
    const hookSecs = (distDocs[variant].sections || []).filter((s) => HOME_RING_HOOK_SECTIONS.has(s.name));
    const initHook = hookSecs.find((s) => s.name === ".hook_home_ring_init");
    const initBytes = initHook ? readRegion(Number(initHook.flash_addr), 2) : null;
    // Stock v1.10 halfword at 0x0f71c (.hook_home_ring_init) is 0xa210.
    const hasPatchedInit = initBytes && readU16LE(initBytes, 0) !== 0xa210;
    if (hasPatchedInit) {
      const region = variant === "switch2"
        ? tail
        : readRegion(0x0a040, 12224);
      const ticks = region ? scanHomeRingPair(region) : null;
      if (ticks !== null) {
        const pct = Number(((ticks * 100) / HOME_RING_PWM_PERIOD).toFixed(2));
        homeRingMode = "pwm";
        homeRingPct = pct;
        homeRingLabel = `${pct}% PWM`;
      }
    } else if (initBytes && readU16LE(initBytes, 0) === 0xa210) {
      homeRingMode = "stock";
      homeRingLabel = "Stock GPIO";
    }
  }

  return { kind: "older", variant, xbox, homeRingMode, homeRingPct, homeRingLabel };
}

export class DeviceStatusError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "DeviceStatusError";
    this.status = status;
  }
}

export function expectedSectorBytes(image, addr, tail = new Uint8Array(0)) {
  if (tail.length > TAIL_SIZE) {
    throw new Error(`Tail size ${tail.length} > ${TAIL_SIZE}`);
  }
  const off = addr - APP_START;
  if (off < 0 || addr % SECTOR_SIZE !== 0) {
    throw new Error(`Invalid sector address 0x${addr.toString(16)}`);
  }
  const combinedLen = image.length + tail.length;
  const progLen = Math.min(SECTOR_SIZE, Math.max(0, combinedLen - off));
  const out = new Uint8Array(SECTOR_SIZE);
  out.fill(0xff);
  for (let i = 0; i < progLen; i++) {
    const idx = off + i;
    out[i] = idx < image.length ? image[idx] : tail[idx - image.length];
  }
  return out;
}

export function buildBootPacket(cmd, { addr = 0, length = 0, totalLen = null, payload = new Uint8Array(0) } = {}) {
  if (cmd !== CMD_IDENTIFY && cmd !== CMD_READ && cmd !== CMD_ERASE && cmd !== CMD_WRITE) {
    throw new Error(`Unsupported command: 0x${cmd.toString(16)}`);
  }
  if (payload.length > READ_CHUNK) {
    throw new Error(`Payload too long: ${payload.length}`);
  }
  const total = totalLen === null ? length : totalLen;
  const crc = payload.length > 0 ? crc16Modbus(payload) : 0;

  // WebHID sendReport(0, data) sends a 64-byte payload without leading report ID 0x00.
  const pkt = new Uint8Array(REPORT_SIZE);
  pkt[0] = CLASS;
  writeU16LE(pkt, 1, cmd);
  writeU16LE(pkt, 3, 0);
  writeU16LE(pkt, 5, length);
  writeU16LE(pkt, 7, crc);
  writeU32LE(pkt, 9, total);
  writeU32LE(pkt, 13, addr);
  pkt.set(payload, 17);
  return pkt;
}

export function parseBootReply(reply, echo, { addr = 0, length = 0 } = {}) {
  const size = echo === CMD_IDENTIFY ? 2 : echo === CMD_READ ? length : 0;
  // WebHID inputreport DataView strips report ID byte 0, so header starts at 0 (length 17).
  const offset = reply.length >= HEADER && reply[0] === 0x00 ? 1 : 0;
  const hdrEnd = offset + HEADER - 1;
  const end = hdrEnd + size;
  if (reply.length < end) {
    throw new Error(`Short reply (${reply.length} bytes, need ${end})`);
  }
  if (reply[offset] !== CLASS) {
    throw new Error(`Unexpected reply class 0x${reply[offset].toString(16)}`);
  }
  const status = readU16LE(reply, offset + 1);
  const got = readU16LE(reply, offset + 3);
  if (got !== echo) {
    throw new Error(`Reply echoed 0x${got.toString(16)}, expected 0x${echo.toString(16)}`);
  }
  if (status !== 0) {
    throw new DeviceStatusError(
      `Device status 0x${status.toString(16).padStart(4, "0")} for cmd 0x${echo.toString(16)}`,
      status
    );
  }
  if (echo === CMD_READ) {
    const gotAddr = readU32LE(reply, offset + 13);
    const gotLen = readU16LE(reply, offset + 5);
    if (gotAddr !== addr || gotLen !== length) {
      throw new Error(
        `Read reply for 0x${gotAddr.toString(16)}+${gotLen}, expected 0x${addr.toString(16)}+${length}`
      );
    }
  }
  return reply.slice(hdrEnd, end);
}

export class BootPadWebHID {
  constructor(device, { timeoutMs = 2000, retries = 3 } = {}) {
    this.device = device;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this._queue = [];
    this._waiter = null;
    this._onInputReport = (ev) => {
      const view = ev.data;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
      if (this._waiter) {
        const w = this._waiter;
        this._waiter = null;
        w(bytes);
      } else {
        if (this._queue.length >= 64) this._queue.shift();
        this._queue.push(bytes);
      }
    };
  }

  async open() {
    if (!this.device.opened) {
      await this.device.open();
    }
    this.device.addEventListener("inputreport", this._onInputReport);
  }

  async close() {
    this.device.removeEventListener("inputreport", this._onInputReport);
    try {
      if (this.device.opened) await this.device.close();
    } catch {
      // Ignore close errors on unplug.
    }
  }

  _drain() {
    this._queue.length = 0;
  }

  _readOne(timeoutMs) {
    if (this._queue.length > 0) {
      return Promise.resolve(this._queue.shift());
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this._waiter === done) {
          this._waiter = null;
          resolve(null);
        }
      }, timeoutMs);
      const done = (bytes) => {
        clearTimeout(timer);
        resolve(bytes);
      };
      this._waiter = done;
    });
  }

  async command(cmd, { addr = 0, length = 0, totalLen = null, payload = new Uint8Array(0), timeoutMs = null, retries = null } = {}) {
    const pkt = buildBootPacket(cmd, { addr, length, totalLen, payload });
    const waitMs = timeoutMs ?? this.timeoutMs;
    const maxAttempts = retries ?? this.retries;
    let lastErr = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      this._drain();
      try {
        await this.device.sendReport(0, pkt);
      } catch (err) {
        lastErr = err;
        continue;
      }
      const deadline = performance.now() + waitMs;
      while (performance.now() < deadline) {
        const rem = Math.min(200, Math.max(1, Math.round(deadline - performance.now())));
        const reply = await this._readOne(rem);
        if (!reply) continue;
        try {
          return parseBootReply(reply, cmd, { addr, length });
        } catch (err) {
          if (err instanceof DeviceStatusError) {
            throw err;
          }
          lastErr = err;
        }
      }
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    throw new Error(`cmd 0x${cmd.toString(16)} at 0x${addr.toString(16)} failed: ${lastErr ? lastErr.message : "timeout"}`);
  }

  async identify() {
    const data = await this.command(CMD_IDENTIFY, { length: 4 });
    return readU16LE(data, 0);
  }

  async readRange(start, length, onProgress = null) {
    const out = new Uint8Array(length);
    let done = 0;
    while (done < length) {
      const want = Math.min(READ_CHUNK, length - done);
      const chunk = await this.command(CMD_READ, { addr: start + done, length: want });
      out.set(chunk, done);
      done += want;
      if (onProgress && (done % (READ_CHUNK * 16) < READ_CHUNK || done === length)) {
        onProgress(done, length);
      }
    }
    return out;
  }

  async eraseSector(addr) {
    if (addr < APP_START || addr >= ERASE_END || addr % SECTOR_SIZE !== 0) {
      throw new Error(`Refusing to erase out-of-bounds sector 0x${addr.toString(16)}`);
    }
    await this.command(CMD_ERASE, { addr, length: 0, totalLen: SECTOR_SIZE, timeoutMs: 10000, retries: 1 });
  }

  async writeChunk(addr, data) {
    if (addr < APP_START || addr + data.length > ERASE_END) {
      throw new Error(`Refusing to write out-of-bounds range [0x${addr.toString(16)}, 0x${(addr + data.length).toString(16)})`);
    }
    if (data.length < 1 || data.length > WRITE_CHUNK) {
      throw new Error(`Bad write chunk size ${data.length}`);
    }
    await this.command(CMD_WRITE, {
      addr,
      length: data.length,
      totalLen: data.length,
      payload: data,
      timeoutMs: 2000,
      retries: 1,
    });
  }
}

// ============================================================================
// U2T ("Ultimate 2 Tuning") Level 2 live USB vendor HID protocol
// Runs in wired D-Input mode over Report ID 0x81 (OUT) / 0x02 (IN), 63 B each.
// ============================================================================

export const U2T_REPORT_OUT = 0x81;
export const U2T_REPORT_IN = 0x02;
export const U2T_PAYLOAD_LEN = 63;
export const U2T_CMD_GET_INFO = 0x01;
export const U2T_CMD_SET_HOME_RING = 0x02;
export const U2T_CMD_RESET_HOME_RING = 0x03;
export const U2T_CMD_SET_RUMBLE = 0x04;
export const U2T_CMD_RESET_RUMBLE = 0x05;

export function encodeHomeRingCfg(pct) {
  const n = Math.round(Number(pct));
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new Error(`Invalid Home Ring percent: ${pct}`);
  }
  return 0x80 | n;
}

export function decodeHomeRingCfg(value) {
  const v = value & 0xff;
  if (v === 0) return { mode: "default", pct: null, label: "Flash default" };
  if ((v & 0x80) !== 0 && (v & 0x7f) <= 100) {
    const pct = v & 0x7f;
    return { mode: "override", pct, label: `${pct}% PWM` };
  }
  return { mode: "invalid", pct: null, label: `Unknown (0x${v.toString(16)})` };
}

export function buildTunePacket(cmd, arg0 = 0, arg1 = 0) {
  const pkt = new Uint8Array(U2T_PAYLOAD_LEN);
  pkt[0] = 0x55; // 'U'
  pkt[1] = 0x32; // '2'
  pkt[2] = 0x54; // 'T'
  pkt[3] = cmd & 0xff;
  pkt[4] = arg0 & 0xff;
  pkt[5] = arg1 & 0xff;
  return pkt;
}

export function parseTuneReply(reportId, data, expectedCmd = null) {
  let body = data;
  if (reportId === 0 && body.length > 0 && body[0] === U2T_REPORT_IN) {
    body = body.subarray(1);
  } else if (reportId !== U2T_REPORT_IN) {
    return null;
  }
  if (body.length < 13 || body[0] !== 0x55 || body[1] !== 0x32 || body[2] !== 0x54) {
    return null;
  }
  const cmd = body[3];
  if (expectedCmd !== null && cmd !== expectedCmd) {
    return null;
  }
  return {
    cmd,
    status: body[4],
    protoVer: body[5],
    variant: body[6], // 1 = switch1, 2 = switch2
    activeHrCfg: body[7],
    wiredMode: body[8],
    btMode: body[9],
    btSlot: body[10],
    features: body[11],
    savedHrCfg: body[12],
    batteryPct: body.length > 13 ? body[13] : null,
    activeRumblePct: body.length > 14 ? body[14] : 100,
    savedRumblePct: body.length > 15 ? body[15] : 100,
    xboxProfile: body.length > 16 ? body[16] : 0, // 0=unknown, 1=series, 2=elite, 3=elite-legacy
  };
}

export class TunePadWebHID {
  constructor(device, { timeoutMs = 1500 } = {}) {
    this.device = device;
    this.timeoutMs = timeoutMs;
    this._waiter = null;
    this._chain = Promise.resolve();
    this._onInputReport = (ev) => {
      if (ev.reportId !== U2T_REPORT_IN && ev.reportId !== 0) return;
      const view = ev.data;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
      const parsed = parseTuneReply(ev.reportId, bytes, null);
      if (!parsed || !this._waiter) return;
      const w = this._waiter;
      if (w.expectedCmd === null || parsed.cmd === w.expectedCmd) {
        this._waiter = null;
        w.resolve(parsed);
      }
    };
  }

  async open() {
    if (!this.device.opened) await this.device.open();
    this.device.addEventListener("inputreport", this._onInputReport);
  }

  async close() {
    this.device.removeEventListener("inputreport", this._onInputReport);
    if (this._waiter) {
      const w = this._waiter;
      this._waiter = null;
      w.resolve(null);
    }
    try {
      if (this.device.opened) await this.device.close();
    } catch {
      // Ignore close errors on unplug.
    }
  }

  sendCmd(cmd, arg0 = 0, arg1 = 0, timeoutMs = null) {
    const run = () => this._sendCmdOnce(cmd, arg0, arg1, timeoutMs);
    const p = this._chain.then(run, run);
    this._chain = p.catch(() => {});
    return p;
  }

  async _sendCmdOnce(cmd, arg0 = 0, arg1 = 0, timeoutMs = null) {
    const pkt = buildTunePacket(cmd, arg0, arg1);
    await this.device.sendReport(U2T_REPORT_OUT, pkt);
    const waitMs = timeoutMs ?? this.timeoutMs;
    const reply = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this._waiter?.resolve === done) {
          this._waiter = null;
          resolve(null);
        }
      }, waitMs);
      const done = (r) => {
        clearTimeout(timer);
        resolve(r);
      };
      this._waiter = { expectedCmd: cmd, resolve: done };
    });
    if (!reply) {
      throw new Error(
        "No live-tuning reply. Make sure the controller runs the updated custom firmware and is in wired D-Input mode (hold B + plug USB)."
      );
    }
    if (reply.status !== 0) {
      const msg = reply.status === 1
        ? "Invalid tuning parameter"
        : reply.status === 2
          ? "Flash save failed"
          : `Unsupported tuning command (status 0x${reply.status.toString(16)})`;
      throw new Error(msg);
    }
    return reply;
  }

  getInfo() {
    return this.sendCmd(U2T_CMD_GET_INFO, 0, 0);
  }

  setHomeRing(pct, persist = false) {
    return this.sendCmd(U2T_CMD_SET_HOME_RING, encodeHomeRingCfg(pct), persist ? 1 : 0, persist ? 4000 : 1500);
  }

  resetHomeRing(persist = true) {
    return this.sendCmd(U2T_CMD_RESET_HOME_RING, 0, persist ? 1 : 0, persist ? 4000 : 1500);
  }

  setRumble(pct, persist = false, testPulse = false) {
    const val = Math.max(0, Math.min(100, Math.round(Number(pct))));
    const flags = (persist ? 1 : 0) | (testPulse ? 2 : 0);
    return this.sendCmd(U2T_CMD_SET_RUMBLE, val, flags, persist ? 4000 : 1500);
  }

  resetRumble(persist = true) {
    return this.sendCmd(U2T_CMD_RESET_RUMBLE, 0, persist ? 1 : 0, persist ? 4000 : 1500);
  }
}

// ============================================================================
// Controller mode detection & WebHID IMU/Motion report decoders
// ============================================================================

export function detectControllerMode(idString, { vendorId = null, productId = null, tuneInfo = null } = {}) {
  const s = String(idString || "").toLowerCase();
  const vm = s.match(/vendor[:\s-]*([0-9a-f]{4})/);
  const pm = s.match(/product[:\s-]*([0-9a-f]{4})/);
  const vid = vendorId ?? (vm ? parseInt(vm[1], 16) : null);
  const pid = productId ?? (pm ? parseInt(pm[1], 16) : null);

  if ((vid === 0x057e && pid === 0x2069) || s.includes("switch 2") || s.includes("pro controller 2")) {
    return "Nintendo Switch 2";
  }
  if ((vid === 0x057e && pid === 0x2009) || s.includes("pro controller") || s.includes("nintendo switch")) {
    return "Nintendo Switch";
  }
  if ((vid === 0x045e && (pid === 0x0b22 || pid === 0x0b05)) || s.includes("elite")) {
    return "Xbox Elite Series 2";
  }
  if ((vid === 0x045e && (pid === 0x0b13 || pid === 0x028e || pid === 0x02ea || pid === 0x0b12)) ||
      s.includes("xbox") || s.includes("xinput")) {
    return "Xbox Series X|S";
  }
  if (vid === 0x2dc8 && pid === 0x3208) {
    return "Bootloader";
  }
  if ((vid === 0x2dc8 && (pid === 0x6012 || pid === 0x310b || pid === 0x310a)) || s.includes("8bitdo")) {
    const modeTag = tuneInfo && tuneInfo.wiredMode === 1 ? " (D-Input)" : "";
    return `8BitDo Stock${modeTag}`;
  }
  return "Standard Gamepad";
}

function readI16LE(bytes, off) {
  const v = bytes[off] | (bytes[off + 1] << 8);
  return (v & 0x8000) ? (v - 0x10000) : v;
}

/**
 * Decode IMU samples from WebHID inputreport data (without reportId byte):
 * - 8BitDo Stock / Wired D-Input Report 0x01 (33 B): bytes 14..25 = ax, ay, az, gx, gy, gz (s16 LE)
 * - Nintendo Switch 1 Pro Report 0x30 (>=24 B): bytes 12..23 = frame 0 ax, ay, az, gx, gy, gz (s16 LE)
 * - Nintendo Switch 2 Common Report 0x05 (>=60 B): 0x30..0x35 accel, 0x36..0x3b gyro (s16 LE)
 * - Nintendo Switch 2 Pro Report 0x09 (>=44 B): 0x21/0x25/0x29 accel (s16 LE)
 */
export function parseMotionReport(reportId, data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (reportId === 0x01 && bytes.length >= 26) {
    return {
      source: "8BitDo Stock (0x01)",
      ax: readI16LE(bytes, 14),
      ay: readI16LE(bytes, 16),
      az: readI16LE(bytes, 18),
      gx: readI16LE(bytes, 20),
      gy: readI16LE(bytes, 22),
      gz: readI16LE(bytes, 24),
      battery: bytes[13],
      paddles: {
        PR: Boolean(bytes[7] & 0x04),
        PL: Boolean(bytes[7] & 0x20),
        L4: Boolean(bytes[9] & 0x01),
        R4: Boolean(bytes[9] & 0x02),
      },
      raw: bytes.subarray(14, 26),
      scaleA: 8192,
      scaleG: 16384,
    };
  }
  if (reportId === 0x30 && bytes.length >= 24) {
    return {
      source: "Nintendo Switch (0x30)",
      ax: readI16LE(bytes, 12),
      ay: readI16LE(bytes, 14),
      az: readI16LE(bytes, 16),
      gx: readI16LE(bytes, 18),
      gy: readI16LE(bytes, 20),
      gz: readI16LE(bytes, 22),
      battery: null,
      raw: bytes.subarray(12, 24),
      scaleA: 8192,
      scaleG: 16384,
    };
  }
  if (reportId === 0x05 && bytes.length >= 0x3c) {
    return {
      source: "Nintendo Switch 2 (0x05)",
      ax: readI16LE(bytes, 0x30),
      ay: readI16LE(bytes, 0x32),
      az: readI16LE(bytes, 0x34),
      gx: readI16LE(bytes, 0x36),
      gy: readI16LE(bytes, 0x38),
      gz: readI16LE(bytes, 0x3a),
      battery: null,
      raw: bytes.subarray(0x30, 0x3c),
      scaleA: 8192,
      scaleG: 16384,
    };
  }
  if (reportId === 0x09 && bytes.length >= 0x2b) {
    return {
      source: "Nintendo Switch 2 (0x09)",
      ax: readI16LE(bytes, 0x21),
      ay: readI16LE(bytes, 0x25),
      az: readI16LE(bytes, 0x29),
      gx: 0,
      gy: 0,
      gz: 0,
      battery: null,
      raw: bytes.subarray(0x21, 0x2b),
      scaleA: 8192,
      scaleG: 16384,
    };
  }
  return null;
}
