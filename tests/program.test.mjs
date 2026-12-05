// Unit tests for the 28-day program logic in index.html.
// Run:  node --test tests/
// No dependencies: the block between @pg-pure markers is evaluated on its own.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const block = html.split("/* @pg-pure-start */")[1]?.split("/* @pg-pure-end */")[0];
assert.ok(block, "pure block markers missing in index.html");
const P = new Function(block + "\nreturn PG;")();

test("reading score is 100% for an exact reading, ignoring case and punctuation", () => {
  const r = P.readScore("She weighs the flour, then waits.", "she weighs the flour then waits");
  assert.equal(r.pct, 100);
  assert.equal(r.total, 6);
});

test("reading score drops for missed and wrong words but not for extra words", () => {
  const r = P.readScore("one two three four five", "one um two tree four five");
  assert.equal(r.matched, 4);
  assert.equal(r.pct, 80);
});

test("reading score treats digits as words and apostrophes as optional", () => {
  assert.equal(P.readScore("the first of two don't", "the 1st of 2 dont").pct, 100);
});

test("reading score is 0 when nothing was heard", () => {
  assert.equal(P.readScore("a b c", "").pct, 0);
});

test("fillers and hedges are counted once each, longest phrase first", () => {
  const c = P.countPhrases("um I think maybe we should sorry does that make sense");
  const names = c.found.map((f) => f.phrase).sort();
  assert.deepEqual(names, ["does that make sense", "i think maybe", "sorry", "um"]);
  assert.equal(c.total, 4);
  assert.equal(c.fillers, 1);
  assert.equal(c.hedges, 3);
  assert.equal(c.words, 11);
});

test("rate per 100 words is withheld for very short takes", () => {
  assert.equal(P.countPhrases("um yes").rate, null);
  const long = ("um " + "word ".repeat(19)).trim();
  assert.equal(P.countPhrases(long).rate, 5);
});

test("'like' and 'kind of' are skipped in their ordinary meanings", () => {
  assert.equal(P.countPhrases("I like tea and it looks like rain").total, 0);
  assert.equal(P.countPhrases("what kind of bread is that").total, 0);
  assert.equal(P.countPhrases("it was like really big").total, 1);
  assert.equal(P.countPhrases("it was kind of big").total, 1);
});

const lower = { id: "x", better: "low", floor: 1 };

test("a change counts only when it exceeds the day 0 spread", () => {
  const base = [10, 12, 14]; // mean 12, spread 4
  assert.equal(P.verdict(lower, base, 9).status, "within");
  assert.equal(P.verdict(lower, base, 8).status, "within"); // exactly the spread
  const v = P.verdict(lower, base, 7);
  assert.equal(v.status, "beyond");
  assert.equal(v.good, true);
  assert.equal(P.verdict(lower, base, 17).good, false);
});

test("a zero spread still needs to clear the measurement floor", () => {
  assert.equal(P.verdict(lower, [3, 3, 3], 2).status, "within");
  assert.equal(P.verdict(lower, [3, 3, 3], 1).status, "beyond");
});

test("verdict needs three baseline values and a current value", () => {
  assert.equal(P.verdict(lower, [3, 3], 1).status, "nobase");
  assert.equal(P.verdict(lower, [3, null, 3], 1).status, "nobase");
  assert.equal(P.verdict(lower, [3, 3, 3], null).status, "nodata");
});

test("pace is judged by distance from the 130-160 range", () => {
  const pace = { id: "wpm", better: "band", band: [130, 160], floor: 5 };
  assert.equal(P.verdict(pace, [190, 192, 188], 155).good, true);
  assert.equal(P.verdict(pace, [140, 142, 141], 100).good, false);
  assert.equal(P.verdict(pace, [133, 134, 135], 155).good, null);
});

test("neutral metrics are never labelled good or bad", () => {
  assert.equal(P.verdict({ better: "none", floor: 1 }, [5, 5, 5], 12).good, null);
});

test("one lesson unlocks per calendar day after day 0, capped at 28", () => {
  assert.equal(P.unlocked(null, "2026-03-01"), 0);
  assert.equal(P.unlocked("2026-03-01", "2026-03-01"), 0);
  assert.equal(P.unlocked("2026-03-01", "2026-03-02"), 1);
  assert.equal(P.unlocked("2026-03-28", "2026-04-02"), 5); // across month end and DST
  assert.equal(P.unlocked("2026-03-01", "2026-09-01"), 28);
  assert.equal(P.unlocked("2026-03-10", "2026-03-01"), 0);
});

test("checkpoints open on their day, close when the next opens, day 28 stays open", () => {
  const s = P.emptyState();
  assert.equal(P.checkpointStatus(s, 0, "2026-03-01"), "due");
  assert.equal(P.checkpointStatus(s, 7, "2026-03-01"), "locked");
  const started = { ...s, startDate: "2026-03-01", checkpoints: { 0: { takes: [{}, {}, {}], discarded: 0 } } };
  assert.equal(P.checkpointStatus(started, 0, "2026-03-02"), "done");
  assert.equal(P.checkpointStatus(started, 7, "2026-03-07"), "locked");
  assert.equal(P.checkpointStatus(started, 7, "2026-03-08"), "due");
  assert.equal(P.checkpointStatus(started, 7, "2026-03-15"), "missed");
  assert.equal(P.checkpointStatus(started, 28, "2026-06-01"), "due");
});

