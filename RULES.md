# Shardkeepers: Rules

Shardkeepers is a card game of building up for 2 to 4 players. You gather shards, recruit heroes who make later recruits cheaper, and win over realms. The engine in `js/engine.js` follows these rules exactly, and `test/engine.test.js` checks each one.

## Goal

Be the first to meet **all three goals** at once:

1. **16 points** from recruits, realms and the Vanguard Banner.
2. **A recruit of every colour**: Tide, Ember, Shadow, Heart and Light.
3. **The Eon Shard**, which comes with your first level 3 recruit.

## Components

| | |
| --- | --- |
| Shards | Tide ≈, Ember ▲, Shadow ◆, Heart ♥, Light ✶. 4 of each with 2 players, 5 with 3, 7 with 4. |
| Guild Seals ✪ | 5, at every player count. Wild: each pays for one shard of any colour. |
| Eon Shards ⧗ | One per player. |
| Recruits | 90 heroes: 40 at level 1, 30 at level 2, 20 at level 3, 18 of each colour. |
| Realms | 4 double-sided tiles worth 3 points each. |
| Vanguard Banner | 1 tile worth 3 points. |

Every recruit shows its **colour** (a permanent discount), its **cost**, its **points**, and 0 to 2 **Vanguard crests** ⚑. Every level 3 recruit carries the Eon Shard symbol.

## Setup

- Shuffle each level's deck and lay out 4 face-up recruits from each.
- Deal one realm per player, each showing a random side.
- The starting player is random, or chosen on the setup screen.

## Your turn

Do **one** of these:

- **Take 3 shards** of different colours. If fewer than 3 colours are left in the vault, take what you can (1 or 2 different).
- **Take 2 shards** of the same colour, if at least 4 of that colour are in the vault.
- **Reserve** a recruit: a face-up one, or the top card of any deck without looking at it. Take a Guild Seal if any are left; you can still reserve when there are none. You can hold at most **3** reserved recruits. Only you can recruit them, and they never go back. A face-down reserve stays hidden from the other players until the game ends.
- **Recruit** a face-up or reserved hero by paying their cost. Each recruit you own of a colour knocks one shard of that colour off every cost, for the rest of the game. Guild Seals pay for any colour. Paid shards go back to the vault, and an empty face-up space is refilled from its deck (it stays empty once the deck runs out).

If none of these is possible, you **pass**.

## End of your turn

These happen automatically, in this order:

1. **The limit of 10.** If you hold more than 10 shards (Guild Seals and the Eon Shard count), put back the extras of your choice. The Eon Shard is never put back.
2. **Realms.** If your **recruits** (not your shards) meet a realm's needs, it joins you for 3 points. Only one realm can join you each turn; if you qualify for several, you choose. A realm never changes hands.
3. **Vanguard Banner.** The first player with 3 Vanguard crests raises the banner (3 points). Another player takes it only by having **more** crests than its holder; a tie leaves it where it is. This is checked whenever you recruit.
4. **Eon Shard.** Your first level 3 recruit brings an Eon Shard. You only ever need one.

## The end

When a player meets all three goals at the end of their turn, the **final round** begins. The round is finished so that everyone has had the same number of turns; if that player was last in the round, the game ends at once.

Among the players who meet all three goals at the end of the round:

1. the most points wins;
2. a tie goes to the holder of the Vanguard Banner;
3. then to whoever has fewer recruits;
4. after that, the tied players share the win.

If nobody meets all three goals any more at the end of the final round (for example, the banner moved and someone fell below 16), the game simply goes on.

If every player in turn has nothing to do but pass, the game ends and the most points wins.

## Where these rules come from

The mechanics follow the official rules of Marvel Splendor (Space Cowboys): the take, reserve and recruit actions, the 10-shard limit, the 4/5/7 shard counts, the wild tokens from reserving, one location tile per player, the Avengers-style banner that changes hands on strictly more icons, the Time Stone from level 3 cards, and the 16-point, every-colour and Time Stone end condition with its tie-breaks. The theme, names, heroes, realms and card costs are original to Shardkeepers.
