/*
 * Shared dual-sector S2BD v6 flash persistence, 4-slot Bluetooth resolution,
 * MAC derivation, and live rumble-strength scaling for U2W v1.10 (switch1 & switch2).
 *
 * v6 record layout (108 bytes) at 0x2b000 / 0x2c000:
 *   0..3:   "S2BD"
 *   4..25:  Switch 2 bond for slot 3 (Right, same offset as v1..v5)
 *   26:     version (6)
 *   27:     generation
 *   28..29: CRC-16-CCITT
 *   30:     mode flags (S2_CFG_*)
 *   31:     home_ring (0 = flash default, 0x80 | 0..100 = live PWM override)
 *   32..37: mac_gen[0..5]
 *   38:     slot_modes (2 bits/slot)
 *   39:     s2_bond_mask (bits 0..3)
 *   40:     last_mode_slots (2 bits/mode)
 *   41:     bits 0..1: wired USB mode (0 XInput, 1 D-Input, 2 Switch)
 *           bits 2..7: rumble strength code (0 = 100% default, 1..51 = (code-1)*2%)
 *   42..63: Switch 2 bond for slot 0 (Up)
 *   64..85: Switch 2 bond for slot 1 (Down)
 *   86..107:Switch 2 bond for slot 2 (Left)
 */

#include <stdint.h>
#include "s2_state.h"

#ifdef HOST_TEST
#include <string.h>
#define s2_copy(dst, src, len)  memcpy((dst), (src), (len))
#define s2_zero(dst, len)       memset((dst), 0, (len))
#define s2_equal(a, b, len)     (memcmp((a), (b), (len)) == 0)
extern void host_flash_read(uint32_t addr, uint32_t len, uint8_t *buf);
extern void host_flash_write(uint32_t addr, uint32_t len, const uint8_t *buf);
extern void host_flash_erase(uint32_t addr);
extern void host_set_rumble(uint8_t left, uint8_t right, uint8_t duration);
#define S2_SET_RUMBLE_RAW host_set_rumble
#define S2_EXT_CFG
static uint8_t g_host_rumble_ram;
#define U2W_RUMBLE_RAM g_host_rumble_ram
#else
extern void stock_copy_bytes(void *dst, const void *src, unsigned len);
extern void stock_fill_bytes(void *dst, unsigned value, unsigned len);
extern int  stock_compare_bytes(const void *a, const void *b, unsigned len);
extern void stock_flash_erase_sector(uint32_t addr);
extern void stock_flash_enable_writes(void);
extern void stock_flash_protect(void);
extern void stock_set_rumble(uint8_t left, uint8_t right, uint8_t duration);
#define s2_copy(dst, src, len)  stock_copy_bytes((dst), (src), (len))
#define s2_zero(dst, len)       stock_fill_bytes((dst), 0u, (len))
#define s2_equal(a, b, len)     (stock_compare_bytes((a), (b), (len)) == 0)
#define S2_SET_RUMBLE_RAW stock_set_rumble
#ifdef SW1_MODE
#define S2_EXT_CFG
#else
#define S2_EXT_CFG __attribute__((noinline, section(".cave.ext.text")))
#endif
#define U2W_RUMBLE_RAM (*(volatile uint8_t *)0x00847f54u)
#endif

static unsigned s2_rec_mac_count(uint8_t version) {
    return version == 4u ? 5u : (version >= 5u ? S2_MAC_GEN_COUNT : 0u);
}

static unsigned s2_rec_crc_extra_len(uint8_t version) {
    return version >= 6u ? (S2_BOND_RECORD_SIZE - S2_MAC_GEN_OFF) : s2_rec_mac_count(version);
}

unsigned s2_slot_bond_off(uint8_t slot) {
    slot &= 3u;
    return slot == 3u ? 4u : (42u + (unsigned)slot * 22u);
}

static uint8_t s2_bond_checksum(const uint8_t rec[32]) {
    uint8_t x = 0xa5u;
    for (int i = 0; i < 27; i++) x ^= rec[i];
    return x;
}

int s2_flash_read_bytes(uint32_t addr, uint32_t len, uint8_t *buf) {
#ifdef HOST_TEST
    host_flash_read(addr, len, buf);
#else
    typedef void (*telink_flash_read_fn)(uint32_t, uint32_t, uint8_t *);
    telink_flash_read_fn f_read = *(telink_flash_read_fn * volatile)0x00844904u;
    if (!f_read) return 0;
    f_read(addr, len, buf);
#endif
    return 1;
}

