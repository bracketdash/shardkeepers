/*
 * Interface tests: loads index.html in jsdom and plays through the real DOM.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { E, D, give, recruits, cards, place } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = ["js/data.js", "js/engine.js", "js/ai.js", "js/sound.js", "js/ui.js"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(storage) {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/<script src=[^>]+><\/script>/g, "");
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.localStorage.setItem("sk_speed", "2"); // instant computer turns
  window.localStorage.setItem("sk_muted", "1");
  Object.entries(storage || {}).forEach(([k, v]) => window.localStorage.setItem(k, v));
  SCRIPTS.forEach((f) => window.eval(fs.readFileSync(path.join(ROOT, f), "utf8")));
  return window;
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(15);
  }
  return false;
}
const key = (window, k, opts) => window.document.dispatchEvent(new window.KeyboardEvent("keydown", Object.assign({ key: k }, opts)));
const visible = (el) => el && !el.closest(".hidden");

/** A two-player game, human (P1) to move, with optional tweaks to the state. */
function loaded(window, tweak, opts) {
  const o = opts || {};
  const s = E.createGame({
    seed: o.seed || 7,
    first: 0,
    players: [
      { name: "Me", kind: "human" },
      { name: o.p2 || "Bot", kind: o.p2kind || "cpu", difficulty: "normal" },
    ],
  });
  if (tweak) tweak(s);
  window.SK.app.load(s);
  return window.SK.app;
}

/** One human decision through the DOM, guided by the hint button. */
function humanStep(window) {
  const $ = (q) => window.document.querySelector(q);
  const app = window.SK.app;
  if (!$("#modal").classList.contains("hidden")) {
    if ($('[data-act="pb-auto"]')) {
      $('[data-act="pb-auto"]').click();
      $('[data-act="pb-ok"]').click();
      return true;
    }
    if ($("[data-realm]")) {
      $("[data-realm]").click();
      return true;
    }
    return false;
  }
  if (!app.canAct()) return false;
  if (app.state.phase !== "play") {
    $('[data-act="reopen"]').click();
    return true;
  }
  $("#btn-hint").click();
  const hint = app.ui.hint;
  assert.ok(hint, "a move is suggested");
  const btn = $(`#action [data-act="${hint.type}"]`);
  assert.ok(btn && !btn.disabled, `the ${hint.type} button is ready`);
  btn.click();
  return true;
}

test("menu → setup → a whole game through the DOM → results → play again", { timeout: 180000 }, async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  assert.ok(visible($("#screen-setup")), "starts on the menu");
  assert.equal(window.document.querySelectorAll(".seat").length, 2);
  assert.match($("#record").textContent, /No games/);

  // Three players: switch the third seat to the computer on Easy.
  $('#player-count [data-n="3"]').click();
  assert.equal(window.document.querySelectorAll(".seat").length, 3);
  const diff = $('.seat-diff[data-i="2"]');
  diff.value = "easy";
  diff.dispatchEvent(new window.Event("change", { bubbles: true }));
  $('#first-player [data-first="0"]').click();
  $("#btn-start").click();

  const app = window.SK.app;
  assert.ok(visible($("#screen-game")));
  assert.equal(app.state.players.length, 3);
  assert.equal(app.state.players[2].difficulty, "easy");
  assert.equal(app.state.current, 0, "you chose to go first");
  assert.equal(window.document.querySelectorAll("#rows .card").length, 15, "3 decks + 12 recruits");
  assert.equal(window.document.querySelectorAll("#honors .honor").length, 4, "banner + 3 realms");
  assert.equal(window.document.querySelectorAll("#opponents .opp").length, 2);
  assert.equal(window.document.querySelectorAll("#bank .vault").length, 7);

  let steps = 0;
  while (app.state.phase !== "over" && steps < 400) {
    if (humanStep(window)) steps++;
    else await sleep(10);
    await sleep(1);
  }
  assert.equal(app.state.phase, "over", "the game finishes");
  assert.ok(await until(() => !$("#modal").classList.contains("hidden") && $("#victory-title")), "results appear");
  assert.match($("#victory-title").textContent, /wins|share/);
  assert.equal(window.document.querySelectorAll(".standings tbody tr").length, 3);
  const rec = JSON.parse(window.localStorage.getItem("sk_record"));
  assert.equal(rec.played, 1);

  // See the table, then play again from the action panel.
  $('[data-act="view-board"]').click();
  assert.ok($("#modal").classList.contains("hidden"));
  assert.match($("#action").textContent, /Game over/);
  $('#action [data-act="rematch"]').click();
  assert.equal(app.state.phase, "play");
  assert.equal(app.state.round, 1);
});

