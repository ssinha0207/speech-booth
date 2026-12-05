// Unit tests for the built-in library, the no-repeat rotation, the daily picks,
// two-device merging, backup and the checks on a weekly Claude pack.
// Run:  node --test tests/*.test.mjs
// All sample data here is invented for testing.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const between = (name) => {
  const part = html.split(`/* @${name}-start */`)[1]?.split(`/* @${name}-end */`)[0];
  assert.ok(part, name + " block markers missing in index.html");
  return part;
};
const { C, F } = new Function(between("content") + between("fresh-pure") + "\nreturn { C: SB_CONTENT, F: FRESH };")();
const CFG = C.cfg;

const DAY = 86400000;
const T = Date.UTC(2030, 0, 9, 12);   // a Wednesday
const KEY = "2030-01-09";
const addDays = (key, n) => new Date(Date.parse(key + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const drawMany = (state, pool, n, now = T) => {
  const got = [];
  let s = state;
  for (let i = 0; i < n; i++) {
    const r = F.draw(s, pool, now + i);
    s = r.state;
    got.push(r.item.id);
  }
  return { got, state: s };
};

const rawPack = (tag = "one", extra = {}) => ({
  focus: "Past tense", note: "Practises finished actions.",
  topics: [
    { cat: "story", text: `Tell about a job you completed recently, ${tag}.`, target: "Past tense after yesterday" },
    { cat: "opinion", text: `Is a daily report worth the time it takes, ${tag}?`, target: "" },
  ],
  sentences: [
    { text: `Yesterday I finished the list before anyone asked, ${tag}.`, target: "something invented" },
    { text: `We checked the order twice and sent it early, ${tag}.` },
  ],
  scenarios: [{ scene: "meeting", text: `Report what you completed since last week, ${tag}.`, target: "" }],
  twisters: [{ level: "easy", text: `Finn finally folded forty flat flags, ${tag}.` }],
  phrases: [{ phrase: `tie a bow on it ${tag}`, meaning: "finish something neatly", examples: ["Let us tie a bow on it today.", "She tied a bow on the story."] }],
  ...extra,
});
const packed = (state, tag, now) => {
  const p = F.parsePack(rawPack(tag), state, ["Past tense after yesterday"], now);
  assert.ok(p, "sample pack should pass");
  return { pack: p, state: F.addPack(state, p) };
};

/* ---------- the library ---------- */
test("the themed weeks hold more than a year of distinct daily topics", () => {
  const days = C.themes.flatMap((t) => t.days);
  assert.ok(C.themes.length >= 53);
  C.themes.forEach((t) => { assert.equal(t.days.length, 7, t.name); assert.ok(t.name && t.blurb); });
  assert.equal(new Set(C.themes.map((t) => t.name)).size, C.themes.length);
  assert.ok(new Set(days.map(F.norm)).size >= 371);
  assert.equal(new Set(days.map(F.norm)).size, days.length);
  assert.equal(C.dayKinds.length, 7);
});

test("no line appears twice anywhere, and every pool is several times its old size", () => {
  const lines = [
    ...C.themes.flatMap((t) => t.days), ...C.wheel.flatMap((w) => w.topics), ...C.elevator, ...C.story,
    ...C.scenarios.flatMap((s) => s.prompts),
  ].map(F.norm);
  const twice = lines.filter((l, i) => lines.indexOf(l) !== i);
  assert.deepEqual(twice, []);
  const flat = (list) => list.map(F.norm);
  const twisters = Object.values(C.twisters).flat();
  for (const [name, list, min] of [["words", C.words, 180], ["sentences", C.sentences, 90], ["twisters", twisters, 48],
    ["elevator", C.elevator, 40], ["story", C.story, 40], ["subjects", C.subjects, 50], ["phrases", C.phrases.map((p) => p[0]), 120],
    ["scenario prompts", C.scenarios.flatMap((s) => s.prompts), 140]]) {
    assert.ok(list.length >= min, `${name}: ${list.length}`);
    assert.equal(new Set(flat(list)).size, list.length, name + " has repeats");
  }
  C.wheel.forEach((w) => assert.ok(w.topics.length >= 30, w.id));
  C.phrases.forEach((p) => assert.ok(p.length === 4 && p.every((x) => x.trim()), p[0]));
});

test("every pool gives each line its own id", () => {
  const pools = [...C.wheel.map((w) => "wheel:" + w.id), ...C.scenarios.map((s) => "scn:" + s.id),
    "elevator", "story", "subjects", "words", "sentences", "twisters", "phrases", "weeks"];
  pools.forEach((p) => {
    const list = F.entries(F.blank(), p);
    assert.ok(list.length, p);
    assert.equal(new Set(list.map((e) => e.id)).size, list.length, p);
  });
});

test("the 28-day program text is untouched", () => {
  const sha = createHash("sha256").update(between("pg-content")).digest("hex").slice(0, 16);
  assert.equal(sha, "ea559d42f8142bfc");
});

/* ---------- rotation ---------- */
test("nothing repeats until the whole pool has been shown, then a new round starts", () => {
  for (const pool of ["elevator", "twisters", "scn:interview"]) {
    const n = F.entries(F.blank(), pool).length;
    const first = drawMany(F.blank(), pool, n);
    assert.equal(new Set(first.got).size, n, pool);
    const second = drawMany(first.state, pool, n, T + 1000);
    assert.equal(new Set(second.got).size, n, pool + " second round");
    assert.notEqual(second.got[0], first.got[n - 1], "no back-to-back repeat across rounds");
    assert.equal(second.state.pools[pool].c, 1);
  }
});

test("drawing never changes the state it was given", () => {
  const s = F.blank();
  const before = JSON.stringify(s);
  F.draw(s, "words", T);
  F.today(s, KEY, T);
  F.setSkip(s, "abc", true, T);
  assert.equal(JSON.stringify(s), before);
});

test("a skipped line stays away until it is brought back", () => {
  const all = F.entries(F.blank(), "elevator");
  const gone = all[0].id;
  const s = F.setSkip(F.blank(), gone, true, T);
  assert.ok(!drawMany(s, "elevator", all.length * 2).got.includes(gone));
  assert.equal(F.available(F.restoreSkipped(s, T + 1), "elevator").length, all.length);
  let none = F.blank();
  all.forEach((e) => { none = F.setSkip(none, e.id, true, T); });
  assert.equal(F.draw(none, "elevator", T).item, null);
});

/* ---------- today ---------- */
test("the week starts on Monday", () => {
  assert.equal(F.weekKey("2030-01-07"), "2030-01-07");
  assert.equal(F.weekKey("2030-01-13"), "2030-01-07");
  assert.equal(F.weekKey("2030-01-14"), "2030-01-14");
  assert.equal(F.weekdayIndex(KEY), 2);
  assert.equal(F.weekDays(KEY).length, 7);
});

test("the daily challenge, word, twister and phrase stay put within a day", () => {
  const a = F.today(F.blank(), KEY, T);
  const b = F.today(a.state, KEY, T + 3600000);
  assert.equal(b.state, a.state, "a second look changes nothing");
  assert.deepEqual(b.today, a.today);
  const busy = drawMany(a.state, "words", 40).state;
  const c = F.today(packed(busy, "midday", T).state, KEY, T + 7200000);
  assert.equal(c.today.topic, a.today.topic);
  assert.equal(c.today.word.id, a.today.word.id);
  assert.equal(c.today.phrase.id, a.today.phrase.id);
  assert.equal(F.today(F.blank(), KEY, T + 5).today.topic, a.today.topic, "the same without any saved memory");
});

test("a year of days brings a different topic and phrase pool order every time", () => {
  let s = F.blank();
  const topics = [], themes = [], phrases = [];
  for (let i = 0; i < 371; i++) {
    const key = addDays("2030-01-07", i);
    const r = F.today(s, key, T + i * DAY);
    s = r.state;
    topics.push(r.today.topic);
    phrases.push(r.today.phrase.id);
    if (r.today.index === 0) themes.push(r.today.theme.name);
    assert.equal(r.today.topic, r.today.theme.days[i % 7]);
  }
  assert.equal(new Set(topics).size, 371);
  assert.equal(new Set(themes).size, 53);
  assert.equal(new Set(phrases.slice(0, C.phrases.length)).size, C.phrases.length);
});

test("another phrase swaps today's phrase and survives a reload", () => {
  const a = F.today(F.blank(), KEY, T);
  const s = F.nextPhrase(a.state, KEY, T + 1);
  const b = F.today(F.sanitize(JSON.parse(JSON.stringify(s))), KEY, T + 2);
  assert.notEqual(b.today.phrase.id, a.today.phrase.id);
  assert.equal(b.today.topic, a.today.topic);
});

/* ---------- backup and storage ---------- */
test("memory survives a round trip through a backup file", () => {
  let s = F.today(F.blank(), KEY, T).state;
  s = drawMany(s, "sentences", 12).state;
  s = packed(s, "backup", T).state;
  s = F.setAuto(F.setSkip(s, s.pools.sentences.ids[0], true, T), false, T);
  const back = F.sanitize(JSON.parse(JSON.stringify(s)));
  assert.equal(F.stable(back), F.stable(s));
  assert.equal(F.stable(F.sanitize(back)), F.stable(back));
});

test("unrelated or damaged data is refused or trimmed", () => {
  for (const junk of [null, 5, "x", [], {}, { v: 2, pools: {} }, { sessions: [] }]) assert.equal(F.sanitize(junk), null);
  const s = F.sanitize({ v: 1, pools: { nope: { ids: ["a"] }, words: { c: -4, ids: ["ok1", 7, "<b>", "ok1"] } },
    packs: [{ id: "../x", at: 1 }, { id: "pkabc", at: T, topics: [{ cat: "story", text: "<img src=x onerror=1> hello there" }] }], skip: { "BAD!": { on: 1 } }, tryAt: "no" });
  assert.deepEqual(Object.keys(s.pools), ["words"]);
  assert.deepEqual(s.pools.words, { c: 0, at: 0, last: "", ids: ["ok1"] });
  assert.deepEqual(s.packs, []);
  assert.deepEqual(s.skip, {});
  assert.equal(s.tryAt, 0);
});

test("the app exports the memory, imports it only when the file has it, and erases it", () => {
  assert.match(html, /version: 6,/);
  assert.match(html, /fresh: FR\.exportData\(\)/);
  assert.ok(html.includes("d.fresh ? FRESH.sanitize(d.fresh) : null"));
  assert.ok(html.includes("if (fresh) FR.importData(fresh);"));
  assert.ok(html.includes("FR.eraseLocal();"));
});

/* ---------- two devices ---------- */
test("merging two devices keeps what both have seen, in either order, and settles", () => {
  const a = drawMany(F.blank(), "words", 5).state;
  const b = F.setSkip(drawMany(packed(F.blank(), "b", T + 5).state, "words", 5, T + 50).state, "abc", true, T);
  const ab = F.merge(a, b), ba = F.merge(b, a);
  assert.equal(F.stable(ab), F.stable(ba));
  assert.equal(F.stable(F.merge(ab, a)), F.stable(ab));
  assert.equal(F.stable(F.merge(ab, ab)), F.stable(ab));
  a.pools.words.ids.concat(b.pools.words.ids).forEach((id) => assert.ok(ab.pools.words.ids.includes(id)));
  assert.equal(ab.packs.length, 1);
  assert.ok(F.isSkipped(ab, "abc"));
});

test("on one day the first choice wins; a new round, a newer switch and a later try win", () => {
  const early = F.today(F.blank(), KEY, T).state;
  const late = { ...early, day: { ...early.day, at: T + 99, word: "zzz" } };
  assert.equal(F.merge(late, early).day.word, early.day.word);
  assert.equal(F.merge(early, F.nextPhrase(early, KEY, T + 1)).day.rev, 1);
  const round = { ...F.blank(), pools: { words: { c: 1, at: 1, last: "b", ids: ["b"] } } };
  const old = { ...F.blank(), pools: { words: { c: 0, at: 9, last: "a", ids: ["a", "c"] } } };
  assert.deepEqual(F.merge(old, round).pools.words.ids, ["b"]);
  const off = F.setAuto(F.blank(), false, T);
  assert.equal(F.merge(off, F.blank()).auto.on, false);
  assert.equal(F.merge(F.claim(off, T), F.claim(off, T + 7)).tryAt, T + 7);
});

/* ---------- the weekly pack ---------- */
test("a good reply becomes a pack, and invented targets are dropped", () => {
  const { pack } = packed(F.blank(), "good", T);
  assert.equal(pack.topics.length, 2);
  assert.equal(pack.topics[0].target, "Past tense after yesterday");
  assert.equal(pack.sentences[0].target, "");
  assert.equal(pack.phrases[0].examples.length, 2);
});

test("bad shapes, markup, links and wrong kinds are refused", () => {
  for (const junk of [null, "text", [], 4, {}, { topics: "none" }]) assert.equal(F.parsePack(junk, F.blank(), [], T), null);
  const p = F.parsePack(rawPack("strict", {
    topics: [
      { cat: "poetry", text: "A topic in a category that does not exist." },
      { cat: "story", text: "<script>alert(1)</script> tell me a story" },
      { cat: "story", text: "Visit https://example.com and talk about it." },
      { cat: "story", text: "short" },
      { cat: "story", text: "x".repeat(400) },
      { cat: "story", text: 12345 },
      null,
      { cat: "story", text: "Tell about the one topic here that is fine." },
    ],
    twisters: [{ level: "extreme", text: "Forty frogs flip flat fish." }],
    phrases: [{ phrase: "half a phrase", meaning: "only one example", examples: ["Just one example here."] }],
    scenarios: [{ scene: "moon", text: "Say hello to the moon properly." }, { scene: "meeting", text: "Open the meeting with one clear aim." }],
    sentences: [{ text: "One plain sentence to read aloud carefully." }, { text: "Another plain sentence to read aloud slowly." }, { text: "A third plain sentence to read aloud calmly." }, { text: "A fourth plain sentence to read aloud today." }],
  }), F.blank(), [], T);
  assert.deepEqual(p.topics.map((t) => t.text), ["Tell about the one topic here that is fine."]);
  assert.equal(p.twisters.length, 0);
  assert.equal(p.phrases.length, 0);
  assert.equal(p.scenarios.length, 1);
});

test("repeats of the library, of earlier packs and inside one reply are dropped", () => {
  const { state } = packed(F.blank(), "first", T);
  assert.equal(F.parsePack(rawPack("first"), state, [], T + 1), null, "the same pack again adds nothing");
  const p = F.parsePack(rawPack("second", {
    topics: [
      { cat: "story", text: C.story[0] },
      { cat: "opinion", text: C.themes[0].days[0].toUpperCase() },
      { cat: "opinion", text: "A brand new question that nobody has asked?" },
      { cat: "story", text: "a brand new question, that nobody has asked" },
    ],
    phrases: [{ phrase: "Call it a day", meaning: "stop working", examples: ["Let us call it a day.", "We called it a day."] }],
    sentences: [{ text: "A second sample sentence to read aloud." }, { text: "Another second sample sentence to read." }, { text: "One more second sample sentence here." }],
  }), state, [], T + 1);
  assert.equal(p.topics.length, 1);
  assert.equal(p.phrases.length, 0);
});

test("sizes are capped, a huge reply is refused and only a few packs are kept", () => {
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const p = F.parsePack({
    topics: many(30, (i) => ({ cat: "story", text: `Tell about invented event number ${i} in detail.` })),
    sentences: many(30, (i) => ({ text: `Invented sentence number ${i} for reading aloud.` })),
    focus: "f".repeat(500),
  }, F.blank(), [], T);
  assert.equal(p.topics.length, CFG.max.topics);
  assert.equal(p.sentences.length, CFG.max.sentences);
  assert.equal(p.focus, "");
  assert.equal(F.parsePack(rawPack("big", { junk: "x".repeat(50000) }), F.blank(), [], T), null);
  let s = F.blank();
  for (let i = 0; i < CFG.keepPacks + 4; i++) s = packed(s, "n" + i, T + i * 1000).state;
  assert.equal(s.packs.length, CFG.keepPacks);
  assert.equal(s.packs[0].at, T + (CFG.keepPacks + 3) * 1000);
});

test("new pack lines are shown first and tagged for a week", () => {
  const { state, pack } = packed(F.blank(), "tagged", T);
  const r = F.draw(state, "twisters", T + 1);
  assert.equal(r.item.packId, pack.id);
  assert.ok(F.isNew(state, r.item, T + 6 * DAY));
  assert.ok(!F.isNew(state, r.item, T + (CFG.newDays + 1) * DAY));
  assert.ok(!F.isNew(packed(state, "later", T + DAY).state, r.item, T + DAY), "only the newest pack is new");
  assert.notEqual(F.draw(r.state, "twisters", T + 2).item.id, r.item.id);
});

/* ---------- when Claude may be asked ---------- */
const env = { sample: true, synced: true, online: true };
test("the automatic request needs the switch, a connection and a synced record", () => {
  const s = F.blank();
  assert.ok(F.autoDue(s, T, env));
  for (const k of Object.keys(env)) assert.ok(!F.autoDue(s, T, { ...env, [k]: false }), k);
  assert.ok(!F.autoDue(F.setAuto(s, false, T), T, env));
});

test("at most one automatic request per interval, whether it worked or not", () => {
  const tried = F.claim(F.blank(), T);
  assert.ok(!F.autoDue(tried, T + 1, env), "no retry after a failure");
  assert.ok(!F.autoDue(tried, T + CFG.packDays * DAY - 1, env));
  assert.ok(F.autoDue(tried, T + CFG.packDays * DAY, env));
  const got = packed(F.blank(), "due", T).state;
  assert.ok(!F.autoDue(got, T + 2 * DAY, env));
  assert.ok(F.autoDue(got, T + 8 * DAY, env));
});

test("the app records the try before asking, and never asks from a timer", () => {
  const ui = html.split("var FRESH_KEY")[1].split("/* ================= Tabs and sub-sections")[0];
  assert.ok(ui.indexOf("FRESH.claim(state") < ui.indexOf("sample.json("));
  assert.ok(ui.includes("autoChecked = true;"));
  assert.equal(ui.split("sample.json(").length, 2);
  assert.equal(ui.split("generate(true)").length, 2);
  assert.doesNotMatch(ui, /setInterval|setTimeout\([^)]*generate/);
});

test("only a small, named part of the coach data is sent", () => {
  const coach = {
    profile: { level: "B2", goal: "clearer updates", about: "Works in a shop.", helpLang: "Hindi" },
    mistakes: Array.from({ length: 20 }, (_, i) => ({ title: "Mistake " + i, example: "said " + i, score: (i % 9) + 1, count: i })),
    phrases: Array.from({ length: 30 }, (_, i) => ({ text: "phrase " + i, score: (i % 9) + 1, status: "practised" })).concat([{ text: "waiting phrase", status: "queued" }]),
    log: [{ secret: "history" }], feedback: { said: "private sentence" },
  };
  const ex = F.coachExtract(coach);
  assert.equal(ex.mistakes.length, CFG.send.mistakes);
  assert.equal(ex.phrases.length, CFG.send.phrases);
  assert.equal(ex.mistakes[0].score, 9);
  const prompt = F.promptPack(F.blank(), ex, KEY);
  assert.ok(prompt.includes("clearer updates") && prompt.includes(ex.mistakes[0].title));
  assert.ok(!/private sentence|history"|waiting phrase|Hindi/.test(prompt));
  assert.equal(F.promptPack(F.blank(), ex, "2030-01-11"), prompt, "stable within a week");
  assert.ok(F.promptPack(F.blank(), F.coachExtract(null), KEY).includes("no coach history"));
});

test("the privacy notes say what the weekly pack sends and follow the configured interval", () => {
  const info = html.split("    info: [")[1].split("\n    ],")[0];
  assert.match(info, /Weekly pack \(Claude version only\)/);
  assert.match(info, /\{days\}/);
  assert.match(info, new RegExp(`up to ${CFG.send.mistakes} tracked mistakes`));
  assert.match(info, new RegExp(`and ${CFG.send.phrases} phrases`));
});
