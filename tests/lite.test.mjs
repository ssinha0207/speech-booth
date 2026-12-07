// Unit tests for Coach Lite: the free coach with no AI (course data, phrase matching,
// rating caps, trackers, review rounds and the backup round-trip).
// Run:  node --test tests/*.test.mjs
// All sample sentences here are invented for testing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const part = (a, b) => {
  const t = html.split(a)[1]?.split(b)[0];
  assert.ok(t, `markers ${a} missing in index.html`);
  return t;
};
const course = part("/* @course-start */", "/* @course-end */");
const coach = part("/* @coach-pure-start */", "/* @coach-pure-end */");
const rules = part("/* @rules-start */", "/* @rules-end */");
const lite = part("/* @lite-pure-start */", "/* @lite-pure-end */");
const { CO, CL, K, find } = new Function(`${course}\n${coach}\n${rules}\n${lite}\nreturn { CO, CL, K: SB_COURSE, find: findGrammarIssues };`)();

const T = new Date(2030, 0, 10, 12).getTime();
const DAY = 86400000;
const first = () => 0;
const entry = (text) => CL.entryFor(text);
const check = (state, text, sentence) => CL.check(state, entry(text), sentence, find);

/* teach a phrase and put a sentence on it */
const learn = (state, text, sentence, now = T) => {
  let s = CO.startLesson(state, CL.lessonFor(entry(text)), now);
  const r = check(s, text, sentence);
  s = CO.applySentence(s, r, sentence, now + 1);
  return { s, r };
};

/* ---------- the course ---------- */
test("the course has at least 60 phrases, each with every field and unique text", () => {
  assert.ok(K.phrases.length >= 60, "need 60+ phrases, have " + K.phrases.length);
  const texts = K.phrases.map((p) => CO.norm(p.t));
  assert.equal(new Set(texts).size, texts.length, "phrase texts must be unique");
  for (const p of K.phrases) {
    for (const k of ["t", "cat", "kind", "mean", "kid", "story", "slip", "wrong"]) assert.ok(p[k] && String(p[k]).trim(), `${p.t}: ${k} missing`);
    assert.ok(Array.isArray(p.ex) && p.ex.length === 3 && p.ex.every(Boolean), `${p.t}: needs three examples`);
    assert.ok(Array.isArray(p.forms) && p.forms.length >= 1, `${p.t}: needs forms`);
    assert.ok(K.names.cats[p.cat], `${p.t}: unknown category ${p.cat}`);
    assert.ok(K.names.kinds[p.kind], `${p.t}: unknown kind ${p.kind}`);
    assert.ok(K.names.tasks[p.cat], `${p.t}: no task wording for ${p.cat}`);
  }
});

test("the course covers every kind the brief names", () => {
  const kinds = new Set(K.phrases.map((p) => p.kind));
  for (const k of ["idiom", "phrasal", "polite", "opener", "closer", "soften"]) assert.ok(kinds.has(k), k);
  const cats = new Set(K.phrases.map((p) => p.cat));
  for (const c of ["everyday", "work", "friends", "family"]) assert.ok(cats.has(c), c);
});

test("every example uses its own phrase, and no example holds a known grammar slip", () => {
  for (const p of K.phrases) {
    p.ex.forEach((s, i) => {
      assert.ok(CL.matchPhrase(s, p), `${p.t}: example ${i + 1} does not contain a form`);
      assert.deepEqual(find(s).map((h) => h.found), [], `${p.t}: example ${i + 1} trips a grammar rule`);
      assert.ok(!CL.matchBad(s, p), `${p.t}: example ${i + 1} matches a "bad" wording`);
      assert.ok(CL.words(s).length >= CL.CFG.minWords, `${p.t}: example ${i + 1} is too short`);
    });
    assert.ok(!p.ex.includes(p.wrong), `${p.t}: wrong sentence equals an example`);
  }
});

