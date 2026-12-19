/*
 * Shardkeepers — rules engine.
 *
 * Pure and deterministic: dispatch(state, action) returns a new state and
 * never touches its input. Randomness comes from a seeded generator kept in
 * the state, so games can be saved, undone, replayed and simulated exactly.
 * Illegal actions throw an Error with a player-friendly message.
 *
 * RULES.md is the source of truth for everything in here.
 * Works both as a browser script (window.SK.engine) and a Node module.
 */
(function (root, factory) {
  const data = typeof module === "object" && module.exports ? require("./data.js") : root.SK.data;
  const mod = factory(data);
  if (typeof module === "object" && module.exports) module.exports = mod;
  else root.SK.engine = mod;
})(typeof self !== "undefined" ? self : this, function (D) {
  "use strict";

  const { COLORS, CARDS, REALMS, SHARDS } = D;

  const SHARDS_BY_PLAYERS = { 2: 4, 3: 5, 4: 7 };
  const SEALS = 5;
  const TOKEN_LIMIT = 10;
  const MAX_RESERVED = 3;
  const WIN_POINTS = 16;
  const REALM_POINTS = 3;
  const BANNER_POINTS = 3;
  const BANNER_CRESTS = 3;
  // The first seat is called "You" by default, which reads in the second person:
  // "You take…", "Your turn", "from you". Every other name reads in the third person.
  const isYou = (name) => name === "You";
  const act = (name, third, base) => `${name} ${isYou(name) ? base : third}`;
  const owner = (name) => (isYou(name) ? "Your" : `${name}'s`);
  const object = (name) => (isYou(name) ? "you" : name);

  const DOUBLE_MIN = 4; // a pile needs this many shards before you may take 2 of it
  const DISPLAY = 4; // face-up recruits per level

  // ---------------------------------------------------------------- utils ---

  function fail(msg) {
    throw new Error(msg);
  }
  function clone(s) {
    return JSON.parse(JSON.stringify(s));
  }
  /** mulberry32: small, fast, good enough for shuffling. */
  function rand(s) {
    s.rng = (s.rng + 0x6d2b79f5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffleInPlace(s, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand(s) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function log(s, text, kind) {
    s.logSeq = (s.logSeq || 0) + 1;
    s.log.push({ seq: s.logSeq, text, kind: kind || "info", turn: s.turn, p: s.current });
    if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
  }
  function emit(s, ev) {
    s.events.push(ev);
  }
  const card = (id) => CARDS[id];
  const realmDef = (r) => REALMS[r.tile][r.side];
  const shardName = (c) => SHARDS[c].name;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // ---------------------------------------------------------------- setup ---

  /**
   * opts: { players: [{ name, kind: 'human'|'cpu', difficulty }], seed, first }
   * `first` is the index of the starting player (random if omitted).
   */
  function createGame(opts) {
    const o = opts || {};
    const players = o.players || [
      { name: "Player 1", kind: "human" },
      { name: "Player 2", kind: "cpu" },
    ];
    if (players.length < 2 || players.length > 4) fail("2 to 4 players are supported");
    const seed = o.seed != null ? o.seed >>> 0 : (Math.random() * 2 ** 32) >>> 0;
    const n = players.length;
    const s = {
      version: 1,
      seed,
      rng: seed,
      players: players.map((p, i) => ({
        name: (p.name || "").trim() || `Player ${i + 1}`,
        kind: p.kind === "cpu" ? "cpu" : "human",
        difficulty: p.difficulty || "normal",
        tokens: Object.fromEntries([...COLORS, "seal"].map((c) => [c, 0])),
        eon: false,
        cards: [],
        reserved: [],
        realms: [],
      })),
      bank: Object.fromEntries([...COLORS.map((c) => [c, SHARDS_BY_PLAYERS[n]]), ["seal", SEALS], ["eon", n]]),
      decks: [],
      display: [],
      realms: [],
      banner: null,
      first: 0,
      current: 0,
      turn: 1,
      round: 1,
      phase: "play",
      pending: null,
      finalRound: false,
      triggeredBy: null,
      passes: 0,
      result: null,
      logSeq: 0,
      log: [],
      events: [],
    };
    for (let lv = 1; lv <= 3; lv++) {
      const deck = shuffleInPlace(s, CARDS.filter((c) => c.level === lv).map((c) => c.id));
      s.decks.push(deck);
      s.display.push(Array.from({ length: DISPLAY }, () => deck.pop()));
    }
    // One realm per player, each showing a random side.
    const tiles = shuffleInPlace(s, REALMS.map((_, i) => i)).slice(0, n);
    s.realms = tiles.map((tile) => ({ tile, side: rand(s) < 0.5 ? 0 : 1, owner: null }));
    s.first = o.first != null ? o.first % n : Math.floor(rand(s) * n);
    s.current = s.first;
    log(s, `A new game begins. ${act(s.players[s.current].name, "goes", "go")} first.`, "system");
    return s;
  }

  // -------------------------------------------------------------- queries ---

  function bonuses(p) {
    const b = Object.fromEntries(COLORS.map((c) => [c, 0]));
    p.cards.forEach((id) => b[card(id).color]++);
    return b;
  }
  function crests(p) {
    return p.cards.reduce((a, id) => a + card(id).crests, 0);
  }
  /** Tokens in hand, counting the Eon Shard (it counts toward the limit of 10). */
  function tokenCount(p) {
    return Object.values(p.tokens).reduce((a, b) => a + b, 0) + (p.eon ? 1 : 0);
  }
  function points(s, pi) {
    const p = s.players[pi];
    return (
      p.cards.reduce((a, id) => a + card(id).points, 0) + p.realms.length * REALM_POINTS + (s.banner === pi ? BANNER_POINTS : 0)
    );
  }
  /** The three things you need at once to end the game. */
  function goals(s, pi) {
    const p = s.players[pi];
    const b = bonuses(p);
    return {
      points: points(s, pi),
      colors: COLORS.filter((c) => b[c] > 0).length,
      eon: p.eon,
    };
  }
  function qualifies(s, pi) {
    const g = goals(s, pi);
    return g.points >= WIN_POINTS && g.colors === COLORS.length && g.eon;
  }

  /**
   * How a player would pay for a card: their own shards first, Guild Seals
   * for the rest. Returns null if they can't afford it.
   */
  function payment(p, id) {
    const c = card(id);
    const b = bonuses(p);
    const pay = {};
    let seals = 0;
    for (const color of COLORS) {
      const need = Math.max(0, (c.cost[color] || 0) - b[color]);
      const own = Math.min(need, p.tokens[color]);
      if (own) pay[color] = own;
      seals += need - own;
    }
    if (seals > p.tokens.seal) return null;
    if (seals) pay.seal = seals;
    return pay;
  }
  /** Shards still missing to recruit a card (after bonuses, own shards and seals). */
  function shortfall(p, id) {
    const c = card(id);
    const b = bonuses(p);
    let missing = 0;
    for (const color of COLORS) missing += Math.max(0, (c.cost[color] || 0) - b[color] - p.tokens[color]);
    return Math.max(0, missing - p.tokens.seal);
  }
  /** Per color, the shards a player lacks for a card before Guild Seals are used. */
  function missing(p, id) {
    const c = card(id);
    const b = bonuses(p);
    const out = {};
    for (const color of COLORS) {
      const m = Math.max(0, (c.cost[color] || 0) - b[color] - p.tokens[color]);
      if (m) out[color] = m;
    }
    return out;
  }
  function canAfford(p, id) {
    return payment(p, id) !== null;
  }
  function meetsRealm(p, r) {
    const b = bonuses(p);
    const needs = realmDef(r).needs;
    return Object.keys(needs).every((c) => b[c] >= needs[c]);
  }
  function availableColors(s) {
    return COLORS.filter((c) => s.bank[c] > 0);
  }

  /** Check a take without applying it. Returns an error message, or null if legal. */
  function takeError(s, colors) {
    if (!Array.isArray(colors) || !colors.length) return "Choose the shards to take";
    if (colors.some((c) => !COLORS.includes(c))) return "Guild Seals and Eon Shards can't be taken that way";
    const distinct = new Set(colors).size;
    if (colors.length === 2 && distinct === 1) {
      return s.bank[colors[0]] >= DOUBLE_MIN
        ? null
        : `You can take 2 ${shardName(colors[0])} only when at least ${DOUBLE_MIN} are left`;
    }
    if (distinct !== colors.length) return "Take 3 different shards, or 2 of the same";
    if (colors.length > 3) return "You can take at most 3 shards";
    if (colors.some((c) => s.bank[c] < 1)) return "That pile is empty";
    const avail = availableColors(s).length;
    if (colors.length < 3 && avail >= 3) return "Take 3 different shards, or 2 of the same";
    return null;
  }

  /** Every legal action for the player to move (play phase only). */
  function legalMoves(s) {
    if (s.phase !== "play") return [];
    const p = s.players[s.current];
    const moves = [];
    const avail = availableColors(s);
    const size = Math.min(3, avail.length);
    const combos = (from, k, start, acc) => {
      if (acc.length === k) return moves.push({ type: "take", colors: acc.slice() });
      for (let i = start; i < from.length; i++) combos(from, k, i + 1, acc.concat(from[i]));
    };
    if (size === 3) combos(avail, 3, 0, []);
    else for (let k = size; k >= 1; k--) combos(avail, k, 0, []);
    COLORS.forEach((c) => {
      if (s.bank[c] >= DOUBLE_MIN) moves.push({ type: "take", colors: [c, c] });
    });
    s.display.forEach((row, li) =>
      row.forEach((id, index) => {
        if (id == null) return;
        if (canAfford(p, id)) moves.push({ type: "recruit", level: li + 1, index });
        if (p.reserved.length < MAX_RESERVED) moves.push({ type: "reserve", level: li + 1, index });
      }),
    );
    if (p.reserved.length < MAX_RESERVED)
      s.decks.forEach((d, li) => {
        if (d.length) moves.push({ type: "reserve", level: li + 1, deck: true });
      });
    p.reserved.forEach((r, i) => {
      if (canAfford(p, r.id)) moves.push({ type: "recruit", reserve: i });
    });
    return moves.length ? moves : [{ type: "pass" }];
  }

  // ------------------------------------------------------------- dispatch ---

  /**
   * Actions:
   *  { type: 'take', colors: ['tide','ember','light'] }   3 different, or 2 the same
   *  { type: 'reserve', level, index }                    a face-up recruit
   *  { type: 'reserve', level, deck: true }               the top card of a deck, unseen
   *  { type: 'recruit', level, index }                    a face-up recruit
   *  { type: 'recruit', reserve: i }                      one of your reserved recruits
   *  { type: 'discard', tokens: { tide: 1, seal: 1 } }    back down to 10 shards
   *  { type: 'claim', realm: i }                          pick which realm joins you
   *  { type: 'pass' }                                     only when nothing else is legal
   */
  function dispatch(state, action) {
    if (!action || typeof action.type !== "string") fail("Unknown action");
    if (state.phase === "over") fail("The game is over");
    const s = clone(state);
    s.events = [];
    switch (action.type) {
      case "take":
        doTake(s, action);
        break;
      case "reserve":
        doReserve(s, action);
        break;
      case "recruit":
        doRecruit(s, action);
        break;
      case "pass":
        doPass(s);
        break;
      case "discard":
        doDiscard(s, action);
        break;
      case "claim":
        doClaim(s, action);
        break;
      default:
        fail(`Unknown action "${action.type}"`);
    }
    return s;
  }

  function needPlay(s) {
    if (s.phase === "discard") fail("First put back shards until you hold 10");
    if (s.phase === "realm") fail("First choose which realm joins you");
    if (s.phase !== "play") fail("You can't do that now");
  }

  function doTake(s, a) {
    needPlay(s);
    const err = takeError(s, a.colors);
    if (err) fail(err);
    const p = s.players[s.current];
    a.colors.forEach((c) => {
      s.bank[c]--;
      p.tokens[c]++;
    });
    const counts = {};
    a.colors.forEach((c) => (counts[c] = (counts[c] || 0) + 1));
    const text = Object.entries(counts)
      .map(([c, n]) => `${n} ${shardName(c)}`)
      .join(", ");
    log(s, `${act(p.name, "takes", "take")} ${text}.`, "take");
    emit(s, { type: "take", p: s.current, colors: a.colors.slice() });
    s.passes = 0;
    afterAction(s);
  }

  function doReserve(s, a) {
    needPlay(s);
    const p = s.players[s.current];
    if (p.reserved.length >= MAX_RESERVED) fail(`You can hold at most ${MAX_RESERVED} reserved recruits`);
    const li = a.level - 1;
    if (!(li >= 0 && li < 3)) fail("No such level");
    let id;
    if (a.deck) {
      if (!s.decks[li].length) fail("That deck is empty");
      id = s.decks[li].pop();
    } else {
      id = s.display[li][a.index];
      if (id == null) fail("There's no recruit there");
      s.display[li][a.index] = s.decks[li].length ? s.decks[li].pop() : null;
    }
    p.reserved.push({ id, hidden: !!a.deck });
    let seal = false;
    if (s.bank.seal > 0) {
      s.bank.seal--;
      p.tokens.seal++;
      seal = true;
    }
    const what = a.deck ? `an unseen level ${a.level} recruit` : card(id).name;
    log(s, `${act(p.name, "reserves", "reserve")} ${what}${seal ? ` and ${isYou(p.name) ? "take" : "takes"} a Guild Seal` : ""}.`, "reserve");
    emit(s, { type: "reserve", p: s.current, id, level: a.level, index: a.index, deck: !!a.deck, seal });
    s.passes = 0;
    afterAction(s);
  }

  function doRecruit(s, a) {
    needPlay(s);
    const p = s.players[s.current];
    let id;
    let from;
    if (a.reserve != null) {
      const r = p.reserved[a.reserve];
      if (!r) fail("You haven't reserved that recruit");
      id = r.id;
      from = "reserve";
    } else {
      const li = a.level - 1;
      if (!(li >= 0 && li < 3)) fail("No such level");
      id = s.display[li][a.index];
      if (id == null) fail("There's no recruit there");
      from = "display";
    }
    const pay = payment(p, id);
    if (!pay) fail(`You can't afford ${card(id).name} yet`);
    Object.entries(pay).forEach(([c, n]) => {
      p.tokens[c] -= n;
      s.bank[c] += n;
    });
    if (from === "reserve") p.reserved.splice(a.reserve, 1);
    else {
      const li = a.level - 1;
      s.display[li][a.index] = s.decks[li].length ? s.decks[li].pop() : null;
    }
    p.cards.push(id);
    const c = card(id);
    const paid = Object.values(pay).reduce((x, y) => x + y, 0);
    log(
      s,
      `${act(p.name, "recruits", "recruit")} ${c.name}${c.points ? ` (+${c.points})` : ""}${paid ? `, paying ${plural(paid, "shard")}` : " for free"}.`,
      "recruit",
    );
    emit(s, { type: "recruit", p: s.current, id, from, level: a.level, index: a.index, reserve: a.reserve, pay });
    if (c.level === 3 && !p.eon && s.bank.eon > 0) {
      s.bank.eon--;
      p.eon = true;
      log(s, `${act(p.name, "gains", "gain")} the Eon Shard.`, "eon");
      emit(s, { type: "eon", p: s.current });
    }
    checkBanner(s);
    s.passes = 0;
    afterAction(s);
  }

  function doPass(s) {
    needPlay(s);
    if (legalMoves(s)[0].type !== "pass") fail("You can only pass when there's nothing else you can do");
    const p = s.players[s.current];
    log(s, `${act(p.name, "can't do anything and passes", "can't do anything and pass")}.`, "pass");
    emit(s, { type: "pass", p: s.current });
    s.passes++;
    afterAction(s);
  }

  function doDiscard(s, a) {
    if (s.phase !== "discard") fail("You don't need to put any shards back");
    const p = s.players[s.current];
    const t = a.tokens || {};
    let total = 0;
    for (const [c, n] of Object.entries(t)) {
      if (!(c in p.tokens)) fail("The Eon Shard can't be put back");
      if (!(Number.isInteger(n) && n >= 0)) fail("Bad amount");
      if (n > p.tokens[c]) fail(`You don't have ${n} ${shardName(c)}`);
      total += n;
    }
    if (total !== s.pending.discard) fail(`Put back exactly ${plural(s.pending.discard, "shard")}`);
    Object.entries(t).forEach(([c, n]) => {
      p.tokens[c] -= n;
      s.bank[c] += n;
    });
    const text = Object.entries(t)
      .filter(([, n]) => n)
      .map(([c, n]) => `${n} ${shardName(c)}`)
      .join(", ");
    log(s, `${act(p.name, "puts", "put")} back ${text} to keep 10.`, "discard");
    emit(s, { type: "discard", p: s.current, tokens: t });
    s.phase = "play";
    s.pending = null;
    endOfTurn(s);
  }

  function doClaim(s, a) {
    if (s.phase !== "realm") fail("There's no realm to choose");
    if (!s.pending.realms.includes(a.realm)) fail("That realm isn't available to you");
    s.phase = "play";
    s.pending = null;
    claimRealm(s, a.realm);
    finishTurn(s);
  }

  // ------------------------------------------------------------ turn flow ---

  function afterAction(s) {
    const p = s.players[s.current];
    const over = tokenCount(p) - TOKEN_LIMIT;
    if (over > 0) {
      s.phase = "discard";
      s.pending = { discard: over };
      return;
    }
    endOfTurn(s);
  }

  /** The Vanguard Banner: first to 3 crests, then whoever has strictly more. */
  function checkBanner(s) {
    const me = s.current;
    const mine = crests(s.players[me]);
    if (s.banner === me || mine < BANNER_CRESTS) return;
    if (s.banner == null || mine > crests(s.players[s.banner])) {
      const from = s.banner;
      s.banner = me;
      log(
        s,
        from == null
          ? `${act(s.players[me].name, "raises", "raise")} the Vanguard Banner (+${BANNER_POINTS}).`
          : `${act(s.players[me].name, "takes", "take")} the Vanguard Banner from ${object(s.players[from].name)}.`,
        "banner",
      );
      emit(s, { type: "banner", p: me, from });
    }
  }

  function endOfTurn(s) {
    const p = s.players[s.current];
    const open = s.realms.map((r, i) => i).filter((i) => s.realms[i].owner == null && meetsRealm(p, s.realms[i]));
    if (open.length > 1) {
      s.phase = "realm";
      s.pending = { realms: open };
      return;
    }
    if (open.length === 1) claimRealm(s, open[0]);
    finishTurn(s);
  }

  function claimRealm(s, i) {
    const r = s.realms[i];
    r.owner = s.current;
    s.players[s.current].realms.push(i);
    log(s, `${realmDef(r).name} joins ${object(s.players[s.current].name)} (+${REALM_POINTS}).`, "realm");
    emit(s, { type: "realm", p: s.current, realm: i });
  }

  function finishTurn(s) {
    const n = s.players.length;
    if (!s.finalRound && qualifies(s, s.current)) {
      s.finalRound = true;
      s.triggeredBy = s.current;
      log(s, `${act(s.players[s.current].name, "has", "have")} everything needed to win! The round is finished so everyone gets the same number of turns.`, "final");
      emit(s, { type: "final", p: s.current });
    }
    s.current = (s.current + 1) % n;
    s.turn++;
    if (s.current === s.first) {
      if (s.finalRound) {
        const winners = rank(s).filter((r) => r.qualified);
        if (winners.length) return endGame(s, "goal");
        // Whoever triggered the end lost it again (say, the Vanguard Banner moved).
        s.finalRound = false;
        s.triggeredBy = null;
        log(s, "Nobody meets all three goals any more, so the game goes on.", "system");
      }
      s.round++;
    }
    // Everyone passed in a row: nobody can ever move again.
    if (s.passes >= n) return endGame(s, "stuck");
    emit(s, { type: "turn", p: s.current });
  }

  /**
   * Standings, best first. Among players who meet all three goals: most
   * points, then the Vanguard Banner, then fewest recruits. Players who don't
   * qualify come after, by points.
   */
  function rank(s) {
    const rows = s.players.map((p, i) => ({
      p: i,
      qualified: qualifies(s, i),
      points: points(s, i),
      banner: s.banner === i,
      cards: p.cards.length,
    }));
    rows.sort(
      (a, b) =>
        b.qualified - a.qualified || b.points - a.points || b.banner - a.banner || a.cards - b.cards,
    );
    return rows;
  }

  function endGame(s, reason) {
    const rows = rank(s);
    const top = rows[0];
    const tied = (r) =>
      r.qualified === top.qualified && r.points === top.points && r.banner === top.banner && r.cards === top.cards;
    const winners = rows.filter((r, i) => (reason === "goal" ? r.qualified : true) && tied(r)).map((r) => r.p);
    let why = "";
    const rivals = rows.filter((r) => r.qualified === top.qualified && r.points === top.points);
    if (rivals.length > 1) {
      if (winners.length > 1) why = "tied on everything and share the victory";
      else if (top.banner && rivals.some((r) => !r.banner)) why = "tied on points; the Vanguard Banner breaks the tie";
      else why = "tied on points; fewer recruits breaks the tie";
    }
    s.phase = "over";
    s.pending = null;
    s.result = { winners, reason, why, standings: rows };
    const names = winners.map((w) => s.players[w].name).join(" and ");
    log(
      s,
      reason === "stuck"
        ? `Nobody can move. ${winners.length > 1 ? `${names} share` : act(names, "takes", "take")} the game on points.`
        : `${winners.length > 1 ? `${names} share the victory` : act(names, "wins", "win")} with ${top.points} points!`,
      "win",
    );
    emit(s, { type: "over", winners });
  }

  function whoseDecision(s) {
    return s.phase === "over" ? null : s.current;
  }

  return {
    act,
    owner,
    COLORS,
    CARDS,
    REALMS,
    SHARDS,
    SHARDS_BY_PLAYERS,
    SEALS,
    TOKEN_LIMIT,
    MAX_RESERVED,
    WIN_POINTS,
    REALM_POINTS,
    BANNER_POINTS,
    BANNER_CRESTS,
    DOUBLE_MIN,
    createGame,
    dispatch,
    legalMoves,
    takeError,
    availableColors,
    bonuses,
    crests,
    tokenCount,
    points,
    goals,
    qualifies,
    payment,
    shortfall,
    missing,
    canAfford,
    meetsRealm,
    realmDef,
    rank,
    whoseDecision,
    card,
    clone,
    rand,
  };
});
