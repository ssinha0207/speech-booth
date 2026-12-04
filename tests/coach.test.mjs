// Unit tests for the English coach's scoring, review scheduling and honesty rules.
// Run:  node --test tests/*.test.mjs
// All sample data here is invented for testing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const block = html.split("/* @coach-pure-start */")[1]?.split("/* @coach-pure-end */")[0];
assert.ok(block, "coach pure block markers missing in index.html");
const C = new Function(block + "\nreturn CO;")();

const DAY = 86400000;
const T = new Date(2030, 0, 10, 12).getTime();
const first = () => 0;

const seed = (extra = {}) => C.sanitize({
  rev: 1, updatedAt: T - DAY, lessonNo: 4, currentId: "p-new",
  review: { every: 5, nextAt: 8 },
  phrases: [
    { id: "p-a", text: "call it a day", score: 6, status: "practised" },
    { id: "p-b", text: "hit the road", score: 2, status: "practised", pairs: ["p-c"] },
    { id: "p-c", text: "hit the sack", score: 4, status: "practised", pairs: ["p-b"] },
    { id: "p-new", text: "under the weather", num: 4, score: null, status: "teaching" },
  ],
  mistakes: [
    { id: "m-1", title: "Past tense after yesterday", score: 5, count: 2 },
    { id: "m-w", title: "Much with countable nouns", score: "watch" },
  ],
  ...extra,
});

const lessonRaw = (phrase) => ({
  phrase, meaning: "m", simple: "A tiny story.", picture: "x",
  examples: { work: "w", friend: "f", family: "fa" }, task: "Tell me one.",
});
const rated = (state, o = {}) => C.parseRating({ rating: 8, usedPhrase: true, verdict: "Fine.", fixes: [], mistakes: [], correct: [], ...o }, state);

test("the app ships with an empty coach: no phrases, mistakes or profile", () => {
  const b = C.blank();
  assert.deepEqual(b.phrases, []);
  assert.deepEqual(b.mistakes, []);
  assert.deepEqual(b.profile, { about: "", level: "", goal: "", helpLang: "" });
  assert.equal(b.review.nextAt, 10);
  assert.ok(C.isPristine(b));
});

test("sanitize rejects unrelated data and clamps scores to 1-10", () => {
  assert.equal(C.sanitize({ sessions: [] }), null);
  assert.equal(C.sanitize(null), null);
  const s = C.sanitize({ phrases: [{ text: "a", score: 44 }, { text: "b", score: -3 }, { text: "" }], mistakes: [{ title: "t", score: "watch" }] });
  assert.deepEqual(s.phrases.map((p) => p.score), [10, 1]);
  assert.equal(s.mistakes[0].watch, true);
  assert.equal(s.mistakes[0].score, null);
});

test("sanitize is stable: saving and loading changes nothing", () => {
  const once = seed();
  assert.deepEqual(C.sanitize(JSON.parse(JSON.stringify(once))), once);
});

test("a synced copy beats an untouched device, and otherwise the newer edit wins", () => {
  assert.equal(C.newer(C.blank(), seed()), "remote");
  assert.equal(C.newer(seed({ updatedAt: T + 5 }), seed()), "local");
  assert.equal(C.newer(seed(), seed({ updatedAt: T + 5 })), "remote");
  assert.equal(C.newer(seed(), null), "local");
  assert.equal(C.newer(seed(), seed()), "same");
});

test("teaching a new phrase gives it the next number; re-teaching keeps it", () => {
  const s = seed();
  const same = C.startLesson(s, C.parseLesson(lessonRaw("ignored"), s, "under the weather"), T);
  assert.equal(same.lessonNo, 4);
  const next = C.startLesson(s, C.parseLesson(lessonRaw("once in a blue moon"), s, null), T);
  assert.equal(next.lessonNo, 5);
  assert.equal(C.currentPhrase(next).num, 5);
  assert.equal(next.phrases.length, s.phrases.length + 1);
  assert.equal(s.phrases.length, 4, "input state is not mutated");
});

test("an incomplete lesson reply is refused", () => {
  const raw = lessonRaw("x"); delete raw.examples.family;
  assert.equal(C.parseLesson(raw, seed(), null), null);
});

test("a queued phrase is taught before a new one is asked for", () => {
  const s = C.addPhrase(seed(), "spill the beans", T);
  assert.equal(C.nextQueued(s).text, "spill the beans");
  assert.equal(C.addPhrase(s, "Spill the beans!", T), null);
});