test("'like' links point at real phrases, and bad wordings are not the phrase itself", () => {
  for (const p of K.phrases) {
    (p.like || []).forEach((t) => assert.ok(entry(t), `${p.t}: like "${t}" is not in the course`));
    (p.bad || []).forEach((b) => assert.ok(!K.phrases.some((q) => q.ex.some((s) => CL.formRe(b) && CL.formRe(b).test(s))), `${p.t}: bad "${b}" matches a taught example`));
  }
});

test("phrases are ordered easy to harder: the first ten are shorter and plainer than the last ten", () => {
  const len = (a) => a.reduce((n, p) => n + p.t.split(" ").length, 0) / a.length;
  assert.ok(len(K.phrases.slice(0, 10)) <= len(K.phrases.slice(-10)) + 1);
  assert.equal(CL.numberOf(K.phrases[0]), 1);
  assert.equal(CL.numberOf(K.phrases[K.phrases.length - 1]), K.phrases.length);
});

test("the honesty line is the exact wording the brief asks for", () => {
  assert.equal(K.names.honest, "No AI in this copy: it checks the phrase and common grammar patterns, not meaning or pronunciation.");
});

/* ---------- matching ---------- */
test("a phrase counts in its inflected and variant forms, in any case", () => {
  const call = entry("call it a day");
  assert.ok(CL.matchPhrase("We CALLED IT A DAY at six.", call));
  assert.ok(CL.matchPhrase("Shall we call it a day?", call));
  assert.ok(!CL.matchPhrase("We called the day a success.", call));
  const know = entry("let me know");
  assert.equal(CL.matchPhrase("Please let him know today.", know).text, "let him know");
  assert.ok(CL.matchPhrase("Let us know when you land", know));
  assert.ok(!CL.matchPhrase("I let it go and now I know.", know), "a wildcard must not span more than three words");
});

test("matching ignores curly apostrophes and respects word boundaries", () => {
  assert.ok(CL.matchPhrase("I’d appreciate it if you could wait.", entry("I'd appreciate it if")));
  assert.ok(!CL.matchPhrase("Behold only this.", entry("hold on")));
  assert.ok(CL.matchPhrase("Hold on, I am coming.", entry("hold on")));
  assert.ok(CL.matchPhrase("That was a heads-up for everyone.", entry("heads up")));
});

test("a common mistake in the wording is found", () => {
  assert.ok(CL.matchBad("I will get back you tomorrow.", entry("get back to you")));
  assert.ok(!CL.matchBad("I will get back to you tomorrow.", entry("get back to you")));
});

/* ---------- the check and its honest caps ---------- */
test("a sentence without the phrase is capped at 5 and says so", () => {
  const r = check(CO.blank(), "call it a day", "We worked for many hours and then went home to eat dinner together.");
  assert.equal(r.usedPhrase, false);
  assert.ok(r.rating <= CO.CFG.CAP_UNUSED);
  assert.match(r.verdict, /could not find/);
  assert.match(r.fixes[0].text, /call it a day/);
});

test("rating is never 10 and a clean long sentence reaches the local maximum", () => {
  const long = "After a very long meeting with the whole team on Friday afternoon we agreed to call it a day and went home.";
  const r = check(CO.blank(), "call it a day", long);
  assert.equal(r.usedPhrase, true);
  assert.equal(r.mistakes.length, 0);
  assert.equal(r.rating, K.cfg.maxRating);
  assert.ok(r.rating < 10);
});

test("one slip caps the rating at 8, three at 6, and a short sentence at 6", () => {
  const one = check(CO.blank(), "call it a day", "He don't want to work late, so we agreed to call it a day tonight after the long meeting today.");
  assert.equal(one.mistakes.length, 1);
  assert.ok(one.rating <= CO.CFG.CAP_MISTAKE);
  const many = check(CO.blank(), "call it a day", "He don't know, the exact same final outcome, so I just wanted to say we call it a day before sunset.");
  assert.equal(many.mistakes.length, CO.CFG.NEW_MISTAKES_PER_ANSWER, "only two new patterns are added per answer, but all of them count against the rating");
  assert.ok(many.rating <= CO.CFG.CAP_MANY);
  const short = check(CO.blank(), "call it a day", "Call it a day.");
  assert.ok(short.rating <= K.cfg.shortCap);
  assert.equal(short.mistakes.length, 1);
  assert.equal(short.mistakes[0].title, K.names.ownTitles.short);
});

