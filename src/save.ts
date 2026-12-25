import type { Group, Scheme } from './binds.ts';
import { HERO, type Profile } from './sim/players.ts';
export type Level = 'casual' | 'club' | 'pro';
export interface Assist { speed: number; feet: number; read: number; steady: number; aim: boolean; spin: boolean; land: boolean }
export const LEVELS: Record<Level, Assist & { name: string; note: string }> = {
  casual: { name: 'Casual', note: 'Slower ball. Your feet move for you and spin is handled for you.', speed: 0.68, feet: 1, read: 1, steady: 0.75, aim: true, spin: true, land: true },
  club: { name: 'Club', note: 'Near full speed. You steer, your feet help. Heavy spin still bites.', speed: 0.84, feet: 0.8, read: 0.86, steady: 0.85, aim: true, spin: true, land: false },
  pro: { name: 'Pro', note: 'Real speed. Your own footwork, your own spin reading, no markers.', speed: 1, feet: 0, read: 0.62, steady: 1, aim: false, spin: false, land: false },
};
/** full: run, choose the side, brush the spin, set the power. easy: point and click. swing: swipe the mouse or pick strokes. keys: pick strokes only. */
export type Controls = 'full' | 'easy' | 'swing' | 'keys';
export interface Save { level: Level; custom: Assist; scheme: Scheme; volume: number; voice: boolean; ghost: boolean; cam: number; ladder: number; bestOf: number; opp: string; name: string; hand: 1 | -1; fh: string; bh: string; shirt: string; quality: 'high' | 'low'; controls: Controls; binds?: Partial<Record<Group, unknown>>; sens: number; cuts: number; v?: number }
const KEY = 'second-bounce-v1';
const base: Save = { level: 'casual', custom: { ...LEVELS.casual }, scheme: 'wasd', volume: 0.8, voice: true, ghost: true, cam: 0, ladder: 0, bestOf: 3, opp: 'ines', name: 'You', hand: 1, fh: 'tensor', bh: 'tensor', shirt: '#e6541f', quality: 'high', controls: 'full', sens: 1, cuts: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 2 };
export const save: Save = (() => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (!(s.v >= 2)) { delete s.controls; s.v = 2; } return { ...base, ...s }; /* everyone starts on full control once, then their own choice stays */ } catch { return { ...base }; } })();
export const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage blocked: settings last for this visit */ } };
export const setLevel = (l: Level) => { save.level = l; const { name: _n, note: _t, ...a } = LEVELS[l]; save.custom = { ...a }; store(); };
/** In the ladder you start as a club player and improve with every win. */
export function hero(ladder: boolean): Profile {
  const p: Profile = { ...HERO, name: save.name || 'You', hand: save.hand, fhRubber: save.fh, bhRubber: save.bh, shirt: save.shirt };
  if (ladder) for (const k of ['power', 'spin', 'fh', 'bh', 'touch', 'serve', 'speed', 'react', 'steady', 'read', 'stamina'] as const) p[k] = Math.min(96, 46 + save.ladder * 7);
  return p;
}
