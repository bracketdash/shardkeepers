/*
 * Rules engine tests. Each rule in RULES.md has at least one test here.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { E, D, TOTAL_CARDS, game, give, recruits, cards, place, cardCount, allCardIds, shardTotals } = require("./helpers");

const named = (name) => {
  const c = D.CARDS.find((x) => x.name === name);
  if (!c) throw new Error(`no card named ${name}`);
  return c.id;
};
const totalsOf = (n) => ({ tide: 0, ember: 0, shadow: 0, heart: 0, light: 0 });

// ---------------------------------------------------------------- data ---

test("data: 90 recruits, 40/30/20 by level, 18 of each color, unique names", () => {
  assert.equal(D.CARDS.length, 90);
  assert.deepEqual([1, 2, 3].map((lv) => D.CARDS.filter((c) => c.level === lv).length), [40, 30, 20]);
  D.COLORS.forEach((c) => assert.equal(D.CARDS.filter((x) => x.color === c).length, 18));
  assert.equal(new Set(D.CARDS.map((c) => c.name)).size, 90);
  D.CARDS.forEach((c, i) => {
    assert.equal(c.id, i);
    assert.ok(Object.keys(c.cost).length > 0, `${c.name} has a cost`);
    Object.keys(c.cost).forEach((k) => assert.ok(D.COLORS.includes(k)));
  });
});

test("data: every level costs more and scores more on average", () => {
  const avg = (lv, f) => {
    const cs = D.CARDS.filter((c) => c.level === lv);
    return cs.reduce((a, c) => a + f(c), 0) / cs.length;
  };
  const cost = (c) => Object.values(c.cost).reduce((a, b) => a + b, 0);
  assert.ok(avg(1, cost) < avg(2, cost) && avg(2, cost) < avg(3, cost));
  assert.ok(avg(1, (c) => c.points) < avg(2, (c) => c.points) && avg(2, (c) => c.points) < avg(3, (c) => c.points));
  // The patterns are rotated, so every color gets exactly the same deal.
  D.COLORS.forEach((col) => {
    const pts = D.CARDS.filter((c) => c.color === col).reduce((a, c) => a + c.points, 0);
    const crests = D.CARDS.filter((c) => c.color === col).reduce((a, c) => a + c.crests, 0);
    assert.equal(pts, D.CARDS.filter((c) => c.color === "tide").reduce((a, c) => a + c.points, 0));
    assert.equal(crests, D.CARDS.filter((c) => c.color === "tide").reduce((a, c) => a + c.crests, 0));
  });
});

test("data: 4 double-sided realms, each color needed equally often", () => {
  assert.equal(D.REALMS.length, 4);
  const uses = Object.fromEntries(D.COLORS.map((c) => [c, 0]));
  D.REALMS.forEach((tile) => {
    assert.equal(tile.length, 2);
    tile.forEach((side) => Object.keys(side.needs).forEach((c) => uses[c]++));
  });
  assert.equal(new Set(Object.values(uses)).size, 1, JSON.stringify(uses));
});

// --------------------------------------------------------------- setup ---

test("setup: shards, seals, Eon Shards, realms and cards by player count", () => {
  for (const [n, each] of [
    [2, 4],
    [3, 5],
    [4, 7],
  ]) {
    const s = game({ n, seed: n });
    D.COLORS.forEach((c) => assert.equal(s.bank[c], each, `${n} players: ${c}`));
    assert.equal(s.bank.seal, 5);
    assert.equal(s.bank.eon, n);
    assert.equal(s.realms.length, n, "one realm per player");
    assert.equal(new Set(s.realms.map((r) => r.tile)).size, n, "different tiles");
    s.realms.forEach((r) => assert.ok(r.side === 0 || r.side === 1));
    s.display.forEach((row) => assert.equal(row.length, 4));
    assert.deepEqual(s.decks.map((d) => d.length), [36, 26, 16]);
    s.display.forEach((row, li) => row.forEach((id) => assert.equal(E.card(id).level, li + 1)));
    assert.equal(cardCount(s), TOTAL_CARDS);
    assert.equal(new Set(allCardIds(s)).size, TOTAL_CARDS);
  }
  assert.throws(() => E.createGame({ players: [{ name: "Solo" }] }), /2 to 4/);
});

test("setup: the same seed deals the same game; the first player can be chosen or random", () => {
  const a = E.createGame({ seed: 42 });
  const b = E.createGame({ seed: 42 });
  assert.deepEqual(a.display, b.display);
  assert.deepEqual(a.realms, b.realms);
  assert.equal(a.first, b.first);
  assert.equal(game({ first: 1 }).current, 1);
  const firsts = new Set();
  for (let seed = 1; seed < 40; seed++) firsts.add(E.createGame({ seed }).current);
  assert.deepEqual([...firsts].sort(), [0, 1], "random first player covers both seats");
  // Blank names fall back to Player N.
  assert.equal(E.createGame({ players: [{ name: "  " }, { name: "B" }] }).players[0].name, "Player 1");
});

// ---------------------------------------------------------- take shards ---

test("a player named You reads in the second person; other names in the third", () => {
  let s = E.createGame({ seed: 1, first: 0, players: [{ name: "You", kind: "human" }, { name: "Orsa", kind: "human" }] });
  assert.match(s.log[0].text, /You go first\./);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] });
  assert.match(s.log[s.log.length - 1].text, /^You take 1 Tide/);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] });
  assert.match(s.log[s.log.length - 1].text, /^Orsa takes 1 Tide/);
  assert.equal(E.owner("You"), "Your");
  assert.equal(E.owner("Orsa"), "Orsa's");
  assert.equal(E.act("You", "wins", "win"), "You win");
});

test("take 3 different shards", () => {
  let s = game();
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] });
  assert.deepEqual(s.players[0].tokens, { tide: 1, ember: 1, shadow: 0, heart: 0, light: 1, seal: 0 });
  assert.equal(s.bank.tide, 3);
  assert.equal(s.current, 1, "turn passes on");
  assert.match(s.log[s.log.length - 1].text, /P1 takes 1 Tide, 1 Ember, 1 Light/);
});

test("take 2 of a kind only from a pile of 4 or more", () => {
  let s = game();
  s = E.dispatch(s, { type: "take", colors: ["heart", "heart"] });
  assert.equal(s.players[0].tokens.heart, 2);
  assert.equal(s.bank.heart, 2);
  // Player 2 can't take 2 Heart from a pile of 2...
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["heart", "heart"] }), /at least 4/);
  // ...and a pile of exactly 4 is fine (3 is not).
  const t = game({ n: 3 });
  t.bank.tide = 3;
  assert.throws(() => E.dispatch(t, { type: "take", colors: ["tide", "tide"] }), /at least 4/);
  t.bank.tide = 4;
  assert.doesNotThrow(() => E.dispatch(t, { type: "take", colors: ["tide", "tide"] }));
});

test("take: no seals or Eon Shards, no repeats in a triple, no more than 3", () => {
  const s = game();
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["seal", "tide", "ember"] }), /can't be taken/);
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["eon"] }), /can't be taken/);
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "tide", "ember"] }), /3 different/);
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow", "heart"] }), /at most 3/);
  assert.throws(() => E.dispatch(s, { type: "take", colors: [] }), /Choose/);
});

test("take fewer than 3 only when fewer than 3 colors are left", () => {
  const s = game();
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "ember"] }), /3 different/);
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide"] }), /3 different/);
  s.bank.shadow = 0;
  s.bank.heart = 0;
  s.bank.light = 0;
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "shadow"] }), /empty/);
  let t = E.dispatch(s, { type: "take", colors: ["tide", "ember"] });
  assert.equal(t.players[0].tokens.tide, 1);
  t = E.dispatch(s, { type: "take", colors: ["ember"] });
  assert.equal(t.players[0].tokens.ember, 1);
  // takeError agrees with dispatch
  assert.equal(E.takeError(s, ["tide", "ember"]), null);
  assert.match(E.takeError(game(), ["tide", "ember"]), /3 different/);
});

// ------------------------------------------------------------ the limit ---

test("over 10 shards: put back the extras of your choice before the turn ends", () => {
  let s = game();
  give(s, 0, { tide: 2, ember: 2, shadow: 2, heart: 2 }); // 8
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] }); // 11
  assert.equal(s.phase, "discard");
  assert.deepEqual(s.pending, { discard: 1 });
  assert.equal(s.current, 0, "still your turn");
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] }), /put back/);
  assert.throws(() => E.dispatch(s, { type: "discard", tokens: { tide: 2 } }), /exactly 1/);
  assert.throws(() => E.dispatch(s, { type: "discard", tokens: { seal: 1 } }), /don't have/);
  s = E.dispatch(s, { type: "discard", tokens: { light: 1 } });
  assert.equal(E.tokenCount(s.players[0]), 10);
  assert.equal(s.players[0].tokens.light, 0);
  assert.equal(s.phase, "play");
  assert.equal(s.current, 1);
});

test("the Eon Shard counts toward the limit but can't be put back", () => {
  let s = game();
  give(s, 0, { tide: 2, ember: 2, shadow: 2, heart: 2, eon: 1 }); // 9 with the Eon Shard
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "light"] }); // 12
  assert.equal(s.pending.discard, 2);
  assert.throws(() => E.dispatch(s, { type: "discard", tokens: { eon: 1, tide: 1 } }), /Eon/);
  s = E.dispatch(s, { type: "discard", tokens: { tide: 1, ember: 1 } });
  assert.equal(s.players[0].eon, true);
  assert.equal(E.tokenCount(s.players[0]), 10);
});

test("reserving at 10 shards puts you over: the seal can go straight back", () => {
  let s = game();
  give(s, 0, { tide: 2, ember: 2, shadow: 2, heart: 2, light: 2 });
  s = E.dispatch(s, { type: "reserve", level: 1, index: 0 });
  assert.equal(s.phase, "discard");
  s = E.dispatch(s, { type: "discard", tokens: { seal: 1 } });
  assert.equal(E.tokenCount(s.players[0]), 10);
  assert.equal(s.bank.seal, 5);
});

// -------------------------------------------------------------- reserve ---

test("reserve a face-up recruit: it's replaced, and you take a Guild Seal", () => {
  let s = game();
  const id = s.display[1][2];
  const next = s.decks[1][s.decks[1].length - 1];
  s = E.dispatch(s, { type: "reserve", level: 2, index: 2 });
  assert.deepEqual(s.players[0].reserved, [{ id, hidden: false }]);
  assert.equal(s.display[1][2], next);
  assert.equal(s.players[0].tokens.seal, 1);
  assert.equal(s.bank.seal, 4);
  assert.match(s.log[s.log.length - 1].text, /reserves .* and takes a Guild Seal/);
});

test("reserve unseen from the top of a deck", () => {
  let s = game();
  const top = s.decks[2][s.decks[2].length - 1];
  const display = JSON.stringify(s.display);
  s = E.dispatch(s, { type: "reserve", level: 3, deck: true });
  assert.deepEqual(s.players[0].reserved, [{ id: top, hidden: true }]);
  assert.equal(JSON.stringify(s.display), display, "the display is untouched");
  assert.equal(s.decks[2].length, 15);
  assert.match(s.log[s.log.length - 1].text, /an unseen level 3 recruit/);
  assert.doesNotMatch(s.log[s.log.length - 1].text, new RegExp(E.card(top).name));
  s.decks[0] = [];
  assert.throws(() => E.dispatch(s, { type: "reserve", level: 1, deck: true }), /empty/);
});

test("reserve: at most 3, and no seal once they've run out", () => {
  let s = game();
  s.bank.seal = 0;
  s = E.dispatch(s, { type: "reserve", level: 1, index: 0 });
  assert.equal(s.players[0].tokens.seal, 0);
  assert.doesNotMatch(s.log[s.log.length - 1].text, /Guild Seal/);
  s.current = 0;
  s = E.dispatch(s, { type: "reserve", level: 1, index: 1 });
  s.current = 0;
  s = E.dispatch(s, { type: "reserve", level: 1, index: 2 });
  s.current = 0;
  assert.throws(() => E.dispatch(s, { type: "reserve", level: 1, index: 3 }), /at most 3/);
  assert.ok(!E.legalMoves(s).some((m) => m.type === "reserve"));
});

// -------------------------------------------------------------- recruit ---

test("recruit: bonuses first, then your shards, then Guild Seals for the rest", () => {
  let s = game();
  const id = named("Village Guard"); // heart L1: 1 tide, 2 shadow... check below
  const cost = E.card(id).cost;
  place(s, 1, 0, id);
  const [a, b] = Object.keys(cost);
  // One bonus of the first color, half the rest in shards, a seal for the gap.
  recruits(s, 0, [cards({ color: a, level: 1 }).find((x) => x !== id && !s.display[0].includes(x))]);
  const needA = cost[a] - 1;
  give(s, 0, { [a]: needA, seal: 1 });
  if (b) give(s, 0, { [b]: cost[b] - 1 });
  const before = shardTotals(s);
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  const p = s.players[0];
  assert.ok(p.cards.includes(id));
  assert.equal(p.tokens[a], 0);
  assert.equal(p.tokens.seal, 0, "the seal covered the gap");
  assert.deepEqual(shardTotals(s), before, "paid shards return to the vault");
  assert.equal(s.current, 1);
});

test("recruit: the payment uses your own shards before seals", () => {
  const s = game();
  const id = s.display[0][0];
  const cost = E.card(id).cost;
  give(s, 0, Object.assign({}, cost, { seal: 2 }));
  const pay = E.payment(s.players[0], id);
  assert.deepEqual(pay, cost);
  const next = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.equal(next.players[0].tokens.seal, 2);
});

test("recruit: free when your recruits cover the whole cost", () => {
  let s = game();
  const id = s.display[0][0];
  bonusesOf(s, 0, E.card(id).cost);
  assert.deepEqual(E.payment(s.players[0], id), {});
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.match(s.log.find((l) => /recruits/.test(l.text)).text, /for free/);
  assert.equal(E.tokenCount(s.players[0]), 0);
});

test("recruit: can't afford it", () => {
  const s = game();
  assert.throws(() => E.dispatch(s, { type: "recruit", level: 3, index: 0 }), /can't afford/);
  assert.throws(() => E.dispatch(s, { type: "recruit", reserve: 0 }), /haven't reserved/);
});

test("recruit: from your reserve, and an empty deck leaves a gap", () => {
  let s = game();
  s = E.dispatch(s, { type: "reserve", level: 1, index: 0 });
  const id = s.players[0].reserved[0].id;
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  give(s, 0, E.card(id).cost);
  s = E.dispatch(s, { type: "recruit", reserve: 0 });
  assert.ok(s.players[0].cards.includes(id));
  assert.equal(s.players[0].reserved.length, 0);

  const t = game();
  t.decks[0] = [];
  give(t, 0, E.card(t.display[0][1]).cost);
  const u = E.dispatch(t, { type: "recruit", level: 1, index: 1 });
  assert.equal(u.display[0][1], null);
  assert.throws(() => E.dispatch(Object.assign(u, { current: 0 }), { type: "recruit", level: 1, index: 1 }), /no recruit/);
});

// ----------------------------------------------------------- Eon Shard ---

test("your first level 3 recruit brings the Eon Shard, only once", () => {
  let s = game();
  const ids = s.display[2].slice(0, 2);
  give(s, 0, { seal: 5 });
  // Make both affordable with plenty of recruits.
  recruits(
    s,
    0,
    D.COLORS.flatMap((c) => cards({ color: c, level: 2 }).filter((x) => !s.display[1].includes(x)).slice(0, 5)),
  );
  // Bonuses alone may not cover a 7-cost; give shards for whatever is missing.
  ids.forEach((id) => {
    const m = E.missing(s.players[0], id);
    Object.entries(m).forEach(([c, n]) => {
      s.bank[c] += n;
      give(s, 0, { [c]: n });
    });
  });
  s = E.dispatch(s, { type: "recruit", level: 3, index: 0 });
  assert.equal(s.players[0].eon, true);
  assert.equal(s.bank.eon, 1);
  assert.ok(s.events.some((e) => e.type === "eon"));
  s.current = 0;
  s = E.dispatch(s, { type: "recruit", level: 3, index: 1 });
  assert.equal(s.bank.eon, 1, "still just one Eon Shard");
  assert.ok(!s.events.some((e) => e.type === "eon"));
});

// ---------------------------------------------------- Vanguard Banner ---

function withCrests(s, p, n) {
  // Hand player p one-crest recruits (level 2 first, saving level 1 for crestOnOffer) until they have n more.
  const target = E.crests(s.players[p]) + n;
  const ones = D.CARDS.filter((c) => c.crests === 1 && c.level < 3).sort((a, b) => b.level - a.level);
  for (const c of ones) {
    if (E.crests(s.players[p]) >= target) break;
    if (s.decks.some((d) => d.includes(c.id)) || s.display.some((r) => r.includes(c.id))) recruits(s, p, [c.id]);
  }
  assert.equal(E.crests(s.players[p]), target);
  return s;
}
/** A one-crest level 1 card at display[0][0] that player p can afford. */
function crestOnOffer(s, p) {
  const id = D.CARDS.find(
    (c) => c.level === 1 && c.crests === 1 && !s.players.some((q) => q.cards.includes(c.id)),
  ).id;
  place(s, 1, 0, id);
  Object.entries(E.missing(s.players[p], id)).forEach(([c, n]) => {
    s.bank[c] += n;
    give(s, p, { [c]: n });
  });
  return id;
}