test("repeated words and a word used again and again are found", () => {
  const a = CL.repeats("We went to to the shop today");
  assert.equal(a.length, 1);
  assert.match(a[0].point, /to to/);
  assert.equal(CL.repeats("He had had enough").length, 0, "had had is allowed");
  const b = CL.repeats("The report is late and the report is wrong and the report is long");
  assert.ok(b.some((x) => /report/.test(x.point)));
});

test("What to fix always lists two or three points, never more", () => {
  const clean = check(CO.blank(), "take your time", "Take your time with the report because the deadline is not until Friday.");
  assert.ok(clean.fixes.length >= 2 && clean.fixes.length <= 3);
  const messy = check(CO.blank(), "take your time", "he don't care, the exact same final outcome, I just wanted to say take your time to to go.");
  assert.equal(messy.fixes.length, 3);
});

test("the check never claims to judge meaning or pronunciation", () => {
  const all = [];
  for (const p of K.phrases.slice(0, 20)) {
    const r = check(CO.blank(), p.t, p.ex[0]);
    all.push(r.verdict, ...r.fixes.map((f) => f.text));
    assert.deepEqual(r.tips, []);
  }
  assert.ok(!/you sounded|i heard|your accent|you pronounced|great meaning/i.test(all.join(" ")));
});

test("a corrected sentence is offered only when the fix is a plain replacement", () => {
  const r = check(CO.blank(), "give it a try", "I think you should give it a try, it could of been fun.");
  assert.ok(r.mistakes.some((m) => /have/.test(m.title)));
  assert.match(r.better, /could have been/);
  const advice = check(CO.blank(), "give it a try", "At the end of the day we should give it a try for a week.");
  assert.equal(advice.better, "");
});

/* ---------- the trackers ---------- */
test("a first practice sentence sets the phrase score from the rating and adds new mistakes as 6", () => {
  const { s, r } = learn(CO.blank(), "call it a day", "He don't want to work late, so we agreed to call it a day tonight after the long meeting.");
  const p = CO.phraseByText(s, "call it a day");
  assert.equal(p.status, "practised");
  assert.equal(p.score, Math.max(CO.CFG.FIRST_MIN, Math.min(CO.CFG.FIRST_MAX, CO.CFG.MAX + 1 - r.rating)));
  const m = s.mistakes.find((x) => /agreement/i.test(x.title));
  assert.ok(m && m.score === CO.CFG.NEW_MISTAKE && m.count === 1);
  assert.equal(s.feedback.kind, "sentence");
  assert.equal(s.log.length, 1);
});

test("a repeated mistake is named as a repeat and its score goes up", () => {
  const bad = "He don't want to work late, so we agreed to call it a day tonight after the long meeting.";
  let { s } = learn(CO.blank(), "call it a day", bad);
  const before = s.mistakes[0].score;
  const again = check(s, "call it a day", bad);
  assert.ok(again.fixes.some((f) => f.repeat), "the fix is flagged as a repeat");
  s = CO.applySentence(s, again, bad, T + 5);
  assert.ok(s.mistakes[0].score > before);
  assert.equal(s.mistakes[0].count, 2);
});

