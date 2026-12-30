"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const css = read("style.css");

// Layout contracts. Actual text fitting and pointer hit testing need a browser.
test("Games has a bounded desktop scroller without nesting a second mobile scroller", () => {
  const block = css.match(/@media \(width > 1080px\)\s*{\s*\.site-nav \.nav-games-menu\s*{([^}]+)}/);
  assert.ok(block);
  assert.match(block[1], /max-height:[^;]*100dvh[^;]*--header-h/);
  assert.match(block[1], /overflow-y:\s*auto/);
});

test("runner filters reserve space for game and role and stack on small phones", () => {
  const widths = [...css.matchAll(/\.filters\s*{[^}]*grid-template-columns:\s*([^;]+);/g)].map(m => m[1]);
  assert.match(widths[0], /2fr minmax\(.+?\) minmax\(.+?\)/);
  assert.match(widths[1], /^minmax\(.+?\) 1fr$/);
  assert.equal(widths[2], "1fr");
  assert.doesNotMatch(read("recaps.html"), /class="filters"/);
});

test("active game section follows the sticky stack, including short sections and the last page", () => {
  const events = {}, changes = [], nav = { offsetHeight: 52, clientWidth: 800 };
  const window = {
    scrollY: 0, innerHeight: 360,
    addEventListener(type, fn) { events[type] = fn; },
    OneBros: {
      $: selector => selector === ".site-header" ? { getBoundingClientRect: () => ({ bottom: 144 }) } : nav,
      sectionNavLinks: () => id => changes.push(id),
    },
  };
  const positions = { overview: 144, rules: 600, restrictions: 900, hall: 1000 };
  const document = {
    documentElement: { scrollHeight: 1650 },
    getElementById: id => ({ id, getBoundingClientRect: () => ({ top: positions[id] - window.scrollY }) }),
  };
  class ResizeObserver {
    constructor(fn) { events.layout = fn; }
    observe() {}
  }
  const source = read("game.js").replace('document.addEventListener("DOMContentLoaded", init);',
    "renderSectionNav(Object.keys(positions).map(id => ({ id })));");
  vm.runInNewContext(source, { window, document, positions, ResizeObserver });
  function scroll(y) { window.scrollY = y; events.scroll(); }
  scroll(600 - 212);
  events.scroll();
  scroll(900 - 212);
  scroll(1000 - 212);
  nav.clientWidth = 360;
  window.innerHeight = 800;
  window.scrollY = 1000 - 245;
  events.resize();
  assert.equal(changes.pop(), "hall", "keep the active link visible when narrowing the nav");
  window.innerHeight = 360;
  scroll(900 - 212);
  positions.restrictions += 100;
  events.layout();
  window.innerHeight = 962;
  events.resize();
  scroll(0);
  assert.deepEqual(changes, ["overview", "rules", "restrictions", "hall", "restrictions", "rules", "hall", "overview"]);
});

test("Home reserves pending links and hides unavailable actions", () => {
  assert.match(css, /\.hero-actions \.btn:not\(\[href\]\)\s*{[^}]*visibility:\s*hidden/);
  assert.match(css, /\.hero-actions \.btn\[hidden\]\s*{[^}]*display:\s*none/);
  const links = { "#discord-link": {}, "#submit-run": {} };
  const window = { OneBros: { $: id => links[id] } };
  const source = read("script.js").replace('document.addEventListener("DOMContentLoaded", init);',
    'catalog = { discordUrl: "https://example.org/", submitRunUrl: "" }; renderHeroLinks();');
  vm.runInNewContext(source, { window });
  assert.equal(links["#discord-link"].href, "https://example.org/");
  assert.equal(links["#submit-run"].hidden, true);
});

test("a failed recap hides stale section links and leaves period selection available for recovery", async () => {
  const toolbar = { offsetHeight: 90, setAttribute(key, value) { this[key] = value; }, removeAttribute(key) { delete this[key]; } };
  const nodes = { ".recap-toolbar": toolbar, "#recap": {}, "#period": { value: "2026-11" }, "#section-nav": {} };
  const window = { OneBros: { $: id => nodes[id], loadJson: async () => { throw Error("offline"); }, loadErrorHtml: () => "error" } };
  const source = read("recaps.js").split("  init().catch(")[0] + "  window.load = showIssue;\n})();";
  vm.runInNewContext(source, {
    window, URL, location: { href: "https://example.org/recaps.html" }, history: { replaceState() {} },
    document: { documentElement: { style: { setProperty() {} } } }, console: { error() {} },
  });
  const result = window.load();
  assert.equal(toolbar["aria-busy"], "true");
  await result;
  assert.equal(toolbar["aria-busy"], undefined);
  assert.equal(nodes["#section-nav"].hidden, true);
  assert.equal(nodes["#recap"].innerHTML, "error");
  assert.ok(!toolbar.hidden);
});
