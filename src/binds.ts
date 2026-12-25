import type { Key } from './sim/strokes.ts';

/** Everything a player can put on a key or a mouse button. hit and brush are the two swing buttons: forehand and backhand, hit and soft, or hit and brush. */
export type Action = 'left' | 'right' | 'up' | 'down' | 'hit' | 'brush' | 'power' | 'low' | 'high' | 'side' | 'serve1' | 'serve2' | 'serve3' | 'serve4' | 'cam' | 'mute' | Key;
/** Each way of playing keeps its own keys. The swipe and stroke key controls share one set. */
export type Group = 'full' | 'easy' | 'strokes';
export type Scheme = 'wasd' | 'arrows';
/** Two places for each action. An empty string is an empty place. */
export type Binds = Partial<Record<Action, [string, string]>>;

const SHARED: Binds = { serve1: ['Digit1', 'Numpad1'], serve2: ['Digit2', 'Numpad2'], serve3: ['Digit3', 'Numpad3'], serve4: ['Digit4', 'Numpad4'], cam: ['KeyC', ''], mute: ['KeyM', ''] };
const MOVE: Binds = { up: ['KeyW', 'ArrowUp'], left: ['KeyA', 'ArrowLeft'], down: ['KeyS', 'ArrowDown'], right: ['KeyD', 'ArrowRight'] };
const SWING: Binds = { hit: ['Mouse0', ''], brush: ['Mouse2', ''] };

export function defaults(g: Group, scheme: Scheme = 'wasd'): Binds {
  const b: Binds = g === 'full' ? { ...MOVE, ...SWING, power: ['Space', ''], low: ['KeyQ', ''], high: ['KeyE', ''], ...SHARED }
    : g === 'easy' ? { ...MOVE, hit: ['Mouse0', 'Space'], brush: ['Mouse2', 'KeyE'], ...SHARED }
    : scheme === 'wasd' ? { ...MOVE, ...SWING, drive: ['KeyJ', ''], loop: ['KeyK', ''], push: ['KeyL', ''], smash: ['KeyU', ''], block: ['KeyI', ''], lob: ['KeyO', ''], side: ['ShiftLeft', 'ShiftRight'], ...SHARED }
    : { up: ['ArrowUp', ''], left: ['ArrowLeft', ''], down: ['ArrowDown', ''], right: ['ArrowRight', ''], ...SWING, drive: ['KeyZ', ''], loop: ['KeyX', ''], push: ['KeyC', ''], smash: ['KeyA', ''], block: ['KeyS', ''], lob: ['KeyD', ''], side: ['ShiftLeft', 'ShiftRight'], ...SHARED, cam: ['KeyV', ''] };
  for (const a of Object.keys(b) as Action[]) b[a] = [...b[a]!];
  return b;
}
/** Saved keys over the standard ones. Anything damaged or doubled up is dropped, so one key never does two things. */
export function merged(g: Group, scheme: Scheme, saved?: unknown): Binds {
  const b = defaults(g, scheme); if (!saved || typeof saved !== 'object') return b;
  const seen = new Set<string>(), s = saved as Record<string, unknown>, ok = (c: unknown): string => (typeof c === 'string' && c && allowed(c) && !seen.has(c) ? (seen.add(c), c) : '');
  for (const a of Object.keys(b) as Action[]) if (Array.isArray(s[a])) { const p = s[a] as unknown[]; b[a] = [ok(p[0]), ok(p[1])]; }
  for (const a of Object.keys(b) as Action[]) if (!Array.isArray(s[a])) b[a] = [ok(b[a]![0]), ok(b[a]![1])];
  return b;
}
/** Esc always pauses, and the browser or Windows acts on the others before the game can. */
export const allowed = (c: string) => /^(Key[A-Z]|Digit\d|Numpad\w+|Arrow\w+|Shift\w+|Mouse[0-4]|Space|Enter|Tab|CapsLock|Backquote|Minus|Equal|Bracket\w+|Backslash|IntlBackslash|IntlRo|IntlYen|Semicolon|Quote|Comma|Period|Slash|Insert|Home|End|PageUp|PageDown)$/.test(c);

/** Put a key on an action. If something else had it, the two trade, so nothing loses its key by accident. Returns the action it traded with. */
export function assign(b: Binds, a: Action, slot: 0 | 1, code: string): Action | null {
  const old = b[a]![slot]; if (old === code) return null;
  let other: Action | null = null;
  if (code) for (const o of Object.keys(b) as Action[]) for (const i of [0, 1] as const) if (b[o]![i] === code) { b[o]![i] = old; if (o !== a) other = o; }
  b[a]![slot] = code; return other;
}
export const find = (b: Binds, code: string) => (Object.keys(b) as Action[]).find((a) => b[a]!.includes(code));

const NAMES: Record<string, string> = { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', CapsLock: 'Caps Lock', PageUp: 'Page Up', PageDown: 'Page Down', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .' };
let layout: { get(c: string): string | undefined } | null = null;
// Codes name a place on the keyboard. Ask what is printed there, so other keyboard layouts read right too.
if (typeof navigator !== 'undefined') try { (navigator as any).keyboard?.getLayoutMap?.().then((m: any) => { layout = m; }, () => {}); } catch { /* not offered here */ }
export function keyName(code: string): string {
  if (!code) return ''; if (NAMES[code] && !/^(Back|Minus|Equal|Bracket|Intl|Semi|Quote|Comma|Period|Slash)/.test(code)) return NAMES[code];
  const l = layout?.get(code); if (l && l.trim()) return l.toUpperCase();
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}
