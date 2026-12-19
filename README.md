# Shardkeepers

Gather shards, recruit heroes and win over the realms. Shardkeepers is a card game of building up for 2 to 4 players. Play against the computer (Easy, Normal or Hard), against friends on the same screen, or watch computer players battle it out.

Live: https://bracketdash.github.io/shardkeepers/

**To play, open `index.html` in any modern browser.** You don't need a server, an install or an internet connection. Everything is plain HTML, CSS and JavaScript with no dependencies.

## The rules in one minute

Win by being first to meet all three goals: **16 points**, **a recruit of every color**, and **the Eon Shard** (it comes with your first level 3 recruit).

On your turn, do one thing:

- **Take 3 shards** of different colors, or **2 of one color** if at least 4 are left.
- **Reserve** a face-up recruit, or the top card of a deck unseen, and take a wild **Guild Seal**. You can hold 3.
- **Recruit** a hero by paying their cost. Each recruit is a permanent discount of one shard of its color.

You can hold 10 shards at the end of your turn. **Realms** (3 points) join you when your recruits meet their needs. The **Vanguard Banner** (3 points) goes to the first player with 3 crests, and moves to anyone who gets more. When someone meets all three goals, the round is finished so everyone has had the same number of turns.

The full rules, with every tie-break, are in [RULES.md](RULES.md) and in the game's **How to play** window.

## Features

- 2 to 4 players: any mix of humans and computers
- Three computer levels: Hard plans a move ahead and watches what you could grab
- A **Suggest a move** button (H) that shows what the Hard computer would do
- Affordable recruits glow; any recruit tells you what you'd pay or what's missing
- Undo and redo, and auto-save with Continue on the title screen
- Face-down reserves stay hidden from the other players
- Game log, toasts for every computer move, end-of-game standings
- Synthesized sound effects, keyboard controls, screen-reader labels, color shapes on every shard, reduced-motion support
- Built on the shared [Hatch Games design system](https://github.com/bracketdash/hatch-games-design): the same title screen, setup, top bar, menu, settings and windows as Michael's other games
- Desktop first, and works on a phone

## Controls

| Key | Action |
| --- | --- |
| `1`–`5` | Pick shards from the vault (press twice for 2 of one color) |
| `Enter` | Take the picked shards, or recruit the selected hero |
| `R` | Reserve the selected hero or deck |
| `Esc` | Close a window or the log, clear your selection, or open the menu |
| `H` | Suggest a move |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `L` | Game log |
| `M` | Sound on or off (computer speed is in Settings) |
| `?` | How to play |

Double-click a glowing recruit to recruit it straight away.

## Project layout

```
index.html          the game (open this)
hg/                 the Hatch Games design system (copied in; don't edit here)
css/styles.css      the game's own styling, on top of hg/hatch-games.css
js/data.js          shards, the 90 recruits and the realms
js/engine.js        rules engine: pure logic, no DOM
js/ai.js            computer players
js/sound.js         synthesized sound effects
js/ui.js            the interface
RULES.md            the complete rules
scripts/simulate.js computer-vs-computer games for balance checks
test/               engine, computer player and interface tests
```

## Tests

```
npm install
npm test
```

`npm install` fetches jsdom, which the interface tests use; the game itself needs nothing. To pit computer players against each other, run `node scripts/simulate.js 100 hard normal`.