test("picking shards: 3 different, 2 of a kind, limits and keys", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  const vault = (c) => $(`.vault[data-color="${c}"]`);

  vault("tide").click();
  vault("tide").click(); // twice: 2 of a kind
  assert.deepEqual([...app.ui.sel], ["tide", "tide"]);
  assert.match($("#action").textContent, /Take 2 shards/);
  vault("ember").click(); // splits into two different
  assert.deepEqual([...app.ui.sel], ["tide", "ember"]);
  assert.match($("#action").textContent, /3 different/, "2 different isn't allowed while 3 colours are left");
  assert.ok($('#action [data-act="take"]').disabled);
  vault("light").click();
  vault("heart").click(); // a fourth is refused
  assert.deepEqual([...app.ui.sel], ["tide", "ember", "light"]);
  assert.match($("#toasts").textContent, /at most 3/);
  key(window, "Escape");
  assert.deepEqual([...app.ui.sel], []);

  // Keys 1-5 pick in vault order; Enter takes.
  key(window, "1");
  key(window, "3");
  key(window, "5");
  assert.deepEqual([...app.ui.sel], ["tide", "shadow", "light"]);
  key(window, "Enter");
  const p = app.state.players[0];
  assert.deepEqual([p.tokens.tide, p.tokens.shadow, p.tokens.light], [1, 1, 1]);
  assert.equal(app.state.current, 1);
});

test("a pile of 3 can't give 2 of a kind", () => {
  const window = boot();
  const app = loaded(window, (s) => (s.bank.heart = 3));
  const v = () => window.document.querySelector('.vault[data-color="heart"]');
  v().click();
  v().click(); // deselects instead of doubling
  assert.deepEqual([...app.ui.sel], []);
});

test("recruit and reserve from the action panel", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => give(s, 0, E.card(s.display[0][2]).cost));
  const target = app.state.display[0][2];
  // The affordable card glows; clicking it shows what you'd pay.
  const el = $('[data-level="1"][data-index="2"]');
  assert.ok(el.classList.contains("afford"));
  el.click();
  assert.match($("#action").textContent, /You'd pay/);
  assert.match($("#action").textContent, new RegExp(E.card(target).name));
  $('#action [data-act="recruit"]').click();
  assert.ok(app.state.players[0].cards.includes(target));

  // Something you can't afford: Recruit is disabled and says what's missing.
  const w2 = boot();
  const app2 = loaded(w2);
  w2.document.querySelector('[data-level="3"][data-index="0"]').click();
  assert.ok(w2.document.querySelector('#action [data-act="recruit"]').disabled);
  assert.match(w2.document.querySelector("#action").textContent, /short\. You still need/);
  w2.document.querySelector('#action [data-act="reserve"]').click();
  assert.equal(app2.state.players[0].reserved.length, 1);
  assert.equal(app2.state.players[0].tokens.seal, 1);
  assert.equal(w2.document.querySelectorAll("#me .reserve-cards .card:not(.slot)").length, 1);
});

test("a face-down reserve is hidden from the other player and shown to its owner", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, null, { p2: "Friend", p2kind: "human" });
  $('#rows [data-deck="3"]').click();
  assert.match($("#action").textContent, /without looking/);
  $('#action [data-act="reserve"]').click();
  const id = app.state.players[0].reserved[0].id;
  // Now it's Friend's turn: Me is an opponent, and the card is face down.
  assert.equal(app.viewer(), 1);
  assert.ok($("#opponents .mini-card.back"), "face down for Friend");
  assert.doesNotMatch($("#opponents").innerHTML, new RegExp(E.card(id).name));
  $('.vault[data-color="tide"]').click();
  $('.vault[data-color="ember"]').click();
  $('.vault[data-color="shadow"]').click();
  $('#action [data-act="take"]').click();
  // Back to Me: my own area shows it face up, marked secret.
  assert.equal(app.viewer(), 0);
  assert.ok($("#me .card.secret"));
  assert.match($("#me").innerHTML, new RegExp(E.card(id).name));
});

