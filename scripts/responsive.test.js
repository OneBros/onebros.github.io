"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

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