test("Vanguard Banner: the first player with 3 crests raises it", () => {
  let s = game();
  withCrests(s, 0, 2);
  crestOnOffer(s, 0);
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.equal(E.crests(s.players[0]), 3);
  assert.equal(s.banner, 0);
  assert.equal(E.points(s, 0), E.BANNER_POINTS + s.players[0].cards.reduce((a, id) => a + E.card(id).points, 0));
});

test("Vanguard Banner: a tie doesn't take it, more crests do", () => {
  let s = game();
  withCrests(s, 0, 3);
  s.banner = 0;
  withCrests(s, 1, 2);
  s.current = 1;
  crestOnOffer(s, 1);
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.equal(E.crests(s.players[1]), 3);
  assert.equal(s.banner, 0, "3 vs 3 stays with the holder");
  s.current = 1;
  crestOnOffer(s, 1);
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.equal(s.banner, 1, "4 beats 3");
  assert.match(s.log.find((l) => l.kind === "banner").text, /takes the Vanguard Banner from P1/);
});

// --------------------------------------------------------------- realms ---

function realmGame(needsA, needsB) {
  // Two players, realms forced to known sides.
  const s = game();
  s.realms = [
    { tile: 0, side: 0, owner: null }, // Skyharbor: 4 tide, 4 light
    { tile: 1, side: 1, owner: null }, // Lantern Bazaar: 3 tide, 3 ember, 3 light
  ];
  return s;
}
function bonusesOf(s, p, want) {
  for (const [c, n] of Object.entries(want)) {
    const have = E.bonuses(s.players[p])[c];
    const ids = cards({ color: c, level: 1 }).filter((id) => allIn(s, id)).slice(0, n - have);
    recruits(s, p, ids);
  }
}
function allIn(s, id) {
  return s.decks.some((d) => d.includes(id)) || s.display.some((r) => r.includes(id));
}