test("adding a take returns a new state and starts the program on the third day 0 take", () => {
  const s0 = P.emptyState();
  const t = (date) => ({ date, m: {} });
  const s1 = P.addTake(s0, 0, t("2026-03-01"));
  const s2 = P.addTake(s1, 0, t("2026-03-01"));
  assert.equal(s2.startDate, null);
  const s3 = P.addTake(s2, 0, t("2026-03-02"));
  assert.equal(s3.startDate, "2026-03-02");
  assert.equal(s0.checkpoints[0], undefined, "input must not be mutated");
  assert.equal(P.addTake(s3, 0, t("2026-03-03")).checkpoints[0].takes.length, 3);
});

test("certificate needs 24 lessons plus the day 0 and day 28 checkpoints", () => {
  const lessons = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { date: "2026-03-02" }]));
  const full = { takes: [{}, {}, {}], discarded: 0 };
  const base = { ...P.emptyState(), checkpoints: { 0: full, 28: { takes: [{}], discarded: 0 } } };
  assert.equal(P.certificateStatus({ ...base, lessons: lessons(23) }).eligible, false);
  assert.equal(P.certificateStatus({ ...base, lessons: lessons(24) }).eligible, true);
  assert.equal(P.certificateStatus({ ...base, checkpoints: { 0: full }, lessons: lessons(28) }).eligible, false);
});

// Build fake analysis windows: segments of [seconds, level], 0.032 s per window.
const HOP = 0.032;
const windows = (segs) => segs.flatMap(([sec, rms]) => Array.from({ length: Math.round(sec / HOP) }, () => rms));

test("audio stats ignore leading and trailing silence and find long pauses", () => {
  const rms = windows([[3, 0.001], [5, 0.1], [0.8, 0.001], [5, 0.1], [2.5, 0.001], [5, 0.1], [4, 0.001]]);
  const a = P.audioStats(rms, HOP, []);
  assert.ok(Math.abs(a.speechStart - 3) < 0.1);
  assert.ok(Math.abs(a.span - 18.3) < 0.2);
  assert.equal(a.pauseCount, 2);
  assert.equal(a.longPauses, 1);
  assert.equal(a.phraseStarts.length, 3);
  assert.ok(Math.abs(a.volDb - -20) < 0.1);
});

test("audio stats still find pauses when speech fills most of the take", () => {
  const rms = windows([[20, 0.1], [1, 0.002], [20, 0.08]]);
  assert.equal(P.audioStats(rms, HOP, []).pauseCount, 1);
});

test("silence produces no usable result", () => {
  assert.equal(P.audioStats(windows([[10, 0.0005]]), HOP, []), null);
});

test("pitch variety is measured in semitones and ignores octave errors", () => {
  const rms = windows([[5, 0.1]]);
  const flat = Array(40).fill(120);
  assert.equal(P.audioStats(rms, HOP, flat).pitchSt, 0);
  const withGlitch = flat.concat([400, 399]);
  assert.equal(P.audioStats(rms, HOP, withGlitch).pitchSt, 0);
  assert.equal(P.audioStats(rms, HOP, [120, 121]).pitchSt, null);
});

test("sentences to the point counts phrases that began before the mark", () => {
  assert.equal(P.phrasesBefore([1, 6, 12], 7), 2);
  assert.equal(P.phrasesBefore([1, 6, 12], 0.5), 1);
});

test("imported program data is cleaned and junk is rejected", () => {
  assert.equal(P.sanitize(null), null);
  assert.equal(P.sanitize({ v: 99 }), null);
  const s = P.sanitize({
    v: 1, startDate: "nonsense", name: "x".repeat(200),
    checkpoints: { 0: { takes: [{ date: "2026-03-01", m: { read: 90, wpm: "fast", bogus: 1 } }, { date: "bad" }] }, 5: { takes: [] } },
    lessons: { 1: { date: "2026-03-02", durSec: 300, fix: "y".repeat(500) }, 99: { date: "2026-03-02" } },
    codes: { "0:read": "AB12", "0:point": "<img>" }
  });
  assert.equal(s.startDate, null);
  assert.equal(s.name.length, 60);
  assert.equal(s.checkpoints[0].takes.length, 1);
  assert.equal(s.checkpoints[0].takes[0].m.read, 90);
  assert.equal(s.checkpoints[0].takes[0].m.wpm, null);
  assert.equal("bogus" in s.checkpoints[0].takes[0].m, false);
  assert.equal(s.checkpoints[5], undefined);
  assert.equal(s.lessons[1].fix.length, 160);
  assert.equal(s.lessons[99], undefined);
  assert.deepEqual(s.codes, { "0:read": "AB12" });
});

