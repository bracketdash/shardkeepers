/*
 * Shardkeepers — game data: shards, recruits and realms.
 *
 * Every recruit's cost follows one of a few patterns per level, rotated
 * through the five shard colours, so the deck is balanced by construction.
 * Works both as a browser script (window.SK.data) and a Node module.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === "object" && module.exports) module.exports = mod;
  else {
    root.SK = root.SK || {};
    root.SK.data = mod;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** The five shard colours you collect and spend, in display order. */
  const COLORS = ["tide", "ember", "shadow", "heart", "light"];

  const SHARDS = {
    tide: { name: "Tide", glyph: "≈", hue: 205 },
    ember: { name: "Ember", glyph: "▲", hue: 24 },
    shadow: { name: "Shadow", glyph: "◆", hue: 275 },
    heart: { name: "Heart", glyph: "♥", hue: 352 },
    light: { name: "Light", glyph: "✶", hue: 48 },
    seal: { name: "Guild Seal", glyph: "✪", hue: 220, wild: true },
    eon: { name: "Eon Shard", glyph: "⧗", hue: 140 },
  };

  /** Five factions, one per colour: the people you recruit. */
  const FACTIONS = {
    tide: "the Tidewatch",
    ember: "the Forgeborn",
    shadow: "the Veiled Court",
    heart: "the Oathsworn",
    light: "the Lantern Order",
  };

  const NAMES = {
    tide: [
      ["Harbor Lookout", "Net Mender", "Pearl Diver", "Lighthouse Keeper", "Ferry Pilot", "Gull Whisperer", "Reef Cartographer", "Dockhand"],
      ["Tidecaller Mira", "Captain Ysolde", "Stormglass Sage", "Kelp Warden Toma", "Brine Duelist Aro", "Current Rider Nell"],
      ["The Drowned Admiral", "Leviathan Speaker", "Queen of the Undertow", "Maelstrom Oracle"],
    ],
    ember: [
      ["Bellows Apprentice", "Coal Runner", "Kiln Tender", "Ash Scout", "Torchbearer", "Spark Tinker", "Forge Porter", "Cinder Cook"],
      ["Smith-Captain Brann", "Flamebrand Ilse", "Furnace Monk Daro", "Ember Archer Quill", "Slag Golem", "Magma Dancer Ves"],
      ["The Ashen King", "Phoenix Matron", "Heart of the Mountain", "Lord of the Last Forge"],
    ],
    shadow: [
      ["Alley Lookout", "Lockpick", "Candle Thief", "Rumor Broker", "Masked Courier", "Graveyard Lantern", "Card Sharp", "Fog Walker"],
      ["Nightblade Sefa", "Veil Witch Oona", "Spymaster Corvin", "Moth Charmer Lisle", "Hollow Sentinel Pell", "Dream Eater"],
      ["The Velvet Regent", "Mother of Moths", "Eclipse Prophet", "The Unseen Hand"],
    ],
    heart: [
      ["Field Medic", "Shield Squire", "Banner Runner", "Herb Gatherer", "Village Guard", "Shrine Keeper", "Rose Archer", "Stable Hand"],
      ["Knight-Healer Amara", "Oathsworn Bryn", "Lionheart Tavo", "Battle Chaplain Ruth", "Vine Warden Esk", "Crimson Lancer Jo"],
      ["The Iron Saint", "Heartwood Matriarch", "Lord Protector Hale", "The Undying Banner"],
    ],
    light: [
      ["Lamp Lighter", "Archive Scribe", "Star Counter", "Bell Ringer", "Mirror Polisher", "Archive Mouse", "Sun Pilgrim", "Prism Seller"],
      ["Lightweaver Sol", "Astronomer Peri", "Glass Paladin Odo", "Dawn Cantor Lia", "Clockwork Sage", "Sunspear Hadi"],
      ["The Gilded Oracle", "Archivist Eternal", "Dawnbringer", "The Prism Throne"],
    ],
  };

  // Cost patterns. Keys are offsets into COLORS from the card's own colour
  // (0 = own colour, 1..4 = the others in rotation). `crests` are Vanguard crests.
  const PATTERNS = [
    [
      { cost: { 1: 1, 2: 1, 3: 1, 4: 1 }, points: 0, crests: 1 },
      { cost: { 1: 1, 2: 2, 3: 1, 4: 1 }, points: 0, crests: 0 },
      { cost: { 1: 2, 2: 2, 4: 1 }, points: 0, crests: 0 },
      { cost: { 0: 1, 2: 3, 3: 1 }, points: 0, crests: 1 },
      { cost: { 2: 2, 4: 1 }, points: 0, crests: 0 },
      { cost: { 1: 2, 4: 2 }, points: 0, crests: 1 },
      { cost: { 3: 3 }, points: 0, crests: 0 },
      { cost: { 4: 4 }, points: 1, crests: 0 },
    ],
    [
      { cost: { 1: 2, 2: 2, 3: 3 }, points: 1, crests: 1 },
      { cost: { 0: 2, 1: 3, 4: 3 }, points: 1, crests: 0 },
      { cost: { 2: 1, 3: 4, 4: 2 }, points: 2, crests: 1 },
      { cost: { 3: 5, 4: 3 }, points: 2, crests: 0 },
      { cost: { 2: 5 }, points: 2, crests: 1 },
      { cost: { 0: 6 }, points: 3, crests: 0 },
    ],
    [
      { cost: { 1: 3, 2: 3, 3: 5, 4: 3 }, points: 3, crests: 1 },
      { cost: { 4: 7 }, points: 4, crests: 2 },
      { cost: { 0: 3, 1: 6, 2: 3 }, points: 4, crests: 1 },
      { cost: { 0: 3, 1: 7 }, points: 5, crests: 0 },
    ],
  ];

  const CARDS = [];
  for (let level = 1; level <= 3; level++) {
    COLORS.forEach((color, ci) => {
      PATTERNS[level - 1].forEach((pat, pi) => {
        const cost = {};
        // Keep costs in COLORS order so every card lists them the same way.
        for (let k = 0; k < 5; k++) {
          const off = (k - ci + 5) % 5;
          if (pat.cost[off]) cost[COLORS[k]] = pat.cost[off];
        }
        CARDS.push({
          id: CARDS.length,
          level,
          color,
          name: NAMES[color][level - 1][pi],
          cost,
          points: pat.points,
          crests: pat.crests,
        });
      });
    });
  }

  /**
   * Realm tiles: each is double-sided, and one random side of each dealt tile
   * is used. A realm joins you when your recruits' bonuses meet its needs.
   */
  const REALMS = [
    [
      { name: "Skyharbor", needs: { tide: 4, light: 4 } },
      { name: "The Sunken Library", needs: { tide: 3, shadow: 3, heart: 3 } },
    ],
    [
      { name: "The Ember Forge", needs: { ember: 4, heart: 4 } },
      { name: "Lantern Bazaar", needs: { tide: 3, ember: 3, light: 3 } },
    ],
    [
      { name: "The Night Market", needs: { ember: 4, shadow: 4 } },
      { name: "Heartwood", needs: { shadow: 3, heart: 3, light: 3 } },
    ],
    [
      { name: "Tidewatch Keep", needs: { tide: 4, shadow: 4 } },
      { name: "The Glass Citadel", needs: { ember: 3, heart: 3, light: 3 } },
    ],
  ];

  return { COLORS, SHARDS, FACTIONS, CARDS, REALMS, PATTERNS };
});