test("realms join you at the end of your turn, by recruits not shards", () => {
  let s = realmGame();
  bonusesOf(s, 0, { tide: 4, light: 3 });
  give(s, 0, { light: 4 }); // shards don't count
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.realms[0].owner, null);
  s.current = 0;
  bonusesOf(s, 0, { light: 4 });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.realms[0].owner, 0);
  assert.deepEqual(s.players[0].realms, [0]);
  assert.match(s.log.find((l) => l.kind === "realm").text, /Skyharbor joins P1 \(\+3\)/);
});

test("realms: only one per turn, and you choose which", () => {
  let s = realmGame();
  bonusesOf(s, 0, { tide: 4, ember: 3, light: 4 });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.phase, "realm");
  assert.deepEqual(s.pending.realms, [0, 1]);
  assert.equal(s.current, 0);
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] }), /realm/);
  assert.throws(() => E.dispatch(s, { type: "claim", realm: 5 }), /isn't available/);
  s = E.dispatch(s, { type: "claim", realm: 1 });
  assert.equal(s.realms[1].owner, 0);
  assert.equal(s.realms[0].owner, null, "the other waits");
  assert.equal(s.current, 1);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  s = E.dispatch(s, { type: "take", colors: ["heart", "ember", "shadow"] });
  assert.equal(s.realms[0].owner, 0, "the next turn it joins automatically");
  assert.equal(E.points(s, 0), 6 + s.players[0].cards.reduce((a, id) => a + E.card(id).points, 0));
});

