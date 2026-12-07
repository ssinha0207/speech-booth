// Tests for the text size steps, the saved setting, and the bottom bar on phones.
// Run:  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const block = html.split("/* @ui-pure-start */")[1].split("/* @ui-pure-end */")[0];
const UI = new Function(block + "\nreturn SB_UI;")();
const size = UI.CFG.textSize;
const css = html.split("<style>")[1].split("</style>")[0].replace(/\/\*[\s\S]*?\*\//g, "");

/* ---------- config ---------- */
test("there are five steps, smallest first, with Normal at 1", () => {
  assert.deepEqual(size.steps.map((s) => s.label), ["Small", "Normal", "Large", "Larger", "Largest"]);
  const scales = size.steps.map((s) => s.scale);
  assert.deepEqual(scales, [...scales].sort((a, b) => a - b));
  assert.equal(new Set(size.steps.map((s) => s.id)).size, 5);
  assert.equal(UI.textStep(size.start).scale, 1);
  assert.ok(size.title && size.help && size.sample, "the control has a title, a caption and a sample");
});

test("an unknown size falls back to the starting step", () => {
  for (const junk of [undefined, null, "huge", 3, {}]) assert.equal(UI.textStep(junk).id, size.start);
  assert.equal(UI.textStep("xxl").scale, 1.5);
});

/* ---------- saved setting and backup ---------- */
test("older settings get Normal, a saved size is kept, junk is replaced", () => {
  assert.equal(UI.migrate({ themeId: "velvet" }).textSize, "m");
  assert.equal(UI.migrate({ theme: "light" }).textSize, "m");
  assert.equal(UI.migrate({ textSize: "xl" }).textSize, "xl");
  assert.equal(UI.migrate({ textSize: "enormous" }).textSize, "m");
  assert.equal(UI.migrate(null).textSize, "m");
});

test("a backup changes the text size only when it holds a valid one", () => {
  assert.deepEqual(UI.importedLook({ textSize: "l" }), { textSize: "l" });
  assert.deepEqual(UI.importedLook({ themeId: "midnight" }), { themeId: "midnight" });
  assert.deepEqual(UI.importedLook({ textSize: "enormous" }), {});
  const file = JSON.parse(JSON.stringify({ version: 8, settings: UI.migrate({ textSize: "xxl" }) }));
  assert.equal(UI.importedLook(file.settings).textSize, "xxl");
});

test("the backup is version 8, applies the saved size, and does not require it", () => {
  assert.match(html, /version: 8,/);
  assert.ok(html.includes("if (look.textSize) setTextSize(look.textSize);"));
  assert.ok(!/d\.version\s*[<>=!]/.test(html), "older backup versions are not refused");
});

/* ---------- everything follows the size ---------- */
const follows = (value) =>
  value === "inherit" ||
  /var\(--ts\)|var\(--step\)/.test(value) ||
  /^var\(--fs-(body|small|h2|mono-lg|mono-md|mono-sm)\)$/.test(value);

test("no text size in the stylesheet ignores the chosen step", () => {
  const sizes = [...css.matchAll(/font-size\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(sizes.length > 200, "found the text sizes");
  assert.deepEqual(sizes.filter((v) => !follows(v)), []);
  const short = [...css.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.deepEqual(short.filter((v) => v !== "inherit"), [], "no font shorthand with its own size");
});

test("the shared size variables are multiplied by the step", () => {
  for (const name of ["body", "small", "h2", "mono-lg", "mono-md", "mono-sm"])
    assert.match(css, new RegExp(`--fs-${name}:\\s*calc\\([^;]*var\\(--ts\\)\\)`), name);
});

test("markup and scripts add no fixed text sizes of their own", () => {
  const after = html.split("</style>")[1];
  assert.ok(!/font-size\s*[:=]/.test(after));
  assert.ok(!/\.fontSize\s*=/.test(after));
});

test("the pace map and topic wheel text follow the step", () => {
  assert.ok(html.includes('g.font = (10 * scale) + "px'));
  assert.ok(html.includes("30 * Math.min(sbScale(), 1.3)"));
});

test("tab labels on a phone are held to the width seven of them have", () => {
  const tabRules = css.split("\n").filter((l) => /max-width:\d+px\)[^\n]*\.tab-btn\{[^}]*font-size/.test(l));
  assert.ok(tabRules.length >= 3);
  tabRules.forEach((l) => assert.match(l, /max\([\d.]+rem, var\(--tab-fit\)\)/));
});

test("controls are at least 44px tall", () => {
  for (const sel of [".btn{", ".segmented button{"])
    assert.match(css.split("\n  " + sel)[1].split("}")[0], /min-height:44px/, sel);
  for (const sel of [".theme-btn{", ".info-btn{", ".subnav-btn{"])
    assert.match(css.split("\n  " + sel)[1].split("}")[0], /min-height:44px/, sel);
});

/* ---------- bottom bar ---------- */
test("a home-screen page is never one status bar short of the screen", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /@media \(display-mode: standalone\)\{ html\{ min-height:calc\(100% \+ var\(--sat\)\); \} \}/);
});

test("the bar sits on the bottom edge and holds the home indicator inset inside it", () => {
  const bar = css.split("\n  .tabbar{")[1].split("}")[0];
  assert.match(bar, /position:fixed; left:0; right:0; bottom:0;/);
  assert.match(bar, /padding-bottom:var\(--sab\)/);
});

test("insets are read once, so a test page can simulate them", () => {
  const uses = [...css.matchAll(/env\(safe-area-inset-[a-z]+/g)];
  assert.equal(uses.length, 4);
  for (const k of ["sat", "sar", "sab", "sal"]) assert.match(css, new RegExp(`--${k}: env\\(safe-area-inset-`));
});