int s2_flash_program(uint32_t addr, uint32_t len, const uint8_t *buf, uint8_t erase_sector) {
#ifdef HOST_TEST
    if (erase_sector) host_flash_erase(addr);
    host_flash_write(addr, len, buf);
#else
    typedef void (*telink_flash_write_fn)(uint32_t, uint32_t, const uint8_t *);
    telink_flash_write_fn f_write = *(telink_flash_write_fn * volatile)0x0084490cu;
    if (!f_write) return 0;

    uint8_t was_protected = *(volatile uint8_t *)0x00845facu;
    if (was_protected) stock_flash_enable_writes();
    for (uint8_t i = 0; i < erase_sector; i++) {
        stock_flash_erase_sector(addr + ((uint32_t)i << 12));
    }
    if (len) f_write(addr, len, buf);
    if (was_protected) stock_flash_protect();
#endif
    return 1;
}

/* Branchless CRC-16-CCITT (poly 0x1021, init 0xffff). */
static uint16_t s2_crc16_byte(uint16_t crc, uint8_t b) {
    unsigned x = (crc >> 8) ^ b;
    x ^= x >> 4;
    return (uint16_t)((crc << 8) ^ (x << 12) ^ (x << 5) ^ x);
}

static uint16_t s2_bond_crc(const uint8_t *rec) {
    uint16_t crc = 0xffffu;
    for (unsigned i = 0; i < 28u; i++) crc = s2_crc16_byte(crc, rec[i]);
    if (rec[26] >= 3u) crc = s2_crc16_byte(crc, rec[30]);
    if (rec[26] >= 6u && rec[31] != 0u) crc = s2_crc16_byte(crc, rec[31]);
    for (unsigned i = 0; i < s2_rec_crc_extra_len(rec[26]); i++) {
        crc = s2_crc16_byte(crc, rec[S2_MAC_GEN_OFF + i]);
    }
    return crc;
}

int s2_home_ring_byte_valid(uint8_t v) {
    return v == 0u || ((v & 0x80u) != 0u && (v & 0x7fu) <= 100u);
}

static uint8_t s2_rumble_code_to_pct(uint8_t code) {
    if (code == 0u || code > 51u) return 100u;
    return (uint8_t)((code - 1u) * 2u);
}

static uint8_t s2_rumble_pct_to_code(uint8_t pct) {
    if (pct >= 100u) return 0u; /* 0 = default 100% (keeps existing v6 layout byte-identical) */
    return (uint8_t)(1u + ((pct + 1u) >> 1));
}

static int s2_bond_valid(const uint8_t *rec) {
    if (rec[0] != 'S' || rec[1] != '2' || rec[2] != 'B' || rec[3] != 'D') return 0;
    if (rec[26] == 1u) return rec[27] == s2_bond_checksum(rec);
    uint16_t crc = (uint16_t)rec[28] | ((uint16_t)rec[29] << 8);
    int hr_ok = rec[26] >= 6u ? s2_home_ring_byte_valid(rec[31]) : (rec[31] == 0u);
    return (rec[26] >= 2u && rec[26] <= 6u) && hr_ok && crc == s2_bond_crc(rec);
}

static uint8_t s2_bond_generation(const uint8_t *rec) {
    return rec[26] >= 2u ? rec[27] : 0u;
}

static uint8_t s2_rec_has_bond(const uint8_t *rec) {
    return rec[26] < 3u || (rec[30] & S2_CFG_HAS_BOND) != 0u;
}

static uint8_t s2_rec_mode_flags(const uint8_t *rec) {
    if (rec[26] < 3u) return 0u;
    return rec[30] & (rec[26] < 5u ? (S2_CFG_MODE_MASK & ~S2_CFG_BT_ELITE) : S2_CFG_MODE_MASK);
}

uint8_t s2_rec_mac_gen(const uint8_t *rec, uint8_t slot) {
    return slot < s2_rec_mac_count(rec[26]) ? rec[S2_MAC_GEN_OFF + slot] : 0u;
}

uint32_t s2_bond_latest(uint8_t *rec) {
    uint8_t backup[S2_BOND_RECORD_SIZE];
    int primary_ok = s2_flash_read_bytes(S2_BOND_SECTOR, S2_BOND_RECORD_SIZE, rec)
                  && s2_bond_valid(rec);
    int backup_ok = s2_flash_read_bytes(S2_BOND_BACKUP_SECTOR, sizeof(backup), backup)
                 && s2_bond_valid(backup);
    if (backup_ok && (!primary_ok ||
        (uint8_t)(s2_bond_generation(backup) - s2_bond_generation(rec)) == 1u)) {
        s2_copy(rec, backup, sizeof(backup));
        return S2_BOND_BACKUP_SECTOR;
    }
    return primary_ok ? S2_BOND_SECTOR : 0u;
}