test("realms: a claimed realm never changes hands", () => {
  let s = realmGame();
  s.realms[0].owner = 1;
  s.players[1].realms.push(0);
  bonusesOf(s, 0, { tide: 4, light: 4 });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.realms[0].owner, 1);
});

// ------------------------------------------------------------- the end ---

/** Make player p meet all three goals except for `skip`. */
function nearlyWon(s, p, { points = 16, skip } = {}) {
  const pl = s.players[p];
  if (skip !== "colors") bonusesOf(s, p, { tide: 1, ember: 1, shadow: 1, heart: 1, light: 1 });
  if (skip !== "eon") {
    s.bank.eon--;
    pl.eon = true;
  }
  // Points from level 2/3 recruits of one color until the total is reached.
  const pool = D.CARDS.filter((c) => c.points > 0 && allIn(s, c.id)).sort((a, b) => b.points - a.points);
  let i = 0;
  while (E.points(s, p) < points) {
    const need = points - E.points(s, p);
    const c = pool.find((x) => x.points <= need && allIn(s, x.id)) || pool[i++];
    recruits(s, p, [c.id]);
  }
  return s;
}

test("end: meeting all three goals starts the final round; everyone gets the same turns", () => {
  let s = game({ n: 3 });
  nearlyWon(s, 0, { points: 16 });
  assert.ok(E.qualifies(s, 0));
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.finalRound, true);
  assert.equal(s.triggeredBy, 0);
  assert.equal(s.phase, "play", "the others still get their turns");
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.phase, "play");
  s = E.dispatch(s, { type: "take", colors: ["heart", "ember", "light"] });
  assert.equal(s.phase, "over");
  assert.deepEqual(s.result.winners, [0]);
  assert.equal(s.result.reason, "goal");
  assert.throws(() => E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] }), /over/);
});

