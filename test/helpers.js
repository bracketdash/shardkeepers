/* Shared helpers for the Shardkeepers tests. */
const E = require("../js/engine.js");
const AI = require("../js/ai.js");
const D = require("../js/data.js");

const TOTAL_CARDS = D.CARDS.length;

/** A fresh game: player 0 to move unless `first` says otherwise. */
function game({ n = 2, seed = 1, first = 0, kinds } = {}) {
  return E.createGame({
    seed,
    first,
    players: Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, kind: (kinds && kinds[i]) || "human" })),
  });
}

/** Move shards from the bank to a player (keeps totals exact). */
function give(s, p, tokens) {
  for (const [c, n] of Object.entries(tokens)) {
    if (c === "eon") {
      s.bank.eon -= 1;
      s.players[p].eon = true;
      continue;
    }
    if (s.bank[c] < n) throw new Error(`bank has only ${s.bank[c]} ${c}`);
    s.bank[c] -= n;
    s.players[p].tokens[c] += n;
  }
  return s;
}

/** Find a card wherever it is in the decks or display and hand it to a player as a recruit. */
function takeCard(s, id) {
  for (let li = 0; li < 3; li++) {
    const di = s.decks[li].indexOf(id);
    if (di >= 0) return s.decks[li].splice(di, 1)[0];
    const xi = s.display[li].indexOf(id);
    if (xi >= 0) {
      s.display[li][xi] = s.decks[li].length ? s.decks[li].pop() : null;
      return id;
    }
  }
  throw new Error(`card ${id} isn't in the decks or display`);
}
function recruits(s, p, ids) {
  ids.forEach((id) => s.players[p].cards.push(takeCard(s, id)));
  return s;
}
/** Cards matching a filter, e.g. cards({ color: "tide", level: 1 }). */
function cards(filter) {
  return D.CARDS.filter((c) => Object.entries(filter).every(([k, v]) => c[k] === v)).map((c) => c.id);
}
/** Put a specific card face up at display[level-1][index] (swapping, so nothing is lost). */
function place(s, level, index, id) {
  const li = level - 1;
  const old = s.display[li][index];
  if (old === id) return s;
  const j = s.display[li].indexOf(id);
  if (j >= 0) s.display[li][j] = old;
  else {
    const di = s.decks[li].indexOf(id);
    if (di < 0) throw new Error(`card ${id} isn't available at level ${level}`);
    s.decks[li].splice(di, 1);
    if (old != null) s.decks[li].unshift(old);
  }
  s.display[li][index] = id;
  return s;
}

function cardCount(s) {
  let n = 0;
  s.decks.forEach((d) => (n += d.length));
  s.display.forEach((r) => r.forEach((id) => id != null && n++));
  s.players.forEach((p) => (n += p.cards.length + p.reserved.length));
  return n;
}
function allCardIds(s) {
  const ids = [];
  s.decks.forEach((d) => ids.push(...d));
  s.display.forEach((r) => r.forEach((id) => id != null && ids.push(id)));
  s.players.forEach((p) => ids.push(...p.cards, ...p.reserved.map((r) => r.id)));
  return ids;
}
/** Total of each kind of shard across the bank and all players. */
function shardTotals(s) {
  const t = Object.assign({}, s.bank);
  s.players.forEach((p) => {
    Object.entries(p.tokens).forEach(([c, n]) => (t[c] += n));
    if (p.eon) t.eon++;
  });
  return t;
}

module.exports = { E, AI, D, TOTAL_CARDS, game, give, recruits, cards, place, takeCard, cardCount, allCardIds, shardTotals };
