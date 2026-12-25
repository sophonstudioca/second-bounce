# Second Bounce

A table tennis simulator. **[Play it in your browser](https://sophonstudioca.github.io/second-bounce/)**, or download and open `Second Bounce.html` in Chrome or Edge. No install, no internet needed.

## Controls

**Full (the default)**
- WASD or arrows: run. Get in position before the ball arrives; your body only takes the last small step.
- Left click: forehand. Right click: backhand. You always get the side you click. One tap is enough, and it can come early. Badly placed, it comes off weak.
- Mouse before the click: move the orange ring, your target.
- Mouse after the click: brush the ball, nothing to hold down. Up is topspin, down is backspin, across is sidespin, diagonals mix them. A faster swipe gives more spin. Brushing to the right makes the ball curve left.
- Hold Space: power. Longer is harder. Hold it before or after the click; letting go keeps it, pressing again starts over. No Space is a soft, safe shot.
- Q low ball, E high ball: tap before the shot. Low is quick and hard to attack, high buys time. It goes back to normal after each shot.
- The ring around the ball: orange suits a forehand from where you stand, blue a backhand, white means run.
- Serve: 1 pendulum, 2 reverse pendulum, 3 tomahawk, 4 backhand. A and D move along the table. Hold Space for power, click to toss, swipe before contact for spin.

**How points are won.** A ball you reach nearly always goes in. What counts is the choice. The wrong answer to a spin, hard hits on low balls, and the same shot twice come off weak or get read, and the opponent attacks. Change spin, side, depth and height, move them, then finish the high ball. Each opponent has a weak spot, shown under their name.

**Simple**
- Point at the other side of the table: the orange ring is your target.
- Click as the ball comes over the net: hit it. Hold for more power (full power often misses).
- Right click: soft, safe shot.
- Click to serve, right click for a short serve.
- No mouse: WASD or arrows aim, Space hits, E is the soft shot.

Your player runs, times the swing and picks the stroke. Settings also has two older schemes:

**Swipe (swing the mouse yourself, stroke keys work too)**
- Move: place the target. Hold a button: take the racket back. Swipe as the ball arrives: hit it.
- Left button: swipe speed becomes ball speed. Right button: swipe speed becomes spin (up topspin, down backspin, across sidespin). Both: power loop. No swipe: block.
- Serve: hold a button to toss, swipe as the ball drops.

**Stroke keys (pick a stroke)**
- WASD or arrows: move, then aim while a stroke key is held.
- J drive, K loop, L push, U smash, I block, O lob. Hold longer for more power. Shift adds sidespin.
- Serve: hold a stroke key to toss, let go to hit.

Every key and mouse button above is only the standard one. **Settings, Keys and buttons** puts any action on the key or mouse button you like, two for each action, saved separately for each control scheme. Esc always pauses, and controller buttons are fixed.

Esc pauses, C changes camera, M mutes. Between points the picture cuts to a player or the umpire: any key or click skips it, and Settings can limit it to big points or turn it off. A controller works too.

## Working on it

`npm install`, then `npm run dev`, `npm test`, `npm run build` (writes `dist/index.html`).
Physics and AI are in `src/sim`, graphics in `src/view`. `sh tools/sim-all.sh 3` plays the opponents against each other. `tools/easy-sim.ts` plays the simple controls against every opponent, without a browser, and `tools/full-sim.ts` does the same for full control (`drills`, `serves` or `match`). `tools/bot.js` (swipe and stroke keys) and `tools/easy-bot.js` (simple) are scripted players for the browser console.
The rules for good and poor choices are all in `src/sim/tactics.ts`. `node tools/full-sim.ts minds casual sora smart,same,flat,random 5` compares ways of thinking: smart should win clearly, with the player's own misses under about 5%. Level kindness is `MERCY` in `src/sim/easy.ts`.
Keys and mouse buttons all go through the one list in `src/binds.ts`: add a new action there and give it a row in the `keys` screen in `src/main.ts`.
Body motion lives in `src/view/motion.ts` as key poses taken from slow-motion match footage, timed around ball contact. In the browser console, `tools/strip.js` films any stroke as a strip to lay beside footage, and `tools/motion-check.js` measures foot sliding, sudden jumps, stance width and body turn. `tools/joints.js` lists wrists, elbows and feet bent further than a person can, and `strip.serve` films the four serves. `tools/arm-check.js` lists any single-frame arm jump and where the racket is at each contact.
Arm poses are blended as the chest sees them, so the turning trunk carries the arms, and `human.ts` reads each player's real trunk outline from the mesh to keep arms and racket out of it. `tools/clip-check.js` measures any overlap (`clipCheck`, `clipWorst`); a centimetre or three of upper arm at the armpit is just an arm resting on the ribs. `tools/pose-lab.js` tries pose changes live and scores the joints.
`src/view/mocap.data.ts` is generated by `tools/bake_motion.py` (Blender plus a folder of CMU clips as FBX); `src/view/mocap.ts` plays it. Walking follows the distance the body really covers, so planted feet do not slide.
`src/view/people.data.ts` and `fans.data.ts` are generated by `tools/bake_people.py` (Blender plus a MakeHuman data folder).

## Credits

- MakeHuman base mesh, targets, expressions, skins, hair, eyes and teeth: CC0
- Standing, waiting, walking and side stepping: real motion capture. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. Free to use and share, not to be sold as motion data. Clips 16_17, 16_19, 36_02, 69_06, 137_28, 140_06, 140_07, 141_33
- Shorts: "male_swimming_trunks_01" by mindfront, CC BY
- Shoes: "tennis_shoes" by punkduck, CC BY
- Polo shirt by namuhekam, bun hair by rehmanpolanski, wool pants and fisherman sweater by toigo: CC0
- three.js (MIT), Barlow typeface (OFL)
