/*
 * Shardkeepers — computer players.
 *
 * One-step look-ahead: every legal move is tried on a copy of the state and
 * the result is scored by `evaluate`. Hard players also weigh what the next
 * player could grab afterwards; Easy players pick loosely among good moves.
 * Hidden information stays hidden: a blind reserve is judged before the card
 * is seen, and nobody peeks at other players' unseen reserves.
 *
 * Works both as a browser script (window.SK.ai) and a Node module.
 */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const E = node ? require("./engine.js") : root.SK.engine;
  const mod = factory(E);
  if (node) module.exports = mod;
  else root.SK.ai = mod;
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  const { COLORS } = E;

  const WEIGHTS = { point: 12, color: 6, eon: 14, card: 8, shard: 1, seal: 1.5, crowd: 1.5, reserve: 2.5, target: 0.6 };

  /** How much a player wants a given recruit, ignoring its price. */
  function cardWorth(s, pi, id, b) {
    const c = E.card(id);
    const p = s.players[pi];
    let v = c.points * 10 + 3; // every recruit is a permanent discount
    if (!b[c.color]) v += 9; // a colour you still need to win
    if (c.level === 3 && !p.eon) v += 14; // brings the Eon Shard
    if (c.crests) v += c.crests * (s.banner === pi ? 1 : 3);
    // Progress toward an open realm you're already close to.
    s.realms.forEach((r) => {
      if (r.owner != null) return;
      const need = E.realmDef(r).needs[c.color];
      if (need && b[c.color] < need) {
        const gap = Object.entries(E.realmDef(r).needs).reduce((a, [col, n]) => a + Math.max(0, n - b[col]), 0);
        v += gap <= 3 ? 8 : gap <= 6 ? 3 : 1;
      }
    });
    return v;
  }

  /** Score a position from one player's point of view. */
  function evaluate(s, pi, opts) {
    const o = opts || {};
    const p = s.players[pi];
    if (s.phase === "over") return s.result.winners.includes(pi) ? 1e6 : -1e6;
    const g = E.goals(s, pi);
    if (E.qualifies(s, pi)) return 1e5 + g.points * 100;
    const b = E.bonuses(p);
    const W = o.weights || WEIGHTS;
    let v = g.points * W.point + g.colors * W.color + (g.eon ? W.eon : 0);
    // Recruits are permanent discounts: worth far more than loose shards.
    const n = p.cards.length;
    v += Math.min(n, 12) * W.card + Math.max(0, n - 12) * (W.card / 3);
    const held = E.tokenCount(p);
    v += COLORS.reduce((a, c) => a + Math.min(p.tokens[c], 4), 0) * W.shard + (p.tokens.seal || 0) * W.seal;
    if (held > 8) v -= (held - 8) * W.crowd; // a full hand stalls you
    v -= p.reserved.length * W.reserve;

    // Targets: face-up recruits, plus your own reserves (only you can buy those).
    const targets = [];
    s.display.forEach((row) => row.forEach((id) => id != null && targets.push({ id, mine: false })));
    p.reserved.forEach((r, i) => {
      if (o.ignoreReserve === i) return;
      targets.push({ id: r.id, mine: true });
    });
    const scored = targets
      .map((t) => cardWorth(s, pi, t.id, b) * (t.mine ? 1.2 : 1) / Math.pow(1 + E.shortfall(p, t.id), 2))
      .sort((x, y) => y - x);
    v += ((scored[0] || 0) + (scored[1] || 0) * 0.5 + (scored[2] || 0) * 0.25) * W.target;
    return v;
  }

  /** What the next player could do with this position on their own turn. */
  function threat(s, pi) {
    const opp = s.current;
    if (opp === pi || s.phase !== "play") return 0;
    const q = s.players[opp];
    const b = E.bonuses(q);
    let best = 0;
    const consider = (id) => {
      if (!E.canAfford(q, id)) return;
      const c = E.card(id);
      let v = c.points * 10 + (c.level === 3 && !q.eon ? 10 : 0) + (!b[c.color] ? 4 : 0);
      // Recruiting this would let them trigger the end of the game.
      const pts = E.points(s, opp) + c.points;
      const colors = COLORS.filter((col) => b[col] || col === c.color).length;
      if (pts >= E.WIN_POINTS && colors === 5 && (q.eon || c.level === 3)) v += 200;
      best = Math.max(best, v);
    };
    s.display.forEach((row) => row.forEach((id) => id != null && consider(id)));
    q.reserved.forEach((r) => !r.hidden && consider(r.id));
    return best;
  }

  /** Which shards to put back when over the limit: the ones you need least. */
  function chooseDiscard(s) {
    const p = s.players[s.current];
    const b = E.bonuses(p);
    const need = Object.fromEntries(COLORS.map((c) => [c, 0]));
    // Weight colours by how much the best few targets still need them.
    const targets = [];
    s.display.forEach((row) => row.forEach((id) => id != null && targets.push(id)));
    p.reserved.forEach((r) => targets.push(r.id));
    targets
      .map((id) => ({ id, w: cardWorth(s, s.current, id, b) / (1 + E.shortfall(p, id)) }))
      .sort((x, y) => y.w - x.w)
      .slice(0, 4)
      .forEach(({ id, w }) => {
        const cost = E.card(id).cost;
        COLORS.forEach((c) => (need[c] += Math.max(0, (cost[c] || 0) - b[c]) * w));
      });
    const tokens = {};
    const left = Object.assign({}, p.tokens);
    for (let i = 0; i < s.pending.discard; i++) {
      // Spare shards beyond what's needed go first; seals last.
      let pick = null;
      let low = Infinity;
      COLORS.forEach((c) => {
        if (left[c] < 1) return;
        const score = need[c] / left[c];
        if (score < low) {
          low = score;
          pick = c;
        }
      });
      if (!pick) pick = "seal";
      left[pick]--;
      tokens[pick] = (tokens[pick] || 0) + 1;
    }
    return { type: "discard", tokens };
  }

  function chooseRealm(s) {
    // All realms are worth the same; take the one another player is closest to.
    const others = s.players.map((_, i) => i).filter((i) => i !== s.current);
    let best = s.pending.realms[0];
    let close = Infinity;
    s.pending.realms.forEach((ri) => {
      const needs = E.realmDef(s.realms[ri]).needs;
      others.forEach((o) => {
        const b = E.bonuses(s.players[o]);
        const gap = Object.entries(needs).reduce((a, [c, n]) => a + Math.max(0, n - b[c]), 0);
        if (gap < close) {
          close = gap;
          best = ri;
        }
      });
    });
    return { type: "claim", realm: best };
  }

  /** Apply a move and settle any follow-up choices the same player must make. */
  function settle(s, action) {
    let next = E.dispatch(s, action);
    const me = s.current;
    let guard = 0;
    while (next.phase !== "over" && next.current === me && next.phase !== "play" && guard++ < 4) {
      next = E.dispatch(next, next.phase === "discard" ? chooseDiscard(next) : chooseRealm(next));
    }
    return next;
  }

  /** Hard players think a move ahead: the best follow-up on their own next turn. */
  function plan(next, me) {
    if (next.phase === "over" || E.qualifies(next, me)) return evaluate(next, me);
    const t = E.clone(next);
    t.current = me;
    t.phase = "play";
    t.pending = null;
    let best = -Infinity;
    for (const a of E.legalMoves(t)) {
      if (a.type === "reserve" && a.deck) continue;
      const v = evaluate(settle(t, a), me);
      if (v > best) best = v;
    }
    return best === -Infinity ? evaluate(next, me) : best;
  }

  /** Score every legal move for the player to move. Returns [{ action, score }] best first. */
  function rankMoves(s, difficulty) {
    const me = s.current;
    const diff = difficulty || s.players[me].difficulty || "normal";
    const base = evaluate(s, me);
    const out = E.legalMoves(s).map((action) => {
      const next = settle(s, action);
      let score;
      if (action.type === "reserve" && action.deck) {
        // A blind reserve: judge it without seeing the card.
        const p = s.players[me];
        score = evaluate(next, me, { ignoreReserve: next.players[me].reserved.length - 1 });
        score += action.level === 3 && !p.eon ? 2.5 : action.level === 2 ? 1 : 0;
      } else score = evaluate(next, me);
      if (diff === "hard") {
        score = score * 0.5 + plan(next, me) * 0.5;
        score -= threat(next, me) * 0.45;
      }
      if (action.type === "pass") score = base - 1;
      return { action, score };
    });
    return out.sort((a, b) => b.score - a.score);
  }

  /** The move a computer player makes, or the hint shown to a human. */
  function chooseAction(s, opts) {
    const o = opts || {};
    if (s.phase === "discard") return chooseDiscard(s);
    if (s.phase === "realm") return chooseRealm(s);
    const me = s.current;
    const diff = o.difficulty || s.players[me].difficulty || "normal";
    const ranked = rankMoves(s, diff);
    if (diff === "easy" && ranked.length > 1) {
      // Always grab a win, otherwise pick loosely among the better half.
      if (ranked[0].score >= 1e5) return ranked[0].action;
      const pool = ranked.slice(0, Math.max(2, Math.ceil(ranked.length / 2)));
      const r = o.random ? o.random() : Math.random();
      return pool[Math.floor(r * pool.length)].action;
    }
    return ranked[0].action;
  }

  return { WEIGHTS, chooseAction, rankMoves, evaluate, threat, chooseDiscard, chooseRealm, cardWorth };
});