void s2_rec_decode(const uint8_t *rec, int has_rec, s2_bt_boot_t *b) {
    uint8_t flags = has_rec ? s2_rec_mode_flags(rec) : 0u;
    uint8_t slot_modes = S2_DEFAULT_SLOT_MODES;
    uint8_t bond_mask = 0u;
    uint8_t last_slots = S2_DEFAULT_LAST_MODE_SLOTS;
    uint8_t wired = 0u;
    uint8_t home_ring = 0u;
    uint8_t rumble_pct = 100u;

    if (has_rec) {
        if (rec[26] >= 6u) {
            slot_modes = rec[S2_SLOT_MODES_OFF];
            bond_mask = rec[S2_BOND_MASK_OFF] & 0x0fu;
            last_slots = rec[S2_LAST_SLOTS_OFF];
            wired = rec[S2_WIRED_OFF] & 3u;
            rumble_pct = s2_rumble_code_to_pct((uint8_t)(rec[S2_WIRED_OFF] >> 2));
            home_ring = s2_home_ring_byte_valid(rec[31]) ? rec[31] : 0u;
        } else {
            if (s2_rec_has_bond(rec)) bond_mask = (1u << 3);
            uint8_t bt_mode = flags & (S2_CFG_BT_STOCK | S2_CFG_BT_ELITE);
            uint8_t slot = (uint8_t)((flags & S2_CFG_BT_SLOT_MASK) >> S2_CFG_BT_SLOT_SHIFT);
            if (bt_mode == 0u) {
                slot = 3u;
            } else if (bt_mode == S2_CFG_BT_ELITE) {
                slot = 2u;
            } else {
                slot_modes = s2_slot_mode_set(slot_modes, slot, S2_SLOT_MODE_STOCK);
                last_slots = s2_slot_mode_set(last_slots, S2_SLOT_MODE_STOCK, slot);
            }
            flags = (uint8_t)((flags & (uint8_t)~S2_CFG_BT_SLOT_MASK)
                              | (uint8_t)((slot << S2_CFG_BT_SLOT_SHIFT) & S2_CFG_BT_SLOT_MASK));
        }
    }

    b->cfg = flags;
    b->slot_modes = slot_modes;
    b->s2_bond_mask = bond_mask;
    b->last_mode_slots = last_slots;
    b->wired = wired;
    b->home_ring = home_ring;
    b->rumble_pct = rumble_pct;
    b->slot = (uint8_t)((flags & S2_CFG_BT_SLOT_MASK) >> S2_CFG_BT_SLOT_SHIFT);
    b->mode = s2_slot_mode_get(slot_modes, b->slot);
    b->mac_gen = has_rec ? s2_rec_mac_gen(rec, b->slot) : 0u;
}

void s2_cfg_load_bt(s2_bt_boot_t *b) {
    uint8_t rec[S2_BOND_RECORD_SIZE];
    s2_rec_decode(rec, s2_bond_latest(rec) != 0u, b);
}

uint8_t s2_cfg_load(void) {
    s2_bt_boot_t b;
    s2_cfg_load_bt(&b);
    return b.cfg;
}

static int s2_flash_commit_record(uint32_t latest, uint8_t rec[S2_BOND_RECORD_SIZE]) {
    uint8_t cur[S2_BOND_RECORD_SIZE];
    uint32_t dest = latest == S2_BOND_SECTOR ? S2_BOND_BACKUP_SECTOR : S2_BOND_SECTOR;
    if (!s2_flash_read_bytes(dest, sizeof(cur), cur)) return 0;
    uint8_t erase_sector = 0u;
    for (unsigned i = 0; i < sizeof(cur); i++) {
        if (cur[i] != 0xffu) {
            erase_sector = 1u;
            break;
        }
    }
    if (!s2_flash_program(dest, S2_BOND_RECORD_SIZE, rec, erase_sector) ||
        !s2_flash_read_bytes(dest, sizeof(cur), cur)) return 0;
    return s2_equal(cur, rec, sizeof(cur));
}