test("end: points alone don't end it; colors and the Eon Shard are needed too", () => {
  for (const skip of ["colors", "eon"]) {
    let s = game();
    nearlyWon(s, 0, { points: 20, skip });
    assert.equal(E.qualifies(s, 0), false, skip);
    s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
    s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
    assert.equal(s.finalRound, false);
    assert.equal(s.phase, "play");
  }
});

test("end: the last player in the round ends the game at once", () => {
  let s = game({ first: 0 });
  s.current = 1;
  nearlyWon(s, 1);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.phase, "over");
  assert.deepEqual(s.result.winners, [1]);
});

test("end: if several qualify, the most points wins", () => {
  let s = game();
  nearlyWon(s, 0, { points: 16 });
  nearlyWon(s, 1, { points: 18 });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.deepEqual(s.result.winners, [1]);
  assert.equal(s.result.standings[0].p, 1);
});

test("end: tied points go to the Vanguard Banner, then fewer recruits, then shared", () => {
  // Banner breaks the tie.
  let s = game();
  nearlyWon(s, 0, { points: 13 });
  nearlyWon(s, 1, { points: 16 });
  s.banner = 0; // +3 makes 16
  assert.equal(E.points(s, 0), 16);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.deepEqual(s.result.winners, [0]);
  assert.match(s.result.why, /Banner/);

  // Fewer recruits break the tie.
  s = game();
  nearlyWon(s, 0, { points: 16 });
  nearlyWon(s, 1, { points: 16 });
  const extra = cards({ level: 1, color: "tide" }).find((id) => allIn(s, id) && E.card(id).points === 0);
  recruits(s, 1, [extra]);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.deepEqual(s.result.winners, [0]);
  assert.match(s.result.why, /fewer recruits/);

  // Still tied: shared.
  s = game();
  nearlyWon(s, 0, { points: 16 });
  nearlyWon(s, 1, { points: 16 });
  while (s.players[0].cards.length < s.players[1].cards.length) recruits(s, 0, [cards({ level: 1 }).find((id) => allIn(s, id) && E.card(id).points === 0)]);
  while (s.players[1].cards.length < s.players[0].cards.length) recruits(s, 1, [cards({ level: 1 }).find((id) => allIn(s, id) && E.card(id).points === 0)]);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.deepEqual(s.result.winners, [0, 1]);
  assert.match(s.result.why, /share/);
});

