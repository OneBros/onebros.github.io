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