test("ratings are capped when mistakes are present or the phrase is missing", () => {
  assert.equal(C.capRating(10, true, 0), 10);
  assert.equal(C.capRating(10, true, 1), 8);
  assert.equal(C.capRating(10, true, 3), 6);
  assert.equal(C.capRating(10, false, 0), 5);
  assert.equal(C.capRating(0, true, 0), 1);
  assert.equal(C.parseRating({ verdict: "no number" }, seed()), null);
});

test("pronunciation, stress and pace never reach the trackers or the fixes", () => {
  const r = rated(seed(), {
    verdict: "Good idea. Your pronunciation was clear.",
    fixes: [{ category: "stress", point: "Stress the word weather." }, { category: "grammar", point: "Say went." }],
    mistakes: [{ id: null, title: "Weak th sound", category: "pronunciation" }],
  });
  assert.equal(r.fixes.length, 1);
  assert.equal(r.mistakes.length, 0);
  assert.deepEqual(r.tips, ["Stress the word weather."]);
  assert.equal(r.verdict, "Good idea.");
});

test("claims to have heard the learner are removed from tips and verdicts", () => {
  const r = rated(seed(), { verdict: "I heard you clearly.", sayTips: ["You sounded rushed.", "Try a short pause before the phrase."] });
  assert.equal(r.verdict, "");
  assert.deepEqual(r.tips, ["Try a short pause before the phrase."]);
});

test("only a few new mistakes are accepted per answer, and unknown ids are ignored", () => {
  const r = rated(seed(), { mistakes: [{ title: "n1" }, { title: "n2" }, { title: "n3" }, { id: "m-1", title: "x" }, { id: "m-1" }], correct: ["nope", "m-1", "m-w"] });
  assert.deepEqual(r.mistakes.map((m) => m.title), ["n1", "n2", "Past tense after yesterday"]);
  assert.deepEqual(r.correct, ["m-w"], "a mistake cannot also count as correct");
});

test("first practice scores a new phrase between 3 and 9", () => {
  const s = seed();
  const score = (rating, usedPhrase = true) => C.currentPhrase(C.applySentence(s, rated(s, { rating, usedPhrase }), "x", T)).score;
  assert.equal(score(10), 3);
  assert.equal(score(6), 5);
  assert.equal(score(1), 9);
  assert.equal(score(9, false), 9);
});

test("sentences improve a score once a day, slips always count, and never reach 1", () => {
  let s = C.applySentence(seed(), rated(seed(), { rating: 8 }), "x", T);       // first practice: 3
  s = C.applySentence(s, rated(s, { rating: 10 }), "x", T + 1000);
  assert.equal(C.currentPhrase(s).score, 3, "same day, no second gain");
  s = C.applySentence(s, rated(s, { rating: 10 }), "x", T + DAY);
  assert.equal(C.currentPhrase(s).score, 2);
  s = C.applySentence(s, rated(s, { rating: 10 }), "x", T + 2 * DAY);
  assert.equal(C.currentPhrase(s).score, 2, "practice sentences stop at 2");
  s = C.applySentence(s, rated(s, { rating: 2 }), "x", T + 2 * DAY + 5);
  assert.equal(C.currentPhrase(s).score, 4);
});

test("repeat mistakes are marked and cost more the second time running", () => {
  const s = seed();
  const slip = (st) => rated(st, { fixes: [{ category: "grammar", point: "Use went.", mistakeId: "m-1" }], mistakes: [{ id: "m-1" }] });
  const r = slip(s);
  assert.equal(r.fixes[0].repeat, true);
  const a = C.applySentence(s, r, "x", T);
  assert.equal(C.byId(a.mistakes, "m-1").score, 6);
  const b = C.applySentence(a, slip(a), "x", T + 5);
  assert.equal(C.byId(b.mistakes, "m-1").score, 8);
  assert.equal(C.byId(b.mistakes, "m-1").count, 4);
});

test("a watched mistake stays watched until there is evidence", () => {
  let s = seed();
  s = C.applySentence(s, rated(s, { correct: ["m-w"] }), "x", T);
  s = C.applySentence(s, rated(s, { correct: ["m-w"] }), "x", T + 5);
  assert.equal(C.byId(s.mistakes, "m-w").watch, true);
  s = C.applySentence(s, rated(s, { correct: ["m-w"] }), "x", T + 9);
  assert.equal(C.byId(s.mistakes, "m-w").score, 3);
  const slipped = C.applySentence(seed(), rated(seed(), { mistakes: [{ id: "m-w" }] }), "x", T);
  assert.equal(C.byId(slipped.mistakes, "m-w").score, 5);
  assert.equal(C.byId(slipped.mistakes, "m-w").watch, false);
});