test("too many shards: the put-back window", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => give(s, 0, { tide: 2, ember: 2, shadow: 2, heart: 2, light: 1 }));
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.phase, "discard");
  assert.ok(!$("#modal").classList.contains("hidden"));
  assert.match($("#modal-card").textContent, /Choose 2 shards/);
  const ok = $('[data-act="pb-ok"]');
  assert.ok(ok.disabled);
  // Esc doesn't dodge it.
  key(window, "Escape");
  assert.ok(!$("#modal").classList.contains("hidden"));
  $('.pb-row[data-c="tide"] .plus').click();
  $('.pb-row[data-c="tide"] .plus').click();
  assert.ok($('.pb-row[data-c="tide"] .plus').disabled, "can't put back more than needed");
  assert.ok(!ok.disabled);
  ok.click();
  assert.equal(app.state.players[0].tokens.tide, 1, "had 3, put back 2");
  assert.equal(E.tokenCount(app.state.players[0]), 10);
  assert.equal(app.state.current, 1);
});

test("two realms at once: choose one", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => {
    s.realms = [
      { tile: 0, side: 0, owner: null },
      { tile: 1, side: 1, owner: null },
    ];
    const want = { tide: 4, ember: 3, light: 4 };
    for (const [c, n] of Object.entries(want)) recruits(s, 0, cards({ color: c, level: 1 }).filter((id) => s.decks[0].includes(id)).slice(0, n));
  });
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.phase, "realm");
  const btns = window.document.querySelectorAll("[data-realm]");
  assert.equal(btns.length, 2);
  btns[1].click();
  assert.equal(app.state.realms[1].owner, 0);
  assert.equal(app.state.realms[0].owner, null);
  assert.match($("#honors").textContent, /Lantern Bazaar.*Me/s);
});

test("undo, redo and the saved game", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, null, { p2: "Friend", p2kind: "human" });
  assert.ok($("#btn-undo").disabled);
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.current, 1);
  key(window, "z", { ctrlKey: true });
  assert.equal(app.state.current, 0);
  assert.equal(app.state.players[0].tokens.tide, 0);
  key(window, "y", { ctrlKey: true });
  assert.equal(app.state.players[0].tokens.tide, 1);

  // A new page with the same storage offers to continue.
  const saved = window.localStorage.getItem("sk_save");
  const w2 = boot({ sk_save: saved });
  assert.ok(!w2.document.querySelector("#continue-box").classList.contains("hidden"));
  w2.document.querySelector("#btn-continue").click();
  assert.equal(w2.SK.app.state.players[0].tokens.tide, 1);
  assert.equal(w2.SK.app.state.current, 1);
});

test("computer turns run on their own and say what they did", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.match($("#action").textContent, /thinking/);
  assert.ok(await until(() => app.state.current === 0), "the computer moved");
  assert.ok($("#toasts").textContent.includes("Bot"), "a toast describes the move");
  assert.match($("#log-list").textContent, /Bot (takes|reserves|recruits)/);
});

test("help, log and hint", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  key(window, "?");
  assert.match($("#modal-card").textContent, /How to play/);
  assert.match($("#modal-card").textContent, /16 points/);
  key(window, "Escape");
  assert.ok($("#modal").classList.contains("hidden"));
  key(window, "l");
  assert.ok($("#log").classList.contains("open"));
  key(window, "l");
  assert.ok(!$("#log").classList.contains("open"));
  key(window, "h");
  assert.ok(app.ui.hint);
  assert.match($("#action").textContent, /Suggested move/);
});

test("the final round is announced in the top bar", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  loaded(window, (s) => {
    s.finalRound = true;
    s.triggeredBy = 1;
  });
  assert.ok(!$("#final-flag").classList.contains("hidden"));
  assert.match($("#final-flag").textContent, /Final round: Bot/);
});
