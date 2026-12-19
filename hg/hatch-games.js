/* ==========================================================================
   Hatch Games design system, v1.0.0: the shared icons.

   Copied into each game as hg/hatch-games.js. Don't edit the copy: change it
   in hatch-games-design and run tools/sync.mjs.

   Load it before the game's own scripts. It puts one hidden SVG sprite at the
   top of <body> and gives the game window.HG:

     HG.icon("undo")            -> '<svg class="hg-i" aria-hidden="true">...</svg>'
     HG.icon("undo", "big")     -> the same, with an extra class
     HG.setIcon(el, "sound-off")  -> swap the icon at the start of a button
     HG.decorate(el)            -> fill every [data-hg-icon] inside el (the
                                   page is done once on load)
     HG.names                   -> every icon name
     HG.version                 -> "1.0.0"

   Icons are 24 x 24 line drawings in the text color, so they follow
   whatever color the button or label around them has.
   ========================================================================== */
(function (root) {
  "use strict";

  var VERSION = "1.0.0";

  // Each icon is the inside of a 24 x 24 <symbol>: lines are stroked with the
  // current color; anything marked fill="currentColor" is solid.
  var ICONS = {
    // Frame: the top bar and the windows it opens.
    menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
    back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    undo: '<path d="M9 15L4 10l5-5"/><path d="M4 10h10a5.5 5.5 0 010 11h-3"/>',
    redo: '<path d="M15 15l5-5-5-5"/><path d="M20 10H10a5.5 5.5 0 000 11h3"/>',
    hint: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 00-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0012 3z"/>',
    "sound-on": '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
    "sound-off": '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    log: '<path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01" stroke-width="3"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 014.8.9c0 1.7-2.4 2.2-2.4 3.8"/><path d="M12 17.2h.01" stroke-width="2.6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/><circle cx="12" cy="12" r="6.5"/>',
    // Menus and buttons.
    play: '<path d="M8 5.5v13l10.5-6.5L8 5.5z" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 5.2a3.5 3.5 0 010 6.6M18.5 14.3A6.5 6.5 0 0121.5 20"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
    learn: '<path d="M2.5 9L12 4.5 21.5 9 12 13.5 2.5 9z"/><path d="M6.5 11v5c1.5 1.6 3.4 2.5 5.5 2.5s4-.9 5.5-2.5v-5M21.5 9v5"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5v-15z"/><path d="M4 20.5A2.5 2.5 0 016.5 23H20v-5"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4.5h11l-2 4 2 4H5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 01-8 0V4z"/><path d="M8 6H4.5v1.5A3.5 3.5 0 008 11M16 6h3.5v1.5A3.5 3.5 0 0116 11M12 13v4M8.5 20.5h7M9.5 17h5v3.5h-5z"/>',
    refresh: '<path d="M20 11a8 8 0 00-14.6-4.5M4 4.5v4h4"/><path d="M4 13a8 8 0 0014.6 4.5M20 19.5v-4h-4"/>',
    shuffle: '<path d="M3.5 7H7c4 0 6 10 10 10h3.5M3.5 17H7c1.6 0 2.8-1.5 3.8-3.4M14.2 10.4C15.2 8.5 16.4 7 18 7h2.5"/><path d="M18 4.5L20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>',
    home: '<path d="M3.5 11L12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/>',
    exit: '<path d="M10 4H5v16h5"/><path d="M14.5 8l4 4-4 4M18.5 12H9.5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8L12 3.5z" fill="currentColor"/>',
    crown: '<path d="M3.5 8l4.5 4 4-7 4 7 4.5-4-2 10.5h-13L3.5 8z"/><path d="M5.5 21h13"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01" stroke-width="2.8"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 5 9 6 9 8.5s-9 3.5-9 8.5M16.5 3.5c0 5-9 6-9 8.5s9 3.5 9 8.5"/>'
  };

  function sprite() {
    var out = '<svg class="hg-sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">';
    for (var name in ICONS) {
      if (Object.prototype.hasOwnProperty.call(ICONS, name)) out += '<symbol id="hg-i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + "</symbol>";
    }
    return out + "</svg>";
  }

  function icon(name, cls) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) throw new Error("hatch-games: no icon named " + name);
    return '<svg class="hg-i' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="#hg-i-' + name + '"/></svg>';
  }

  /** Put (or replace) the icon at the start of an element, from its name. */
  function setIcon(el, name) {
    if (!el) return;
    var first = el.firstElementChild;
    if (first && first.classList && first.classList.contains("hg-i")) el.removeChild(first);
    el.insertAdjacentHTML("afterbegin", icon(name));
    el.setAttribute("data-hg-icon", name);
  }

  /** Give every element with data-hg-icon="name" inside root its icon. */
  function decorate(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    var els = rootEl.querySelectorAll("[data-hg-icon]");
    for (var i = 0; i < els.length; i++) {
      var first = els[i].firstElementChild;
      if (!(first && first.classList && first.classList.contains("hg-i"))) setIcon(els[i], els[i].getAttribute("data-hg-icon"));
    }
  }

  /** Put the sprite in the page once, and fill the page's icons. Safe to call again. */
  function install(doc) {
    doc = doc || root.document;
    if (!doc || !doc.body) return;
    if (!doc.getElementById("hg-sprite")) {
      var holder = doc.createElement("div");
      holder.innerHTML = sprite();
      var svg = holder.firstChild;
      svg.id = "hg-sprite";
      doc.body.insertBefore(svg, doc.body.firstChild);
    }
    decorate(doc.body);
  }

  var HG = { version: VERSION, icon: icon, setIcon: setIcon, decorate: decorate, sprite: sprite, install: install, names: Object.keys(ICONS) };

  if (typeof module === "object" && module.exports) module.exports = HG;
  if (root && root.document) {
    root.HG = HG;
    if (root.document.body) install(root.document);
    else root.document.addEventListener("DOMContentLoaded", function () { install(root.document); });
  }
})(typeof window !== "undefined" ? window : this);