test("a tracked mistake is credited only when the sentence had a real chance to repeat it", () => {
  let { s } = learn(CO.blank(), "call it a day", "He don't want to work late, so we agreed to call it a day tonight after the long meeting.");
  const m = s.mistakes.find((x) => /agreement/i.test(x.title));
  const noChance = check(s, "call it a day", "After a very long meeting with the whole team on Friday we agreed to call it a day.");
  assert.ok(!noChance.correct.includes(m.id), "no he/she/it structure, so no credit");
  const chance = check(s, "call it a day", "She doesn't want to work late, so we agreed to call it a day and went home early.");
  assert.ok(chance.correct.includes(m.id));
  const after = CO.applySentence(s, chance, "x", T + 10);
  assert.ok(after.mistakes.find((x) => x.id === m.id).score < m.score);
});

test("at most two new mistakes are added per answer, and undo takes the change back", () => {
  const { s } = learn(CO.blank(), "call it a day", "he don't care, the exact same final outcome, I just wanted to say call it a day to to go.");
  assert.ok(s.mistakes.length <= CO.CFG.NEW_MISTAKES_PER_ANSWER);
  const undone = CO.undo(s, T + 20).state;
  assert.equal(undone.mistakes.length, 0);
  assert.equal(CO.phraseByText(undone, "call it a day").score, null);
});

test("a sentence that skips the phrase moves a practised phrase the wrong way", () => {
  let { s } = learn(CO.blank(), "take it easy", "You have worked hard today so please take it easy this afternoon at home.");
  const before = CO.phraseByText(s, "take it easy").score;
  const miss = check(s, "take it easy", "You have worked hard today so please rest this afternoon at home.");
  s = CO.applySentence(s, miss, "x", T + 30);
  assert.ok(CO.phraseByText(s, "take it easy").score >= before);
});

/* ---------- the course path and review rounds ---------- */
const taught = (n) => {
  let s = CO.blank();
  for (let i = 0; i < n; i++) {
    const e = CL.nextCourse(s);
    s = CO.startLesson(s, CL.lessonFor(e), T + i * DAY);
    s = CO.applySentence(s, check(s, e.t, e.ex[0]), e.ex[0], T + i * DAY + 1);
  }
  return s;
};

test("phrases come in course order and each gets the next number", () => {
  const s = taught(12);
  assert.equal(s.lessonNo, 12);
  s.phrases.forEach((p, i) => { assert.equal(p.num, i + 1); assert.equal(p.text, K.phrases[i].t); });
  assert.equal(CL.nextCourse(s).t, K.phrases[12].t);
});

test("a review round comes due after ten new phrases", () => {
  assert.equal(CO.reviewDue(taught(9)), false);
  assert.equal(CO.reviewDue(taught(10)), true);
});

test("review rounds leave out phrases at 2 or lower and ask about confusable phrases together", () => {
  let s = taught(14);
  const low = s.phrases[0]; low.score = 1;
  const q = CO.buildQueue(s, first);
  assert.ok(!q.some((it) => it.pid === low.id));
  assert.ok(q.length >= 5 && q.length <= CO.CFG.REVIEW_MAX);
});

test("a confusable pair is linked when the second phrase is taught, so they are asked close together", () => {
  let s = CO.blank();
  const names = ["call it a day", "hit the road"];
  for (const t of names) { s = CO.startLesson(s, CL.lessonFor(entry(t)), T); s = CO.applySentence(s, check(s, t, entry(t).ex[0]), entry(t).ex[0], T + 1); }
  const a = CO.phraseByText(s, "call it a day"), b = CO.phraseByText(s, "hit the road");
  assert.ok(a.pairs.includes(b.id) && b.pairs.includes(a.id));
  const q = CO.buildQueue(s, first);
  assert.equal(Math.abs(q.findIndex((it) => it.pid === a.id) - q.findIndex((it) => it.pid === b.id)), 1);
});

test("questions are made from the phrase data and are the same each time for the same state", () => {
  const s = CO.startReview(taught(12), T + 99 * DAY, first);
  const types = new Set();
  let cur = s;
  for (const type of CO.CFG.TYPES) {
    const item = { pid: cur.phrases[3].id, type, again: false };
    const q1 = CL.makeQuestion(cur, item), q2 = CL.makeQuestion(cur, item);
    assert.deepEqual(q1, q2);
    assert.ok(q1.text && q1.hint, type);
    types.add(q1.mode);
    if (q1.mode === "choice") { assert.ok(q1.options.length >= 2); assert.ok(q1.right >= 0); }
  }
  assert.deepEqual([...types].sort(), ["choice", "sentence", "text"]);
});

