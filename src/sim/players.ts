export interface Look { sex: 'm' | 'f'; hair: string; kit: 0 | 1 | 2; band?: boolean }
export type Style = 'looper' | 'blocker' | 'chopper' | 'hitter' | 'allround';
/** Ratings run 0 to 100. */
export interface Profile {
  id: string; name: string; tag: string; style: Style; hand: 1 | -1;
  power: number; spin: number; fh: number; bh: number; touch: number; serve: number;
  speed: number; react: number; steady: number; read: number; stamina: number;
  fhRubber: string; bhRubber: string; shirt: string; accent: string; hair: string; skin: string;
  blurb: string; look: Look;
}
const mk = (id: string, name: string, tag: string, style: Style, hand: 1 | -1, r: number[], fhRubber: string, bhRubber: string, look: string[], blurb: string, body: Look): Profile => ({
  id, name, tag, style, hand, power: r[0], spin: r[1], fh: r[2], bh: r[3], touch: r[4], serve: r[5], speed: r[6], react: r[7], steady: r[8], read: r[9], stamina: r[10],
  fhRubber, bhRubber, shirt: look[0], accent: look[1], hair: look[2], skin: look[3], blurb, look: body,
});
// Fictional ladder, weakest first. Order of ratings: power spin fh bh touch serve speed react steady read stamina
export const OPPONENTS: Profile[] = [
  mk('dale', 'Dale Pruitt', 'Basement regular', 'blocker', 1, [30, 18, 34, 22, 30, 18, 24, 22, 30, 15, 35], 'control', 'control', ['#6b7f4f', '#e8dfc8', '#8a8378', '#e0b08c'], 'Gets it back. Cannot read a spinny serve to save his life.', { sex: 'm', hair: 'buzz', kit: 2 }),
  mk('ines', 'Ines Carvalho', 'League night', 'allround', 1, [40, 40, 46, 40, 44, 42, 46, 42, 46, 38, 50], 'control', 'control', ['#c8553d', '#f3e9dc', '#2b1d16', '#b98058'], 'Tidy all-round game. Attacks anything high.', { sex: 'f', hair: 'pony', kit: 1 }),
  mk('tobias', 'Tobias Renner', 'Club captain', 'blocker', -1, [48, 40, 52, 60, 62, 48, 50, 60, 62, 55, 58], 'tensor', 'short', ['#25445f', '#e4c15a', '#b99b63', '#e8bf9f'], 'Left-hander. Short pips backhand, blocks early and flat.', { sex: 'm', hair: 'sweep', kit: 0 }),
  mk('marguerite', 'Marguerite Duval', 'Modern defender', 'chopper', 1, [56, 66, 64, 70, 74, 58, 72, 70, 74, 74, 84], 'tacky', 'long', ['#5a2a4d', '#e8b7c8', '#3a2417', '#efc6a4'], 'Chops from three metres back, then steps in and loops.', { sex: 'f', hair: 'bun', kit: 0 }),
  mk('kwame', 'Kwame Asante', 'National squad', 'hitter', 1, [82, 58, 80, 66, 62, 66, 76, 76, 66, 66, 74], 'short', 'tensor', ['#e0a81c', '#16241c', '#120d0a', '#6b4229'], 'Takes the ball off the bounce and hits through you.', { sex: 'm', hair: 'buzz', kit: 1 }),
  mk('sora', 'Sora Ishikawa', 'Tour player', 'allround', 1, [74, 78, 80, 84, 84, 82, 86, 86, 82, 84, 84], 'tensor', 'tensor', ['#d8dde2', '#c8272d', '#14110f', '#edc7a2'], 'Backhand from anywhere, wins the short game first.', { sex: 'f', hair: 'bob', kit: 0 }),
  mk('lukas', 'Lukas Brandt', 'World top ten', 'looper', -1, [92, 88, 92, 84, 80, 86, 86, 86, 84, 86, 88], 'tensor', 'tensor', ['#1c1f26', '#58b7a4', '#6e4d2d', '#e9bd98'], 'Left-handed forehand that dips under the edge.', { sex: 'm', hair: 'sweep', kit: 1 }),
  mk('wei', 'Wei Jianhong', 'World number one', 'looper', 1, [96, 97, 97, 93, 94, 96, 95, 95, 93, 96, 95], 'tacky', 'tensor', ['#b3202a', '#f0c64a', '#0f0d0c', '#e6b98f'], 'No weak side. Every serve is a question.', { sex: 'm', hair: 'crop', kit: 2 }),
];
export const HERO: Profile = mk('you', 'You', 'Challenger', 'allround', 1, [70, 70, 72, 68, 70, 70, 70, 72, 72, 72, 80], 'tensor', 'tensor', ['#e6541f', '#fff1e2', '#2a1c14', '#dba57f'], '', { sex: 'm', hair: 'crop', kit: 0 });
