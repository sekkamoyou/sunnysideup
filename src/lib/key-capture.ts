// SPDX-License-Identifier: MPL-2.0
/**
 * Maps browser KeyboardEvent values to the HID usage codes that libyolk
 * allows in button mappings. Returns null for keys outside the allowlist.
 */

const CODE_MAP: Readonly<Record<string, number>> = (() => {
  const map: Record<string, number> = {};
  for (let i = 0; i < 26; i += 1) {
    map[`Key${String.fromCharCode(65 + i)}`] = 0x04 + i;
  }
  for (let i = 0; i < 10; i += 1) {
    map[`Digit${i === 9 ? 0 : i + 1}`] = 0x1e + i;
  }
  Object.assign(map, {
    Enter: 0x28,
    NumpadEnter: 0x62,
    Escape: 0x29,
    Backspace: 0x2a,
    Tab: 0x2b,
    Space: 0x2c,
    Minus: 0x2d,
    Equal: 0x2e,
    BracketLeft: 0x2f,
    BracketRight: 0x30,
    Backslash: 0x31,
    Semicolon: 0x32,
    Quote: 0x33,
    Backquote: 0x34,
    Comma: 0x35,
    Period: 0x36,
    Slash: 0x37,
    CapsLock: 0x39,
    PrintScreen: 0x46,
    ScrollLock: 0x47,
    Pause: 0x48,
    Insert: 0x49,
    Home: 0x4a,
    PageUp: 0x4b,
    Delete: 0x4c,
    End: 0x4d,
    PageDown: 0x4e,
    ArrowRight: 0x4f,
    ArrowLeft: 0x50,
    ArrowDown: 0x51,
    ArrowUp: 0x52,
  });
  for (let i = 1; i <= 12; i += 1) {
    map[`F${i}`] = 0x39 + i;
  }
  for (let i = 0; i < 10; i += 1) {
    map[`Numpad${i}`] = 0x58 + i;
  }
  return map;
})();

const KEY_ALIASES: Readonly<Record<string, string>> = {
  Esc: 'Escape',
  ' ': 'Space',
  Del: 'Delete',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Return: 'Enter',
};

export function keyEventToHidCode(event: Pick<KeyboardEvent, 'code' | 'key'>): number | null {
  const direct = CODE_MAP[event.code];
  if (direct !== undefined) return direct;
  if (event.code.startsWith('Numpad')) return null;
  const normalized = KEY_ALIASES[event.key] ?? event.key;
  if (/^[a-zA-Z]$/.test(normalized)) return 0x04 + normalized.toUpperCase().charCodeAt(0) - 65;
  if (/^[0-9]$/.test(normalized)) return 0x1e + (normalized === '0' ? 9 : Number(normalized) - 1);
  if (/^F([1-9]|1[0-2])$/.test(normalized)) return 0x39 + Number(normalized.slice(1));
  for (const [code, value] of Object.entries(CODE_MAP)) {
    if (code === normalized) return value;
  }
  return null;
}