test("a new mistake is added to the tracker automatically", () => {
  const s = seed();
  const a = C.applySentence(s, rated(s, { mistakes: [{ title: "Missing plural s", said: "two cat" }] }), "x", T);
  const m = a.mistakes.find((x) => x.title === "Missing plural s");
  assert.equal(m.score, 6);
  assert.equal(m.count, 1);
});

test("undo takes back the latest change, then the one before", () => {
  const s = seed();
  const a = C.applySentence(s, rated(s, { mistakes: [{ title: "Missing plural s" }] }), "one", T);
  const b = C.applySentence(a, rated(a, { mistakes: [{ id: "m-1" }] }), "two", T + 5);
  const u1 = C.undo(b, T + 10).state;
  assert.deepEqual(u1.phrases, a.phrases);
  assert.deepEqual(u1.mistakes, a.mistakes);
  assert.equal(u1.feedback.said, "one");
  const u2 = C.undo(u1, T + 11).state;
  assert.deepEqual(u2.phrases, s.phrases);
  assert.deepEqual(u2.mistakes, s.mistakes);
  assert.equal(u2.feedback, null);
  assert.equal(C.undo(u2, T + 12), null);
  assert.ok(u2.updatedAt > b.updatedAt, "an undo still counts as the newest edit");
});

test("a review comes due when the chosen phrase number has been practised", () => {
  let s = seed({ lessonNo: 8, phrases: seed().phrases.map((p) => (p.id === "p-new" ? { ...p, num: 8 } : p)) });
  assert.equal(C.practisedNo(s), 7);
  assert.equal(C.reviewDue(s), false);
  s = C.applySentence(s, rated(s), "x", T);
  assert.equal(C.practisedNo(s), 8);
  assert.equal(C.reviewDue(s), true);
});

test("a taught but unpractised phrase is remembered when another is practised", () => {
  const s = seed();
  const other = C.startLesson(s, C.parseLesson(lessonRaw("x"), s, "call it a day"), T);
  assert.equal(C.pendingPhrase(other).id, "p-new");
  assert.equal(C.practisedNo(other), 3);
  const done = C.applySentence(s, rated(s), "x", T);
  assert.equal(C.pendingPhrase(done), null);
  assert.equal(C.practisedNo(done), 4);
});

test("review rounds skip phrases near 1 but bring in confusable partners", () => {
  const q = C.buildQueue(seed(), first);
  const ids = q.map((i) => i.pid);
  assert.ok(ids.includes("p-a") && ids.includes("p-c"));
  assert.ok(ids.includes("p-b"), "partner of p-c is asked too");
  assert.equal(Math.abs(ids.indexOf("p-b") - ids.indexOf("p-c")), 1);
  assert.ok(!ids.includes("p-new"), "unpractised phrases are not reviewed");
  q.forEach((it, i) => { if (i) assert.notEqual(it.type, q[i - 1].type); });
  const alone = seed({ phrases: [{ id: "z", text: "zed", score: 2, status: "practised" }] });
  assert.deepEqual(C.buildQueue(alone, first), []);
});

const asked = (s, now = T) => C.setQuestion(s, { text: "Q?", hint: "h" }, now);
const reviewState = () => C.startReview(seed({ review: { every: 5, nextAt: 3 } }), T, first);

test("recall in review can take a phrase to 1; a miss adds 2 and asks again", () => {
  let s = asked(reviewState());
  const item = C.reviewItem(s);
  const before = item.phrase.score, total = item.total;
  const miss = C.applyReview(s, rated(s, { recalled: false, usedPhrase: false }), "dunno", T + 1);
  assert.equal(C.byId(miss.phrases, item.phrase.id).score, before + 2);
  assert.equal(miss.review.active.queue.length, total + 1);
  const again = miss.review.active.queue.at(-1);
  assert.equal(again.pid, item.phrase.id);
  assert.notEqual(again.type, item.item.type);

  s = seed({ phrases: [{ id: "z", text: "zed", score: 3, status: "practised" }], review: { every: 5, nextAt: 3 } });
  s = C.startReview(s, T, first);
  assert.equal(s.review.active.queue[0].type, "situation");
  s = asked(s);
  const hit = C.applyReview(s, rated(s, { rating: 9, recalled: true }), "zed", T + 1);
  assert.equal(C.byId(hit.phrases, "z").score, 1);
});