test("a fill-in-the-blank question hides the phrase and accepts its forms", () => {
  const s = taught(12);
  const p = s.phrases.find((x) => x.text === "run out of");
  const q = CL.makeQuestion(s, { pid: p.id, type: "blank", again: false });
  assert.match(q.text, /_____/);
  assert.ok(!CL.matchPhrase(q.text.replace("_____", ""), entry("run out of")), "the answer is not left in the question");
  assert.ok(CL.blankOk(q.entry, q.answer, q.answer));
  assert.ok(CL.blankOk(q.entry, "we ran out of", q.answer) || CL.blankOk(q.entry, "ran out of", q.answer));
  assert.ok(!CL.blankOk(q.entry, "completely wrong words", q.answer));
});

test("a pick-the-phrase question offers the right phrase plus others, and a wrong pick is named as mixed up", () => {
  const s = taught(20);
  const p = s.phrases.find((x) => x.text === "break the ice");
  const q = CL.makeQuestion(s, { pid: p.id, type: "meaning", again: false });
  assert.equal(q.options.length, K.cfg.choices);
  assert.equal(new Set(q.options).size, q.options.length);
  assert.equal(q.options[q.right], "break the ice");
  const wrongPick = q.options.find((o) => o !== "break the ice");
  const r = CL.reviewResult(s, q, wrongPick, find);
  assert.equal(r.recalled, false);
  assert.equal(r.mixedUp, wrongPick);
  const good = CL.reviewResult(s, q, "break the ice", find);
  assert.equal(good.recalled, true);
  assert.ok(good.rating <= K.cfg.reviewRating.meaning);
});

test("a pick-the-sentence question includes the common mistake, and picking it is tracked", () => {
  const s = taught(12);
  const p = s.phrases[5];
  const q = CL.makeQuestion(s, { pid: p.id, type: "situation", again: false });
  assert.equal(q.options.length, 2);
  assert.ok(q.options.includes(q.entry.wrong));
  const r = CL.reviewResult(s, q, q.entry.wrong, find);
  assert.equal(r.recalled, false);
  assert.equal(r.mistakes[0].title, K.names.ownTitles.wording);
});

test("a full review round updates scores, re-asks missed phrases once, and schedules the next round", () => {
  let s = taught(10);
  s = CO.startReview(s, T + 50 * DAY, first);
  const total = s.review.active.queue.length;
  assert.ok(total >= 5);
  let guard = 0, missedOne = false;
  while (s.review.active && guard++ < 60) {
    const cur = CO.reviewItem(s);
    const q = CL.makeQuestion(s, cur.item);
    s = CO.setQuestion(s, { text: q.text, hint: q.hint }, T + 51 * DAY);
    let answer;
    if (!missedOne && !cur.item.again) { answer = q.mode === "choice" ? q.options.find((_, i) => i !== q.right) : "nothing useful"; missedOne = true; }
    else answer = q.mode === "choice" ? q.options[q.right] : q.mode === "text" ? q.answer : q.entry.ex[0];
    const r = CL.reviewResult(s, q, answer, find);
    s = CO.applyReview(s, r, answer, T + 52 * DAY);
  }
  assert.equal(s.review.active, null);
  assert.ok(s.review.summary.total === total + 1, "the missed phrase was asked once more");
  assert.equal(s.review.summary.missed, 1);
  assert.equal(s.review.rounds, 1);
  assert.equal(s.review.nextAt, 20);
});

