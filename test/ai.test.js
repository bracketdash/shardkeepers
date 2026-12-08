/*
 * Computer player tests: legal, finishes games, sensible choices, no peeking.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { E, AI, D, TOTAL_CARDS, game, give, recruits, cards, place, cardCount, shardTotals } = require("./helpers");

function playOut({ diffs, seed }) {
  let s = E.createGame({
    seed,
    first: seed % diffs.length,
    players: diffs.map((d, i) => ({ name: `${d}${i}`, kind: "cpu", difficulty: d })),
  });
  const totals = shardTotals(s);
  let r = seed;
  const random = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
  let actions = 0;
  while (s.phase !== "over" && actions < 1500) {
    const a = AI.chooseAction(s, { random });
    s = E.dispatch(s, a); // throws if the AI picks something illegal
    actions++;
    assert.equal(cardCount(s), TOTAL_CARDS);
    assert.deepEqual(shardTotals(s), totals);
  }
  return s;
}

test("computer players finish 2, 3 and 4 player games with legal moves only", () => {
  for (const diffs of [
    ["normal", "normal"],
    ["easy", "hard", "normal"],
    ["hard", "easy", "normal", "easy"],
  ]) {
    for (const seed of [1, 2, 3]) {
      const s = playOut({ diffs, seed });
      assert.equal(s.phase, "over", `${diffs.join("/")} seed ${seed} finished`);
      assert.equal(s.result.reason, "goal");
      s.result.winners.forEach((w) => assert.ok(E.qualifies(s, w)));
      assert.ok(s.round < 60, `took ${s.round} rounds`);
    }
  }
});

test("difficulty levels are in the right order", () => {
  const wins = (a, b, games) => {
    let n = 0;
    for (let seed = 1; seed <= games; seed++) {
      const s = playOut({ diffs: seed % 2 ? [a, b] : [b, a], seed });
      const me = seed % 2 ? 0 : 1;
      if (s.result.winners.includes(me)) n += 1 / s.result.winners.length;
    }
    return n;
  };
  assert.ok(wins("normal", "easy", 10) >= 7, "Normal beats Easy");
  assert.ok(wins("hard", "normal", 8) >= 5, "Hard beats Normal");
});

test("the computer recruits the card that lets it meet all three goals", () => {
  const s = game({ kinds: ["cpu", "cpu"] });
  s.players[0].difficulty = "easy"; // even Easy takes a win
  // Four colours, the Eon Shard and 13 points; one point-giving recruit in the fifth colour wins.
  const pts = D.CARDS.filter((c) => c.color === "tide" && c.level === 3).map((c) => c.id);
  recruits(s, 0, pts.slice(0, 3)); // 3 + 4 + 4 = 11 points
  ["ember", "shadow", "heart"].forEach((c) => recruits(s, 0, [cards({ color: c, level: 1 }).find((id) => s.decks[0].includes(id))]));
  s.bank.eon--;
  s.players[0].eon = true;
  assert.equal(E.points(s, 0), 11);
  const winner = cards({ color: "light", level: 3 }).find((id) => E.card(id).points === 5);
  place(s, 3, 0, winner);
  Object.entries(E.missing(s.players[0], winner)).forEach(([c, n]) => {
    s.bank[c] += n;
    give(s, 0, { [c]: n });
  });
  const a = AI.chooseAction(s, { random: () => 0.99 });
  assert.deepEqual(a, { type: "recruit", level: 3, index: 0 });
});

test("a blind reserve is judged without seeing the card", () => {
  const s = game({ kinds: ["cpu", "cpu"] });
  const t = E.clone(s);
  // Swap the top level 3 card for another one: the score of 'reserve unseen' mustn't change.
  const d = t.decks[2];
  [d[d.length - 1], d[0]] = [d[0], d[d.length - 1]];
  const score = (x) => AI.rankMoves(x, "normal").find((m) => m.action.type === "reserve" && m.action.deck && m.action.level === 3).score;
  assert.equal(score(s), score(t));
});

test("the computer doesn't peek at other players' face-down reserves", () => {
  const s = game({ kinds: ["cpu", "cpu"] });
  s.current = 1;
  s.players[0].reserved.push({ id: s.decks[2].pop(), hidden: true });
  const t = E.clone(s);
  t.players[0].reserved[0].id = t.decks[2].pop();
  t.decks[2].push(s.players[0].reserved[0].id);
  // Normal and Hard both see the same position.
  for (const diff of ["normal", "hard"]) {
    const a = AI.rankMoves(s, diff).map((m) => m.score);
    const b = AI.rankMoves(t, diff).map((m) => m.score);
    assert.deepEqual(a.slice(0, 5), b.slice(0, 5), diff);
  }
});

test("discard and realm choices are always legal", () => {
  let s = game({ kinds: ["cpu", "cpu"] });
  give(s, 0, { tide: 3, ember: 3, shadow: 2, seal: 1 });
  s = E.dispatch(s, { type: "take", colors: ["heart", "light", "tide"] });
  assert.equal(s.phase, "discard");
  const d = AI.chooseDiscard(s);
  const n = Object.values(d.tokens).reduce((a, b) => a + b, 0);
  assert.equal(n, s.pending.discard);
  const after = E.dispatch(s, d);
  assert.equal(after.players[0].tokens.seal, 1, "keeps its wild Guild Seal");

  const r = game({ kinds: ["cpu", "cpu"] });
  r.phase = "realm";
  r.pending = { realms: [0, 1] };
  const c = AI.chooseRealm(r);
  assert.ok([0, 1].includes(c.realm));
});

test("a hint for a human uses the hard player's choice and is always legal", () => {
  for (let seed = 1; seed <= 5; seed++) {
    const s = game({ seed });
    const a = AI.chooseAction(s, { difficulty: "hard" });
    assert.doesNotThrow(() => E.dispatch(s, a));
  }
});
