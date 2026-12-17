#!/usr/bin/env python3
"""Static pre-build and dist patch checks for the Home Ring 1% integration."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

from u2w_boot import (  # noqa: E402
    APP_END,
    APP_START,
    HOME_RING_DEFAULT_WORD,
    HOME_RING_PWM_PERIOD,
    PATCH_SECTION_MAP,
    apply_patch_file,
    load_stock_image,
    parse_home_ring_option,
    sha256,
    validate_and_fix_image,
)

asm = (ROOT / "patches/u2w/home_ring.s").read_text()
hooks = (ROOT / "patches/u2w/hooks.s").read_text()
linker = (ROOT / "patches/u2w/link.ld").read_text()
build = (ROOT / "patches/u2w/build.py").read_text()
boot = (ROOT / "tools/u2w_boot.py").read_text()

HOOK_NAMES = (
    ".hook_home_ring_blink_off",
    ".hook_home_ring_blink_on",
    ".hook_home_ring_solid_off",
    ".hook_home_ring_solid_on",
    ".hook_home_ring_init",
)

checks = {
    "helper has switch1 and switch2 cave subsections": (
        '.section .cave.home_ring, "ax"' in asm and '.section .cave.home_ring.ext, "ax"' in asm
    ),
    "helper marks exported symbols as %function": asm.count(", %function") >= 5,
    "PWM5 ON compare is 100% at period 10000": "home_ring_duty_on:      .word 0x27102710" in asm,
    "PWM5 OFF compare is zero": "home_ring_duty_zero:    .word 0x27100000" in asm,
    "PB5 pin constant is present": "home_ring_pin:          .word 0x120" in asm,
    "all five hook stubs exist": all(
        x in hooks
        for x in (
            "_hook_home_ring_blink_off",
            "_hook_home_ring_blink_on",
            "_hook_home_ring_solid_off",
            "_hook_home_ring_solid_on",
            "_hook_home_ring_init",
        )
    ),
    "helper is linked into main cave and cave_ext": (
        "*(.cave.home_ring)" in linker and "*(.cave.home_ring.ext)" in linker
    ),
    "five hook sections are linked at their stock sites": all(
        x in linker
        for x in (
            ". = 0x0000f54a",
            ". = 0x0000f566",
            ". = 0x0000f5ca",
            ". = 0x0000f5ea",
            ". = 0x0000f71c",
        )
    ),
    "build validates exact stock call-site bytes": "HOME_RING_HOOK_STOCK" in build,
    "build validates original init epilogue": "HOME_RING_INIT_CONT_STOCK" in build,
    "patch schema accepts all five new sections": all(n in PATCH_SECTION_MAP for n in HOOK_NAMES),
}

for variant in ("switch1", "switch2"):
    patch_path = ROOT / "dist" / f"u2w-v1.10-{variant}.patch.json"
    doc = json.loads(patch_path.read_text())
    shared_names = {s["name"] for s in doc["sections"]}
    checks[f"dist {variant} includes all five Home Ring hooks"] = all(n in shared_names for n in HOOK_NAMES)
    if variant == "switch2":
        checks["dist switch2 includes .cave_ext with Home Ring payload"] = (
            ".cave_ext" in shared_names and "patched_tail_sha256" in doc
        )
    target_sec = ".cave" if variant == "switch1" else ".cave_ext"
    sec_blob = bytes.fromhex(next(s["data_hex"] for s in doc["sections"] if s["name"] == target_sec))
    needle = HOME_RING_DEFAULT_WORD.to_bytes(4, "little")
    aligned_hits = [i for i in range(0, len(sec_blob) - 3, 4) if sec_blob[i : i + 4] == needle]
    checks[f"dist {variant} {target_sec} has unique aligned duty word"] = len(aligned_hits) == 1

checks["parse_home_ring_option valid values"] = (
    parse_home_ring_option("1") == ("pwm", 100, "1%")
    and parse_home_ring_option("0.5%") == ("pwm", 50, "0.5%")
    and parse_home_ring_option("0") == ("pwm", 0, "0%")
    and parse_home_ring_option("100") == ("pwm", 10000, "100%")
    and parse_home_ring_option("STOCK") == ("stock", None, "stock")
)

def _rejects_home_ring(val: str) -> bool:
    try:
        parse_home_ring_option(val)
    except ValueError:
        return True
    return False

checks["parse_home_ring_option rejects invalid values"] = all(
    _rejects_home_ring(v) for v in ("-1", "101", "nan", "inf", "abc", "")
)

backup = ROOT / "backups" / "u2w-stock-v1.10.image.bin"
if backup.is_file():
    stock = load_stock_image(backup)
    for variant in ("switch1", "switch2"):
        patch_path = ROOT / "dist" / f"u2w-v1.10-{variant}.patch.json"
        doc = json.loads(patch_path.read_text())
        for choice in doc["options"]["xbox"]["choices"]:
            patched, tail = apply_patch_file(stock, patch_path, {"xbox": choice})
            ok = sha256(patched) == doc["options"]["xbox"]["choices"][choice]["patched_image_sha256"]
            if variant == "switch2":
                ok = ok and sha256(tail) == doc["patched_tail_sha256"]
            checks[f"replay dist {variant} xbox={choice}"] = ok

        base_img, base_tail = apply_patch_file(stock, patch_path)
        one_img, one_tail = apply_patch_file(stock, patch_path, home_ring="100")
        checks[f"home_ring=100 matches default ({variant})"] = (
            one_img == base_img and one_tail == base_tail
        )
        for pct_str, ticks in (("0", 0), ("1", 100), ("5", 500), ("25%", 2500)):
            hr_img, hr_tail = apply_patch_file(stock, patch_path, home_ring=pct_str)
            validate_and_fix_image(bytearray(hr_img), stock, fix_sums=False)
            exp_word = ((HOME_RING_PWM_PERIOD << 16) | ticks).to_bytes(4, "little")
            old_word = HOME_RING_DEFAULT_WORD.to_bytes(4, "little")
            if variant == "switch1":
                diffs = [i for i in range(len(base_img)) if base_img[i] != hr_img[i]]
                # 4-byte duty word + up to 8 bytes of CRC32/sum footer
                ok_hr = (
                    hr_tail == base_tail
                    and len(diffs) <= 12
                    and old_word in base_img
                    and hr_img[base_img.index(old_word) : base_img.index(old_word) + 4] == exp_word
                )
            else:
                diffs = [i for i in range(len(base_tail)) if base_tail[i] != hr_tail[i]]
                ok_hr = (
                    hr_img == base_img
                    and len(diffs) <= 4
                    and all(diffs[k] - diffs[0] < 4 for k in range(len(diffs)))
                    and exp_word in hr_tail
                )
            checks[f"home_ring={pct_str} patches duty ({variant})"] = ok_hr

        stk_img, stk_tail = apply_patch_file(stock, patch_path, home_ring="stock")
        validate_and_fix_image(bytearray(stk_img), stock, fix_sums=False)
        hook_restored = all(
            stk_img[s["flash_addr"] - APP_START : s["flash_addr"] - APP_START + len(bytes.fromhex(s["data_hex"]))]
            == stock[s["flash_addr"] - APP_START : s["flash_addr"] - APP_START + len(bytes.fromhex(s["data_hex"]))]
            for s in doc["sections"]
            if s["name"] in HOOK_NAMES
        )
        checks[f"home_ring=stock restores stock hooks ({variant})"] = (
            hook_restored and stk_tail == base_tail
        )

failed = [name for name, ok in checks.items() if not ok]
for name, ok in checks.items():
    print(("PASS" if ok else "FAIL") + ": " + name)
if failed:
    raise SystemExit(f"{len(failed)} Home Ring static check(s) failed")
print(f"All {len(checks)} Home Ring static checks passed. This is not a hardware test.")