void s2_prepare_record(uint8_t rec[S2_BOND_RECORD_SIZE], uint32_t latest,
                       const uint8_t *cur, uint8_t bond_mask) {
    s2_zero(rec, S2_BOND_RECORD_SIZE);
    if (!latest) return;
    for (uint8_t s = 0u; s < 4u; s++) {
        if ((bond_mask & (uint8_t)(1u << s)) && (s == 3u || cur[26] >= 6u)) {
            unsigned off = s2_slot_bond_off(s);
            s2_copy(rec + off, cur + off, 22u);
        }
    }
}

int s2_record_commit(uint32_t latest, const uint8_t *cur, uint8_t rec[S2_BOND_RECORD_SIZE],
                     const s2_bt_boot_t *b, uint8_t bump_mac) {
    rec[0] = 'S'; rec[1] = '2'; rec[2] = 'B'; rec[3] = 'D';
    for (unsigned i = 0; i < S2_MAC_GEN_COUNT; i++) {
        rec[S2_MAC_GEN_OFF + i] = latest ? s2_rec_mac_gen(cur, (uint8_t)i) : 0u;
    }
    if (bump_mac && b->slot < S2_MAC_GEN_COUNT) {
        rec[S2_MAC_GEN_OFF + b->slot] = b->mac_gen;
    }
    rec[S2_SLOT_MODES_OFF] = b->slot_modes;
    rec[S2_BOND_MASK_OFF] = b->s2_bond_mask & 0x0fu;
    rec[S2_LAST_SLOTS_OFF] = b->last_mode_slots;
    uint8_t rcode = s2_rumble_pct_to_code(b->rumble_pct);
    rec[S2_WIRED_OFF] = (uint8_t)((b->wired & 3u) | (uint8_t)(rcode << 2));
    rec[26] = 6u;
    rec[27] = latest ? (uint8_t)(s2_bond_generation(cur) + 1u) : 0u;
    rec[30] = (uint8_t)((b->cfg & S2_CFG_MODE_MASK) | ((b->s2_bond_mask & (1u << 3)) ? S2_CFG_HAS_BOND : 0u));
    rec[31] = s2_home_ring_byte_valid(b->home_ring) ? b->home_ring : 0u;
    uint16_t crc = s2_bond_crc(rec);
    rec[28] = (uint8_t)crc;
    rec[29] = (uint8_t)(crc >> 8);
    return s2_flash_commit_record(latest, rec);
}

int s2_cfg_save_bt(s2_bt_boot_t *b, uint8_t bump_mac) {
    uint8_t cur[S2_BOND_RECORD_SIZE];
    uint32_t latest = s2_bond_latest(cur);
    uint8_t gen = latest ? s2_rec_mac_gen(cur, b->slot) : 0u;
    if (bump_mac && b->slot < S2_MAC_GEN_COUNT) gen = (uint8_t)(gen + 1u);
    b->mac_gen = gen;
    uint8_t flags = b->cfg & S2_CFG_MODE_MASK;
    uint8_t mask = b->s2_bond_mask & 0x0fu;
    uint8_t wired_byte = (uint8_t)((b->wired & 3u) | (uint8_t)(s2_rumble_pct_to_code(b->rumble_pct) << 2));
    if (!bump_mac && latest && cur[26] >= 6u &&
        s2_rec_mode_flags(cur) == flags && cur[S2_SLOT_MODES_OFF] == b->slot_modes &&
        (cur[S2_BOND_MASK_OFF] & 0x0fu) == mask && cur[S2_LAST_SLOTS_OFF] == b->last_mode_slots &&
        cur[S2_WIRED_OFF] == wired_byte && cur[31] == b->home_ring) {
        return 1;
    }

    uint8_t rec[S2_BOND_RECORD_SIZE];
    s2_prepare_record(rec, latest, cur, mask);
    return s2_record_commit(latest, cur, rec, b, bump_mac);
}

S2_EXT_CFG
int s2_cfg_save_home_ring(uint8_t hr_cfg) {
    if (!s2_home_ring_byte_valid(hr_cfg)) return 0;
    s2_bt_boot_t b;
    s2_cfg_load_bt(&b);
    b.home_ring = hr_cfg;
    return s2_cfg_save_bt(&b, 0u);
}

S2_EXT_CFG
int s2_cfg_save_rumble(uint8_t pct) {
    if (pct > 100u) return 0;
    s2_bt_boot_t b;
    s2_cfg_load_bt(&b);
    b.rumble_pct = s2_rumble_code_to_pct(s2_rumble_pct_to_code(pct));
    return s2_cfg_save_bt(&b, 0u);
}