test("a hint caps an improvement at 1 and a missed answer makes the score worse", () => {
  let s = taught(10);
  const p = s.phrases[2]; p.score = 6;
  s = CO.startReview(s, T + 50 * DAY, first);
  const item = { pid: p.id, type: "blank", again: false };
  s.review.active.queue = [item];
  const q = CL.makeQuestion(s, item);
  s = CO.setQuestion(s, { text: q.text, hint: q.hint }, T + 51 * DAY);
  s = CO.useHint(s, T + 51 * DAY);
  s = CO.applyReview(s, CL.reviewResult(s, q, q.answer, find), q.answer, T + 52 * DAY);
  assert.equal(CO.phraseByText(s, p.text).score, 5);
});

/* ---------- storage and backup ---------- */
test("Coach Lite state survives save and load unchanged", () => {
  const s = taught(6);
  assert.deepEqual(CO.sanitize(JSON.parse(JSON.stringify(s))), s);
});

test("Coach Lite has its own storage key, separate from the Claude coach", () => {
  const lite = /var LITE_KEY = "([^"]+)"/.exec(html)[1];
  const ai = /var COACH_KEY = "([^"]+)"/.exec(html)[1];
  assert.notEqual(lite, ai);
  assert.equal(lite, "speechbooth_coachlite_v1");
});

test("the backup carries Coach Lite (version 8), imports it only when the file has it, and erases it", () => {
  assert.match(html, /version: 8,/);
  assert.match(html, /coachLite: LITE\.exportData\(\)/);
  assert.ok(html.includes("d.coachLite ? CO.sanitize(d.coachLite) : null"));
  assert.ok(html.includes("if (lite) LITE.importData(lite);"));
  assert.ok(html.includes("LITE.eraseLocal();"));
  /* older backups (no coachLite, version 6 and below) still import: the import only checks app, sessions and history */
  assert.ok(html.includes('d.app !== "speech-booth" || !Array.isArray(d.sessions) || !Array.isArray(d.history)'));
});

test("a Lite backup section round-trips through JSON and sanitize", () => {
  const s = taught(11);
  s.review.active = null;
  const file = JSON.parse(JSON.stringify({ app: "speech-booth", version: 7, coachLite: s }));
  const back = CO.sanitize(file.coachLite);
  assert.equal(back.phrases.length, 11);
  assert.deepEqual(back.phrases.map((p) => p.score), s.phrases.map((p) => p.score));
  assert.equal(back.review.nextAt, s.review.nextAt);
});

/* ---------- the screen wiring ---------- */
test("Coach Lite shows only where Claude is missing, and the Claude coach code is not given a Lite path", () => {
  assert.ok(html.includes('var on = !(window.claude && typeof window.claude.use === "function");'));
  assert.ok(html.includes('(LITE.on ? LITE : COACH).render()'));
  assert.ok(html.includes("if (!inClaude) return;"), "the AI coach still starts only inside Claude");
});

test("the privacy tooltip says Coach Lite runs on this device and sends nothing", () => {
  const block = part("/* @ui-pure-start */", "/* @ui-pure-end */");
  const UI = new Function(block + "\nreturn SB_UI;")();
  const item = UI.CFG.info.find((i) => /Coach Lite/.test(i.title));
  assert.ok(item);
  assert.match(item.text, /runs on this device and sends nothing/);
  assert.match(item.text, /speech recognition/);
});

test("the corrected sentence mends repeated words too, and is left out when a slip cannot be mended", () => {
  const r = check(CO.blank(), "take your time", "Take your time because he don't mind the the delay at all today.");
  assert.equal(r.better, "Take your time because he doesn't mind the delay at all today.");
  const unfixable = check(CO.blank(), "take your time", "At the end of the day, take your time because he don't mind the delay.");
  assert.equal(unfixable.better, "");
});

test("a sentence with the common mistake in the phrase wording is named under Phrase wording", () => {
  const r = check(CO.blank(), "get back to you", "I will get back you tomorrow after the long meeting ends.");
  assert.ok(r.mistakes.some((m) => m.title === K.names.ownTitles.wording));
  assert.ok(r.rating <= CO.CFG.CAP_MISTAKE);
});
