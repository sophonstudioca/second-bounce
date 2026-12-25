import type { Rubber } from './physics.ts';
export const RUBBERS: Record<string, Rubber> = {
  tensor: { id: 'tensor', name: 'Tensor inverted', note: 'Fast and springy. Lively on blocks and counters.', e0: 0.84, mu: 1.35, et: 0.46 },
  tacky: { id: 'tacky', name: 'Tacky inverted', note: 'Slower, maximum grip. Best serves and loops.', e0: 0.77, mu: 1.7, et: 0.55 },
  control: { id: 'control', name: 'Allround inverted', note: 'Forgiving. Less pace, less reaction to spin.', e0: 0.73, mu: 1.1, et: 0.32 },
  short: { id: 'short', name: 'Short pips', note: 'Fast and flat. Shrugs off incoming spin, makes less of its own.', e0: 0.83, mu: 0.75, et: 0.12 },
  long: { id: 'long', name: 'Long pips', note: 'Barely grips. Sends their own spin back at them.', e0: 0.68, mu: 0.32, et: -0.45 },
};