test("end: losing the Banner below 16 points mid-round means the game goes on", () => {
  let s = game({ n: 3 });
  withCrests(s, 0, 3);
  nearlyWon(s, 0, { points: 13 });
  s.banner = 0;
  assert.equal(E.points(s, 0), 16, "exactly 16, counting the banner");
  assert.ok(E.qualifies(s, 0));
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.finalRound, true);
  // Player 2 takes the banner with more crests.
  withCrests(s, 1, E.crests(s.players[0]) - E.crests(s.players[1]));
  crestOnOffer(s, 1);
  s = E.dispatch(s, { type: "recruit", level: 1, index: 0 });
  assert.equal(s.banner, 1);
  assert.ok(E.points(s, 0) < 16);
  s = E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  assert.equal(s.phase, "play", "nobody qualifies, so play continues");
  assert.equal(s.finalRound, false);
  assert.match(s.log.find((l) => /goes on/.test(l.text)).text, /goes on/);
});

// ----------------------------------------------------------------- pass ---

test("pass only when nothing else is possible; if nobody can move, the game ends", () => {
  let s = game();
  assert.throws(() => E.dispatch(s, { type: "pass" }), /only pass/);
  // Empty the vault and fill everyone's reserve with recruits they can't afford.
  D.COLORS.forEach((c) => (s.bank[c] = 0));
  s.bank.seal = 0;
  [0, 1].forEach((p) => {
    for (let i = 0; i < 3; i++) s.players[p].reserved.push({ id: s.decks[2].pop(), hidden: false });
  });
  assert.deepEqual(E.legalMoves(s), [{ type: "pass" }]);
  s = E.dispatch(s, { type: "pass" });
  assert.equal(s.phase, "play");
  s = E.dispatch(s, { type: "pass" });
  assert.equal(s.phase, "over");
  assert.equal(s.result.reason, "stuck");
});

