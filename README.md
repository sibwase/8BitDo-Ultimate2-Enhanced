# 8BitDo Ultimate 2 Patcher

Unofficial open-source firmware patcher, live USB tuning, and browser diagnostics for **8BitDo Ultimate 2** hardware (*Wireless* and *Bluetooth* are completely different platforms).

> [!WARNING]
> **Flash at your own risk.** The WebHID flasher supports **8BitDo Ultimate 2 Wireless (`PID 0x6012`, stock v1.10) ONLY**. Do **not** flash onto *Ultimate 2 Bluetooth*, *Ultimate 2C*, or other versions. No proprietary 8BitDo firmware is hosted in this repository. All flashers verify hardware PID and bootloader hashes before erasing anything.

**[Launch WebHID Flasher & Diagnostics →](https://sibwase.github.io/8BitDo-Ultimate2-Patcher/)** *(Chrome, Edge, Brave, Opera)*

| Hardware Target | Layout | What Gets Flashed | Tool | Guide |
| --- | --- | --- | --- | --- |
| **Ultimate 2 Wireless** (`PID 0x6012`, stock v1.10) | Xbox (A/B/X/Y) | Controller (Telink TLSR8258) | [Web Flasher](https://sibwase.github.io/8BitDo-Ultimate2-Patcher/) / `tools/flash.py` | This README |
| **Ultimate 2 Bluetooth** (`PID 0x600f`, stock v2.01) | Switch (B/A/Y/X) | Controller (Yichip YC3121-L) | `tools/u2bt_ctrl_flash.py` | [U2BT_CONTROLLER.md](U2BT_CONTROLLER.md) |
| **Ultimate 2 Bluetooth** (`PID 0x6011`, stock v1.03) | Switch (B/A/Y/X) | 2.4G Dongle (JieLi BR22) | `tools/u2bt_flash.py` | [U2BT_DONGLE.md](U2BT_DONGLE.md) |

---

## Key Features (U2W v1.10)

- **Native Nintendo Switch 2 Pro BLE** (`switch2` default) — CSA #2, 2M PHY, 5 ms polling, pairing with flash bond persistence, Home wake, 6-axis IMU, HD Rumble 2, GL/GR paddles, Capture.
- **Optional Switch 1 Pro BLE HOGP** (`--variant switch1`) — BLE (`057e:2009`) for macOS/Linux/PC with a unique MAC-based SPI `0x6000` serial (prevents duplicate entries on macOS Game Controllers) and wired Switch 1 Pro USB.
- **4 universal Bluetooth slots** (`Home + Up/Down/Left/Right`) with independent modes, MACs, and bonds — keeps Stock 8BitDo, Xbox, and Switch modes side by side.
- **Xbox BLE mode** (`--xbox series | elite | elite-legacy`) — native XInput on Windows (`series`/`elite`), independent `P1`–`P4` paddles on Windows/Linux Steam (`elite`) or Apple platforms (`elite-legacy`).
- **Wired USB Nintendo Switch modes** — hold **`Y`** while plugging in for wired Pro Controller 2 (`switch2`) or Switch 1 Pro (`switch1`) with auto console detection.
- **Configurable Home Ring PWM & live USB tuning** — default `100%` PWM (`--home-ring 0..100|stock`), live Home Ring & Rumble strength (2% steps, 1 s test pulse), and cable battery readout in wired D-Input (`Hold B + USB`).
- **Lower BLE input lag & Linux Steam fix** — caps stale TX-FIFO backlog and fixes stock PnP ID Vendor Source (`0x12` → `0x02`) so Steam Input gets gyro and extra buttons over Bluetooth.

## Which Bluetooth Mode to Use

| Host | Recommended | Notes |
| --- | --- | --- |
| **Windows** | Xbox (`--xbox series`, default) | Native XInput & rumble. Use `--xbox elite` for Steam paddles (needs Xbox Extended Feature Support). Stock mode works in Steam with gyro + 4 extra buttons. |
| **Linux / Steam Deck** | Stock 8BitDo or `--xbox elite` | Stock gives gyro + 4 extra buttons via Steam Input. `--xbox elite` exposes `P1`–`P4` without extra rules (`elite-legacy` needs [`tools/udev/61-u2w-xbox-elite.rules`](tools/udev/61-u2w-xbox-elite.rules)). |
| **macOS / iOS / tvOS** | `--xbox elite-legacy` or `--variant switch1` | `elite-legacy` exposes `P1`–`P4` + rumble via GameController. `switch1` gives Switch 1 Pro BLE with unique SPI serials. |
| **Switch 2** | `--variant switch2` (default) | Native BLE Pro Controller 2 + wired USB pairing. |

---

## Quick Start

### Option A: Browser (Recommended)
Open **[sibwase.github.io/8BitDo-Ultimate2-Patcher](https://sibwase.github.io/8BitDo-Ultimate2-Patcher/)** in Chrome, Edge, Brave, or Opera:
1. Power off the controller, hold **LB + RB**, and plug in USB (`2dc8:3208`).
2. Click **Connect Bootloader…** and save a **Back Up Stock v1.10** copy (first time only).
3. Choose options, run **Check First (Dry Run)**, then click **Install Firmware…**.

### Option B: Python CLI
Requires **Python 3.10+** and `pip install hidapi` (use `sudo` or a `udev` rule on Linux if needed).

```bash
# 1. Dry-run & auto-backup stock v1.10 to backups/u2w-stock-v1.10.image.bin
python3 tools/flash.py

# 2. Flash (pick options as needed)
python3 tools/flash.py --execute                        # Switch 2 + Xbox Series X|S (defaults)
python3 tools/flash.py --xbox elite --execute           # Switch 2 + Xbox Elite 2 (0b22)
python3 tools/flash.py --xbox elite-legacy --execute    # Switch 2 + Xbox Elite 2 Legacy (0b05)
python3 tools/flash.py --variant switch1 --execute      # Switch 1 Pro BLE & wired (combinable with --xbox)
python3 tools/flash.py --home-ring 1 --execute          # Home Ring default: 0..100 (% PWM) or stock

# Upgrade from an earlier custom build or restore stock v1.10
python3 tools/flash.py --base backups/u2w-stock-v1.10.image.bin --execute
python3 tools/flash.py --restore backups/u2w-stock-v1.10.image.bin --execute
```

Header sector `0x5000` is always programmed last, and every modified sector is read back and verified. Unplug USB and power-cycle when done.

---

<details>
<summary><strong>Button Combos &amp; 4 Universal BT Slots</strong></summary>

- **Factory slot defaults:** `Up` = Stock 8BitDo, `Down` = Stock 8BitDo, `Left` = Xbox, `Right` = Switch.
- **Bluetooth (rear switch on BT, from off):**
  - `Home` — reconnect to last-used slot.
  - `Home + Up / Down / Left / Right` — recall that slot.
  - `D-pad + B / X / Y + Home` — assign slot mode (`B` = Stock, `X` = Xbox, `Y` = Switch); changing mode assigns a fresh MAC and clears the old bond.
  - `Home + B / X / Y` — jump to the last-used slot of that mode.
- **2.4G Dongle (rear switch on 2.4G, from off):** `Home + B` (D-Input), `Home + X` (XInput), `Home + Y` (Switch), `Home` (last used).
- **Wired USB (saved across plug-ins):** hold **`X`** (XInput `2dc8:310b`), **`B`** (D-Input `2dc8:6012` with 250 Hz gyro, paddles, rumble & live tuning), or **`Y`** (wired Switch Pro / Pro 2). With XInput saved, plugging into a Switch auto-detects and re-enumerates automatically.

</details>

<details>
<summary><strong>Xbox BLE Profiles, Linux udev &amp; Notes</strong></summary>

- **`series` (`045e:0b13`):** Xbox Series X|S — broadest XInput compatibility, Share button, rumble, battery. No paddle fields (use hardware paddle mapping).
- **`elite` (`045e:0b22`):** Xbox Elite Series 2 (BLE 5.13+) — native Windows XInput + independent `P1`–`P4` paddles in Windows Steam (with Xbox Extended Feature Support) and Linux Steam.
- **`elite-legacy` (`045e:0b05`):** Xbox Elite Series 2 (older BLE) — `P1`–`P4` paddles, rumble, and battery on macOS/iOS/iPadOS/tvOS and Linux Steam (with raw IMU bytes `23–34`). Generic HID on Windows.
- **Linux paddle access for `elite-legacy`:**
  ```bash
  sudo cp tools/udev/61-u2w-xbox-elite.rules /etc/udev/rules.d/
  sudo udevadm control --reload && sudo udevadm trigger
  ```
- **Re-pairing note:** after changing `--xbox`, remove the old Bluetooth pairing on the host. On macOS, reassign the slot (`D-pad + X + Home`) if an old HID name is cached.
- **`xpadneo`:** non-Steam games may see shifted buttons under `xpadneo`; prefer `hid-microsoft` or Stock 8BitDo mode.
- **Hardware note:** holding a paddle and pressing **Square** clears that paddle's mapping (stock 8BitDo behavior).

</details>

<details>
<summary><strong>Why No Switch 1 Bluetooth on Real Switch 1 Consoles?</strong></summary>

The Ultimate 2 Wireless uses a **Telink TLSR8258** BLE-only SoC (no Bluetooth Classic BR/EDR). Real Nintendo Switch 1 consoles require BT Classic for wireless Pro Controllers, while Switch 2 moved to BLE. For Switch 1, use the **2.4G dongle** (`Home + Y`) or wired USB (**Hold `Y`** with `--variant switch1`). The Bluetooth side of `--variant switch1` targets BLE-capable hosts (macOS / Linux / PC).

</details>

<details>
<summary><strong>Optional Full 512 KiB Flash Dump</strong></summary>

```bash
python3 tools/u2w_read_flash.py --boot --start 0 --length 0x80000 -o backups/u2w-full-512k.bin
```
Saved with `0600` permissions — contains private Bluetooth MAC and pairing keys. **Never share it publicly.** Standard `Back Up Stock v1.10` (`0x23800` B) contains no personal data.

</details>

<details>
<summary><strong>Building from Source &amp; CI</strong></summary>

Host unit tests run with any C99 compiler; TC32 firmware sections are compiled on GitHub Actions via [`.github/workflows/build.yml`](.github/workflows/build.yml) (no proprietary firmware bytes uploaded) and WebHID smoke checks / deployment run via [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

```bash
# Host unit tests
cc -std=gnu99 -Wall -Wextra -Werror -DHOST_TEST \
    patches/u2w/csa2.c patches/u2w/s2_cfg.c patches/u2w/s2_gatt.c patches/u2w/s2_proto.c patches/u2w/test_s2_proto.c -o /tmp/test_s2_proto && /tmp/test_s2_proto
cc -std=gnu99 -Wall -Wextra -Werror -DHOST_TEST -DSW1_MODE \
    patches/u2w/csa2.c patches/u2w/s2_cfg.c patches/u2w/sw1_gatt.c patches/u2w/sw1_proto.c patches/u2w/test_sw1_proto.c -o /tmp/test_sw1_proto && /tmp/test_sw1_proto
cc -std=gnu99 -Wall -Wextra -Werror -DHOST_TEST patches/u2w/elite.c patches/u2w/test_elite.c -o /tmp/test_elite && /tmp/test_elite
for xbox in "-DELITE_SERIES" "-DELITE_SERIES -DELITE_MODERN"; do
  cc -std=gnu99 -Wall -Wextra -Werror -DHOST_TEST $xbox patches/u2w/elite.c patches/u2w/test_elite_xbox.c -o /tmp/test_elite_xbox && /tmp/test_elite_xbox
done
python3 patches/u2w/test_csa2.py
python3 patches/u2w/test_home_ring.py

# Regenerate dist/ (requires tc32-elf-gcc + local stock v1.10 image)
python3 patches/u2w/export_dist.py --base backups/u2w-stock-v1.10.image.bin --variant switch2 --out dist/u2w-v1.10-switch2.patch.json
python3 patches/u2w/export_dist.py --base backups/u2w-stock-v1.10.image.bin --variant switch1 --out dist/u2w-v1.10-switch1.patch.json
```

Keep Switch 2 GATT declaration UUID pointers word-aligned for stock ATT lookup.

</details>

<details>
<summary><strong>Credits &amp; References</strong></summary>

- [ClosetPie107/8bitdo-u2w-custom-firmware](https://github.com/ClosetPie107/8bitdo-u2w-custom-firmware) — upstream U2W firmware patches & flasher.
- [padok/8bit-modkit](https://github.com/padok/8bit-modkit) — WebHID UI, Help modal, and animated controller SVG inspiration.
- [craigmdennis/8bitdo-ultimate-toolkit](https://github.com/craigmdennis/8bitdo-ultimate-toolkit/blob/u2w-xbox-rumble/u2w_xbox/README.md) — Xbox Elite 2 (`045e:0b05`) BLE identity & rumble scaling.
- [Mystfit/ESP32-BLE-CompositeHID](https://github.com/Mystfit/ESP32-BLE-CompositeHID) — Xbox Series X|S (`045e:0b13`) descriptor.
- [ndeadly/switch2_controller_research](https://github.com/ndeadly/switch2_controller_research), [novakpetya/linux-switch2](https://github.com/novakpetya/linux-switch2), [espp Switch 2 Pro docs](https://esp-cpp.github.io/espp/ble/switch2_pro.html), [leonsnotes.ca](https://leonsnotes.ca/2026/04/04/reverse-engineering-the-switch-2-pro-controllers-bluetooth-protocol/) — Switch 2 BLE/USB protocol & motion codec.
- [Crazyawk/8bitdo-ultimate2c-macos-rumble](https://github.com/Crazyawk/8bitdo-ultimate2c-macos-rumble), [ascendedent/8bitdo-Linux-Software](https://github.com/ascendedent/8bitdo-Linux-Software), [aeromodes/8cryptdo](https://github.com/aeromodes/8cryptdo), [fwupd](https://github.com/fwupd/fwupd/tree/main/plugins/ebitdo), [libsdl-org/SDL](https://github.com/libsdl-org/SDL) — bootloader framing, `.dat` crypto, IMU orientation.
- [flyskywhy/tc32](https://github.com/flyskywhy/tc32), [telink-semi/tc_ble_single_sdk](https://github.com/telink-semi/tc_ble_single_sdk), [Telink Platform SDK Handbook](https://doc.telink-semi.cn/doc/en/software/res/sdk/driver/platform_sdk_handbook_en/) — TLSR8258 & TC32 toolchain.

</details>

## License

MIT — see [LICENSE](LICENSE).