void s2_cfg_save_flags(uint8_t flags) {
    s2_bt_boot_t b;
    s2_cfg_load_bt(&b);
    b.cfg = flags & S2_CFG_MODE_MASK;
    b.slot = (uint8_t)((b.cfg & S2_CFG_BT_SLOT_MASK) >> S2_CFG_BT_SLOT_SHIFT);
    (void)s2_cfg_save_bt(&b, 0u);
}

uint8_t s2_resolve_bt_boot(s2_bt_boot_t *b, uint8_t dpad, uint8_t face) {
    uint8_t slot = (uint8_t)((b->cfg & S2_CFG_BT_SLOT_MASK) >> S2_CFG_BT_SLOT_SHIFT);
    uint8_t slot_modes = b->slot_modes;
    uint8_t mode = s2_slot_mode_get(slot_modes, slot);
    uint8_t mode_changed = 0u;

    if (dpad < 4u) {
        slot = dpad;
        mode = s2_slot_mode_get(slot_modes, slot);
        if (face <= S2_SLOT_MODE_ELITE && face != mode) {
            mode = face;
            slot_modes = s2_slot_mode_set(slot_modes, slot, mode);
            mode_changed = 1u;
        }
    } else if (face <= S2_SLOT_MODE_ELITE && mode != face) {
        uint8_t pref = (uint8_t)((b->last_mode_slots >> (face * 2u)) & 3u);
        if (s2_slot_mode_get(slot_modes, pref) == face) {
            slot = pref;
        } else {
            uint8_t i = 0u;
            for (; i < 4u; i++) {
                if (s2_slot_mode_get(slot_modes, i) == face) {
                    slot = i;
                    break;
                }
            }
            if (i == 4u) {
                slot_modes = s2_slot_mode_set(slot_modes, slot, face);
                mode_changed = 1u;
            }
        }
        mode = face;
    }

    uint8_t bt_bits = mode == S2_SLOT_MODE_STOCK ? S2_CFG_BT_STOCK
                    : (mode == S2_SLOT_MODE_ELITE ? S2_CFG_BT_ELITE : 0u);
    b->cfg = (uint8_t)((b->cfg & (uint8_t)~(S2_CFG_BT_STOCK | S2_CFG_BT_ELITE | S2_CFG_BT_SLOT_MASK))
                       | bt_bits
                       | (uint8_t)((slot << S2_CFG_BT_SLOT_SHIFT) & S2_CFG_BT_SLOT_MASK));
    b->slot_modes = slot_modes;
    b->last_mode_slots = s2_slot_mode_set(b->last_mode_slots, mode, slot);
    b->slot = slot;
    b->mode = mode;
    return mode_changed;
}

void s2_erase_smp_slot(uint32_t addr) {
#ifdef HOST_TEST
    (void)addr;
#else
    (void)s2_flash_program(addr, 0u, 0, 2u);
#endif
}

void s2_derive_slot_mac(uint8_t mac[6], uint8_t bt_slot, uint8_t mac_gen) {
    mac[0] = (uint8_t)(mac[0] + mac_gen);
    if (bt_slot > 0u && bt_slot < 4u) {
        mac[1] ^= (uint8_t)(bt_slot << 4);
    }
}

S2_EXT_CFG
void u2w_rumble_set_pct(uint8_t pct) {
#ifdef S2_BOND_DIAGNOSTICS
    (void)pct;
#else
    if (pct >= 100u) {
        U2W_RUMBLE_RAM = 0u; /* 0 = unscaled 100% default */
    } else {
        U2W_RUMBLE_RAM = (uint8_t)(0x80u | pct);
    }
#endif
}

uint8_t u2w_rumble_get_pct(void) {
#ifdef S2_BOND_DIAGNOSTICS
    return 100u;
#else
    uint8_t raw = U2W_RUMBLE_RAM;
    if ((raw & 0x80u) == 0u) return 100u;
    uint8_t pct = raw & 0x7fu;
    return pct > 100u ? 100u : pct;
#endif
}

void u2w_rumble(uint8_t left, uint8_t right, uint8_t duration) {
#ifndef S2_BOND_DIAGNOSTICS
    uint8_t raw = U2W_RUMBLE_RAM;
    if (raw & 0x80u) {
        uint8_t pct = raw & 0x7fu;
        if (pct == 0u) {
            left = 0u;
            right = 0u;
        } else if (pct < 100u) {
            left = (uint8_t)(((uint32_t)left * pct * 656u) >> 16);
            right = (uint8_t)(((uint32_t)right * pct * 656u) >> 16);
        }
    }
#endif
    S2_SET_RUMBLE_RAW(left, right, duration);
}
