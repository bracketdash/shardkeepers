/*
 * Play computer-vs-computer games and report win rates and game length.
 *   node scripts/simulate.js [games] [difficulties...]
 *   node scripts/simulate.js 200 hard normal
 */
const E = require("../js/engine.js");
const AI = require("../js/ai.js");

const games = Number(process.argv[2]) || 100;
const diffs = process.argv.slice(3).length ? process.argv.slice(3) : ["normal", "normal"];

function play(seed) {
  let s = E.createGame({
    seed,
    first: seed % diffs.length,
    players: diffs.map((d, i) => ({ name: `${d} ${i + 1}`, kind: "cpu", difficulty: d })),
  });
  let rng = seed;
  const random = () => ((rng = (rng * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let i = 0; i < 2000 && s.phase !== "over"; i++) s = E.dispatch(s, AI.chooseAction(s, { random }));
  return s;
}

const wins = diffs.map(() => 0);
let rounds = 0, stuck = 0, unfinished = 0, ties = 0;
const t0 = Date.now();
for (let g = 1; g <= games; g++) {
  const s = play(g);
  if (s.phase !== "over") { unfinished++; continue; }
  if (s.result.reason === "stuck") stuck++;
  if (s.result.winners.length > 1) ties++;
  s.result.winners.forEach((w) => (wins[w] += 1 / s.result.winners.length));
  rounds += s.round;
}
console.log(`${games} games, ${diffs.join(" vs ")} (${((Date.now() - t0) / games).toFixed(0)} ms/game)`);
diffs.forEach((d, i) => console.log(`  seat ${i + 1} (${d}): ${((wins[i] / games) * 100).toFixed(1)}% wins`));
console.log(`  avg rounds ${(rounds / (games - unfinished)).toFixed(1)}, shared wins ${ties}, stuck ${stuck}, unfinished ${unfinished}`);