test("a valid state survives a backup round trip", () => {
  let s = P.emptyState();
  for (let i = 0; i < 3; i++) s = P.addTake(s, 0, { date: "2026-03-01", ts: i, hasTranscript: true, reached: true, device: { mic: "Built-in", browser: "Chrome" }, m: { read: 91, rate: 4.2, pointSec: 12 } });
  const back = P.sanitize(JSON.parse(JSON.stringify(s)));
  assert.equal(back.startDate, "2026-03-01");
  assert.equal(back.checkpoints[0].takes[2].m.rate, 4.2);
  assert.equal(back.checkpoints[0].takes[2].device.browser, "Chrome");
});

test("WAV export has a correct header and no extra metadata", () => {
  const buf = P.encodeWav(new Float32Array([0, 0.5, -0.5, 2]), 48000);
  const v = new DataView(buf);
  const tag = (o) => String.fromCharCode(...new Uint8Array(buf, o, 4));
  assert.equal(tag(0), "RIFF");
  assert.equal(tag(8), "WAVE");
  assert.equal(tag(36), "data");
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(buf.byteLength, 44 + 8);
  assert.equal(v.getInt16(50, true), 32767); // clipped
});

test("the program has 28 distinct lessons of five one-minute rounds", () => {
  const src = html.split("/* @pg-content-start */")[1].split("/* @pg-content-end */")[0];
  const C = new Function(src + "\nreturn { LESSONS: PG_LESSONS, MOVES: PG_MOVES, PASSAGE: PG_PASSAGE, TOPICS: PG_TOPICS, WEEKS: PG_WEEKS };")();
  assert.equal(C.LESSONS.length, 28);
  assert.equal(C.WEEKS.length, 4);
  assert.equal(new Set(C.LESSONS.map((l) => l.title)).size, 28);
  const rounds = C.LESSONS.flatMap((l) => l.rounds);
  assert.equal(new Set(rounds).size, 140);
  for (const l of C.LESSONS) {
    assert.equal(l.rounds.length, 5, l.title);
    assert.equal(l.warm.length, 4, l.title);
    l.warm.forEach((id) => assert.ok(C.MOVES[id], l.title + " warm-up " + id));
    assert.ok(l.aim && l.check, l.title);
  }
  assert.equal(C.TOPICS.length, 7);
  // The checkpoint passage must never appear in daily drills.
  const everythingElse = html.replace(C.PASSAGE, "").toLowerCase();
  assert.equal(html.split(C.PASSAGE).length - 1, 1);
  for (const sentence of C.PASSAGE.split(/(?<=[.])\s+/).filter((s) => s.split(" ").length > 3)) {
    assert.ok(!everythingElse.includes(sentence.toLowerCase()), "passage sentence reused: " + sentence);
  }
});

/* ---- Practice tab filler count (shares the phrase matcher with the program) ---- */
const practiceList = JSON.parse(html.match(/var FILLERS = (\[[^\]]*\]);\n\n  \/\* =+ Grammar/)[1]);
const marked = (text) => P.markFillers(text, practiceList);
const hits = (r) => r.segments.filter((s) => s.kind === "filler").map((s) => s.text);

test("two-word fillers are counted and highlighted as one each", () => {
  const r = marked("Um, you know, I mean it was kind of long, sort of.");
  assert.equal(r.count, 5);
  assert.deepEqual(hits(r), ["Um", "you know", "I mean", "kind of", "sort of"]);
});

test("every counted filler has exactly one highlight and the text is left intact", () => {
  const text = "so, like, you  know... uh <b> & \"quotes\" er you know";
  const r = marked(text);
  assert.equal(r.count, hits(r).length);
  assert.equal(r.count, 5);
  assert.equal(r.segments.map((s) => s.text).join(""), text);
});

test("Practice count follows the same ordinary-use exceptions as the program", () => {
  assert.equal(marked("I like what kind of person you are").count, 0);
  assert.equal(marked("you knowledge likely umbrella").count, 0);
  assert.equal(marked("").count, 0);
});

test("Practice keeps its own filler list and does not count hedges it never counted", () => {
  assert.equal(marked("maybe sorry I think basically").count, 0);
});

test("repeated words are underlined unless they are already marked as fillers", () => {
  const r = marked("the the plan um um");
  assert.deepEqual(r.segments.filter((s) => s.kind === "repeat").map((s) => s.text), ["the"]);
  assert.equal(r.count, 2);
});

test("no screen claims that nothing is uploaded", () => {
  const manifest = readFileSync(new URL("../manifest.json", import.meta.url), "utf8");
  assert.doesNotMatch(html, /nothing is uploaded|happen locally/i);
  assert.doesNotMatch(manifest, /\blocal/i);
  const info = html.split("    info: [")[1].split("\n    ],")[0];
  assert.match(info, /speech recognition/i);
  assert.match(info, /Google/);
  assert.match(info, /Microsoft/);
  assert.match(info, /Anthropic/);
  assert.match(info, /Google Fonts/);
});

test("privacy notes sit behind one header button, not in a page footer", () => {
  assert.doesNotMatch(html, /foot-note|<footer/);
  assert.equal(html.split('id="info-btn"').length, 2);
  assert.equal(html.split("may send audio").length, 2);
});
