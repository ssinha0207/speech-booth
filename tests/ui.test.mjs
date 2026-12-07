// Unit tests for the theme config, the settings migration and the sub-section routing.
// Run:  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const html = read("index.html");
const block = html.split("/* @ui-pure-start */")[1]?.split("/* @ui-pure-end */")[0];
assert.ok(block, "ui pure block markers missing in index.html");
const UI = new Function(block + "\nreturn SB_UI;")();
const { CFG } = UI;

/* ---------- contrast (WCAG 2.x relative luminance) ---------- */
const luminance = (hex) => {
  assert.match(hex, /^#[0-9a-f]{6}$/i, "theme colours are six-digit hex");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const AA = 4.5;
const needs = (theme, fg, bg, min = AA) => {
  const got = contrast(theme[fg], theme[bg]);
  assert.ok(got >= min, `${theme.id}: ${fg} on ${bg} is ${got.toFixed(2)}, needs ${min}`);
};

/* ---------- themes ---------- */
test("walnut and ivory stay, with at least four more themes and unique names", () => {
  const ids = CFG.themes.map((t) => t.id);
  assert.equal(CFG.defaultTheme, "walnut");
  assert.ok(ids.includes("walnut") && ids.includes("ivory"));
  assert.ok(ids.length >= 6);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(CFG.themes.map((t) => t.name)).size, ids.length);
  assert.ok(!ids.includes(CFG.autoChoice));
});

test("every theme defines every colour, and match device points at a dark and a light theme", () => {
  const keys = Object.keys(CFG.themes[0]).sort().join();
  CFG.themes.forEach((t) => {
    assert.equal(Object.keys(t).sort().join(), keys, t.id);
    assert.ok(t.kind === "dark" || t.kind === "light");
    assert.ok(Object.values(UI.vars(t)).every((v) => typeof v === "string" && !v.includes("undefined")), t.id);
  });
  assert.equal(UI.theme(CFG.autoThemes.dark).kind, "dark");
  assert.equal(UI.theme(CFG.autoThemes.light).kind, "light");
});

test("text meets WCAG AA on every surface in every theme", () => {
  CFG.themes.forEach((t) => {
    for (const fg of ["text", "dim", "accentText", "good", "danger"])
      for (const bg of ["bg", "panel", "well"]) needs(t, fg, bg);
    needs(t, "onAccent", "fill");
    needs(t, "onAccent", "strong");
    needs(t, "text", "bg", 7);
  });
});

test("topic wheel labels and the certificate stay readable", () => {
  CFG.themes.forEach((t) => {
    assert.equal(t.wheel.length, 6);
    t.wheel.forEach((seg) => assert.ok(contrast(t.wheelInk, seg) >= AA, `${t.id}: wheel ${seg}`));
  });
  const c = CFG.certificate;
  for (const k of ["ink", "dim", "accent"]) assert.ok(contrast(c[k], c.paper) >= AA, "certificate " + k);
});

test("the stylesheet and drawing code take their colours from the config", () => {
  const css = html.split("<style>")[1].split("</style>")[0];
  assert.ok(!/--(bg|panel|well|text|accent)[\w-]*\s*:/.test(css), "theme variables must not be redefined in CSS");
  assert.ok(!css.includes("#1a1206"));
  const app = html.split("</style>")[1];
  assert.ok(!/fillStyle\s*=\s*"(#|rgb)/.test(app), "canvas colours must not be typed into drawing code");
});

test("the manifest and first paint match the default theme", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const bg = UI.theme(CFG.defaultTheme).bg;
  assert.equal(manifest.background_color, bg);
  assert.equal(manifest.theme_color, bg);
  assert.ok(html.includes(`<meta name="theme-color" content="${bg}" />`));
});

test("the app keeps its theme off data-theme, which the Claude host owns", () => {
  assert.ok(!/setAttribute\(\s*["']data-theme["']/.test(html));
  assert.ok(!html.includes(':root[data-theme'));
  assert.ok(html.includes('setAttribute("data-sb-theme"'));
});

/* ---------- migration ---------- */
test("the old dark and light settings become themes without touching other settings", () => {
  const old = { theme: "light", tab: "progress", countdown: false, gRange: 30 };
  const moved = UI.migrate(old);
  assert.deepEqual(moved, { themeId: "ivory", tab: "progress", countdown: false, gRange: 30, textSize: "m", sections: {} });
  assert.equal(old.theme, "light", "input is not mutated");
  assert.equal(UI.migrate({ theme: "dark" }).themeId, "walnut");
});

test("a saved theme wins over the legacy key, and bad values fall back to the default", () => {
  assert.equal(UI.migrate({ themeId: "velvet", theme: "light" }).themeId, "velvet");
  assert.equal(UI.migrate({ themeId: "auto" }).themeId, "auto");
  assert.equal(UI.migrate({ themeId: "neon" }).themeId, "walnut");
  assert.equal(UI.migrate({ themeId: "neon", theme: "light" }).themeId, "ivory");
  for (const junk of [null, undefined, "x", 7, {}]) assert.equal(UI.migrate(junk).themeId, "walnut");
  assert.deepEqual(UI.migrate(UI.migrate({ theme: "light" })), UI.migrate({ theme: "light" }));
});

test("a backup changes the look only when it holds one", () => {
  assert.deepEqual(UI.importedLook(undefined), {});
  assert.deepEqual(UI.importedLook({ countdown: true }), {});
  assert.deepEqual(UI.importedLook({ theme: "light" }), { themeId: "ivory" });
  assert.deepEqual(UI.importedLook({ themeId: "seaglass", sections: { progress: "trends", learn: "nope", other: "x" } }),
    { themeId: "seaglass", sections: { progress: "trends" } });
});

test("backup export carries the settings and import applies the saved look", () => {
  assert.ok(/settings:\s*settings/.test(html));
  assert.ok(html.includes("SB_UI.importedLook(d.settings)"));
});

test("match device follows the device, an explicit choice ignores it", () => {
  assert.equal(UI.resolve("auto", true), "walnut");
  assert.equal(UI.resolve("auto", false), "ivory");
  assert.equal(UI.resolve("midnight", false), "midnight");
  assert.equal(UI.resolve("unknown", false), "walnut");
});

/* ---------- sub-sections ---------- */
const allModules = CFG.tabs.flatMap((t) => t.sections.flatMap((s) => s.modules));

test("every tab has labelled, captioned sub-sections", () => {
  assert.deepEqual(CFG.tabs.map((t) => t.id), ["today", "coach", "program", "practice", "scenarios", "progress", "learn"]);
  CFG.tabs.forEach((t) => {
    assert.ok(t.sections.length >= 2, t.id);
    assert.equal(new Set(t.sections.map((s) => s.id)).size, t.sections.length, t.id);
    t.sections.forEach((s) => assert.ok(s.label && s.help, `${t.id}/${s.id}`));
    assert.ok(html.includes(`id="tab-${t.id}"`));
    assert.ok(html.includes(`data-tab="${t.id}"`));
  });
});

test("every module on the page belongs to exactly one sub-section, so nothing is unreachable", () => {
  const markup = html.split("</style>")[1].split("<script>")[0];
  const onPage = [...markup.matchAll(/id="(module-[a-z-]+)"/g)].map((m) => m[1]).filter((id) => id !== "module-co-hero");
  assert.deepEqual([...allModules].sort(), [...onPage].sort());
  assert.equal(new Set(allModules).size, allModules.length);
  CFG.tabs.forEach((t) => {
    const panel = markup.split(`id="tab-${t.id}"`)[1].split("</main>")[0];
    t.sections.flatMap((s) => s.modules).forEach((m) => assert.ok(panel.includes(`id="${m}"`), `${m} is not in ${t.id}`));
  });
});

test("the chosen sub-section is remembered, and an explicit target beats it", () => {
  assert.equal(UI.pickSection("progress", null, {}), "week");
  assert.equal(UI.pickSection("progress", null, { progress: "badges" }), "badges");
  assert.equal(UI.pickSection("progress", "trends", { progress: "badges" }), "trends");
  assert.equal(UI.pickSection("progress", "gone", { progress: "gone too" }), "week");
  assert.equal(UI.pickSection("learn", null, undefined), "frameworks");
  assert.equal(UI.pickSection("nowhere", null, {}), null);
});

test("in-app links open the sub-section that holds their target", () => {
  const targets = [...html.matchAll(/goTo\("(module-[a-z-]+)"\)/g)].map((m) => m[1]);
  assert.ok(targets.length >= 8);
  targets.forEach((m) => assert.ok(UI.locate(m), m));
  assert.deepEqual(UI.locate("module-twisters"), { tab: "learn", section: "twisters" });
  assert.deepEqual(UI.locate("module-warmup"), { tab: "learn", section: "warmup" });
  assert.deepEqual(UI.locate("module-phrasing"), { tab: "learn", section: "phrasing" });
  assert.deepEqual(UI.locate("module-pg-report"), { tab: "progress", section: "report" });
  assert.deepEqual(UI.locate("module-record"), { tab: "practice", section: "record" });
  assert.equal(UI.locate("module-missing"), null);
});

test("the coach views are the coach sub-sections", () => {
  assert.deepEqual(UI.tab("coach").sections.map((s) => s.id), ["practice", "mistakes", "phrases", "history", "settings"]);
  const picked = [...html.matchAll(/setView\("([a-z]+)"\)/g)].map((m) => m[1]);
  assert.ok(picked.length >= 4);
  picked.forEach((v) => assert.equal(UI.pickSection("coach", v, {}), v));
});

test("the compact header covers the widest phones, so the Privacy button is never cut off", () => {
  const m = html.match(/@media \(max-width:(\d+)px\)\{\s*\.nameplate\{ gap:\.4rem; \}[\s\S]*?\n  \}/);
  assert.ok(m, "compact header rules exist");
  assert.ok(Number(m[1]) >= 440, "applies up to 440px wide phones (iPhone Pro Max is 440)");
  assert.match(m[0], /\.theme-btn-label\{ display:none; \}/);
  assert.match(m[0], /\.streak-chip\{[^}]*white-space:normal/);
});