// ---------------------------------------------------------- invariants ---

test("dispatch never changes its input and rejects unknown actions", () => {
  const s = game();
  const snap = JSON.stringify(s);
  E.dispatch(s, { type: "take", colors: ["tide", "ember", "shadow"] });
  E.dispatch(s, { type: "reserve", level: 3, deck: true });
  assert.equal(JSON.stringify(s), snap);
  assert.throws(() => E.dispatch(s, { type: "teleport" }), /Unknown/);
  assert.throws(() => E.dispatch(s, null), /Unknown/);
  assert.throws(() => E.dispatch(s, { type: "discard", tokens: {} }), /don't need/);
  assert.throws(() => E.dispatch(s, { type: "claim", realm: 0 }), /no realm/);
});

test("random legal play: every listed move is legal, and no card or shard is ever lost", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const n = 2 + (seed % 3);
    let s = game({ n, seed });
    const totals = shardTotals(s);
    let r = seed;
    const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 2 ** 32);
    for (let i = 0; i < 400 && s.phase !== "over"; i++) {
      let action;
      if (s.phase === "discard") {
        const p = s.players[s.current];
        const tokens = {};
        let left = s.pending.discard;
        for (const c of [...D.COLORS, "seal"])
          while (left && p.tokens[c] - (tokens[c] || 0) > 0) {
            tokens[c] = (tokens[c] || 0) + 1;
            left--;
          }
        action = { type: "discard", tokens };
      } else if (s.phase === "realm") action = { type: "claim", realm: s.pending.realms[0] };
      else {
        const moves = E.legalMoves(s);
        // Prefer recruiting so games progress.
        const rec = moves.filter((m) => m.type === "recruit");
        action = rec.length && rnd() < 0.7 ? rec[Math.floor(rnd() * rec.length)] : moves[Math.floor(rnd() * moves.length)];
      }
      s = E.dispatch(s, action);
      assert.equal(cardCount(s), TOTAL_CARDS);
      assert.deepEqual(shardTotals(s), totals);
      if (s.phase === "play") assert.ok(E.tokenCount(s.players[(s.current + n - 1) % n]) <= E.TOKEN_LIMIT);
      Object.values(s.bank).forEach((v) => assert.ok(v >= 0));
    }
  }
});