test("a hint limits the gain to one point", () => {
  let s = C.useHint(asked(reviewState()), T);
  const item = C.reviewItem(s);
  const out = C.applyReview(s, rated(s, { rating: 10, recalled: true }), "x", T + 1);
  assert.equal(C.byId(out.phrases, item.phrase.id).score, item.phrase.score - 1);
});

test("mixing up two phrases raises both and remembers the pair", () => {
  let s = asked(reviewState());
  const item = C.reviewItem(s);
  const other = s.phrases.find((p) => p.id !== item.phrase.id && p.score !== null);
  const out = C.applyReview(s, rated(s, { recalled: false, mixedUpWith: other.text }), "x", T + 1);
  assert.equal(C.byId(out.phrases, other.id).score, other.score + 1);
  assert.ok(C.byId(out.phrases, item.phrase.id).pairs.includes(other.id));
});

test("finishing a due round schedules the next one a block later; ending early does not", () => {
  let s = seed({ lessonNo: 20, review: { every: 10, nextAt: 20 }, currentId: null });
  s = C.startReview(s, T, first);
  assert.equal(C.endReview(s, T + 1).review.nextAt, 20);
  let guard = 0;
  while (s.review.active && guard++ < 30) {
    s = asked(s);
    s = C.applyReview(s, rated(s, { rating: 9, recalled: true }), "x", T + guard);
  }
  assert.equal(s.review.nextAt, 30);
  assert.equal(s.review.rounds, 1);
  assert.equal(s.review.summary.missed, 0);
  assert.equal(C.reviewDue(s), false);
});

test("undo after a review answer brings the question back", () => {
  const s = asked(reviewState());
  const out = C.applyReview(s, rated(s, { rating: 9, recalled: true }), "x", T + 1);
  const back = C.undo(out, T + 2).state;
  assert.equal(back.review.active.i, 0);
  assert.equal(back.review.active.q.text, "Q?");
  assert.deepEqual(back.phrases, s.phrases);
});

test("questions that must not name the phrase have it blanked", () => {
  assert.equal(C.parseQuestion({ question: "When would you Hit the road?" }, "hit the road", "situation").text, "When would you _____?");
  assert.equal(C.hideAnswer("She lent me a hand.", "lend you a hand"), "She _____.".replace("_____", "lent me a hand"), "irregular forms are left to the prompt");
  assert.equal(C.hideAnswer("Can you give us a hand?", "give me a hand"), "Can you _____?");
  assert.match(C.parseQuestion({ question: "Explain it." }, "hit the road", "explain").text, /hit the road/);
});

test("help and tracker requests are recognised, ordinary sentences are not", () => {
  assert.equal(C.isHelpRequest("please explain in French", "French"), true);
  assert.equal(C.isHelpRequest("I study French at night school", "French"), false);
  assert.equal(C.isHelpRequest("explain in French", ""), false);
  assert.equal(C.isHelpRequest("in French please", "French"), true);
  assert.equal(C.isHelpRequest("I spoke French in the office", "French"), false);
  assert.equal(C.isTrackerRequest("show me the table in the kitchen"), false);
  assert.equal(C.isTrackerRequest("show my trackers"), true);
  assert.equal(C.isTrackerRequest("I will show you the way home"), false);
});

test("removing a phrase keeps a running review consistent", () => {
  const s = reviewState();
  const id = C.reviewItem(s).phrase.id;
  const out = C.removeItem(s, "phrase", id, T + 1);
  assert.ok(out.review.active.queue.every((it) => it.pid !== id));
  assert.deepEqual(out.log, []);
});

test("the history stays bounded", () => {
  let s = seed();
  for (let i = 0; i < 60; i++) s = C.applySentence(s, rated(s), "x", T + i);
  assert.equal(s.log.length, C.CFG.LOG_MAX);
});

test("prompts say the coach only has text and carry the tracker ids", () => {
  const s = seed();
  const p = C.promptRate(s, "under the weather", "task", "I am under the weather", "dictated");
  assert.match(p, /You have not heard the learner/);
  assert.match(p, /speech-to-text/);
  assert.match(p, /id m-1/);
});
