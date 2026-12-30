"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "shared.js"), "utf8");

const homeHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
const bannerScript = /<script id="holiday-banner">([\s\S]*?)<\/script>/.exec(homeHtml)[1];

// Runs the homepage's banner script and then the real initChrome() on a minimal page,
// with the visitor's clock set to `today`.
function openPage(today, { homepage = true } = {}) {
  const element = (attributes = {}) => ({ attributes, textContent: "Onebros",
    setAttribute(key, value) { this.attributes[key] = value; } });
  const names = [element(), element()];
  const brand = element({ "aria-label": "Onebros home", href: "#top" });
  brand.getAttribute = key => brand.attributes[key];
  const banner = homepage ? element({ src: "assets/onebros-banner.png", width: "766", height: "434" }) : null;
  const properties = new Map(), classes = new Set();
  const nodes = { ".site-header .brand": brand, ".hero-banner .cover-img": banner, ".hero-banner": banner };
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [today.getTime()])); }
  }
  const context = { window: {}, Date: FixedDate, document: {
    querySelector: selector => nodes[selector] || null,
    querySelectorAll: selector => (selector === ".brand-name" ? names : []),
    addEventListener() {},
    body: { style: { setProperty: (key, value) => properties.set(key, value) },
      classList: { add: (...values) => values.forEach(value => classes.add(value)) } },
  } };
  vm.createContext(context);
  if (homepage) vm.runInContext(bannerScript, context);
  vm.runInContext(source, context);
  context.window.OneBros.initChrome();
  return { names: names.map(n => n.textContent), brand: brand.attributes, banner: banner && banner.attributes,
    properties, classes: [...classes], isHolidaySeason: context.window.OneBros.isHolidaySeason };
}

const day = (year, month, date, hour = 12) => new Date(year, month - 1, date, hour);

for (const [label, today, festive] of [
  ["19 December, last minute", new Date(2026, 11, 19, 23, 59, 59), false],
  ["20 December, first minute", day(2026, 12, 20, 0), true],
  ["31 December", day(2026, 12, 31), true],
  ["1 January", day(2027, 1, 1), true],
  ["7 January, last minute", new Date(2027, 0, 7, 23, 59, 59), true],
  ["8 January, first minute", day(2027, 1, 8, 0), false],
  ["20 December of a later year", day(2031, 12, 20), true],
  ["midsummer", day(2027, 7, 1), false],
]) {
  test(`holiday theme on ${label}: ${festive ? "on" : "off"}`, () => {
    const page = openPage(today);
    assert.equal(page.isHolidaySeason(today), festive);
    assert.deepEqual(page.names, Array(2).fill(festive ? "Jollybros" : "Onebros"));
    assert.equal(page.brand["aria-label"], festive ? "Jollybros home" : "Onebros home");
    assert.equal(page.banner.src, festive ? "assets/holiday/banner.webp" : "assets/onebros-banner.png");
    assert.equal(page.banner.width, festive ? "1536" : "766");
    assert.deepEqual(page.classes, festive ? ["holiday", "has-page-bg"] : []);
    assert.equal(page.properties.size, festive ? 1 : 0);
  });
}

test("other pages change the brand only, never the page artwork", () => {
  const page = openPage(day(2026, 12, 25), { homepage: false });
  assert.deepEqual(page.names, ["Jollybros", "Jollybros"]);
  assert.deepEqual(page.classes, []);
  assert.equal(page.properties.size, 0);
});

test("the holiday images exist and only the dated homepage script and shared.js ask for them", () => {
  for (const file of ["banner.webp", "background.webp"]) assert(fs.existsSync(path.join(root, "assets", "holiday", file)));
  const files = fs.readdirSync(root).filter(name => /\.(html|css)$/.test(name));
  for (const name of files) {
    const text = fs.readFileSync(path.join(root, name), "utf8").replace(/<script id="holiday-banner">[\s\S]*?<\/script>/, "");
    assert.doesNotMatch(text, /assets\/holiday/, name);
  }
});
