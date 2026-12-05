// Preview-only stand-in for the Claude page capabilities (never loaded by the app).
// Open /tests/claude-harness.html on the local preview server. All data is invented.
(function () {
  const fake = (window.__fake = { calls: [], spoken: [], saved: [], writes: 0, fail: null, delay: 120, missing: [] });
  const params = new URLSearchParams(location.search);
  if (params.get("missing")) fake.missing = params.get("missing").split(",");
  if (params.get("fail")) fake.fail = params.get("fail");

  let n = 0;
  const reply = (prompt) => {
    if (prompt.startsWith("You write short speaking exercises")) {
      const k = fake.packNo = (fake.packNo || 0) + 1;
      if (params.get("pack") === "bad") return { focus: "Nothing usable", topics: "none" };
      const target = (/\n- (.+?) \(/.exec(prompt) || [])[1] || "";
      return {
        focus: "Past tense, calmly (sample " + k + ")", note: "This sample pack practises finishing things in the past tense.",
        topics: [
          { cat: "story", text: "Tell about something you finished yesterday and how it felt, sample " + k + ".", target },
          { cat: "opinion", text: "Is it better to report progress daily or weekly in sample " + k + "?", target: "" },
          { cat: "explain", text: "Explain what you did first on your last working day, sample " + k + ".", target }
        ],
        sentences: [
          { text: "Yesterday I finished the list before anyone asked me about it, sample " + k + ".", target },
          { text: "We checked the order twice and sent it before lunch, sample " + k + ".", target: "" }
        ],
        scenarios: [
          { scene: "meeting", text: "Report what you completed since the last meeting, sample " + k + ".", target },
          { scene: "smalltalk", text: "A colleague asks how your weekend went, sample " + k + ".", target: "" }
        ],
        twisters: [{ level: "medium", text: "Finn finally finished folding forty flat flags, sample " + k + ".", target: "" }],
        phrases: [{ phrase: "tie up loose ends " + k, meaning: "finish the small remaining things", examples: ["I need an hour to tie up loose ends before I leave.", "We tied up loose ends before the trip."], target: "" }]
      };
    }
    if (prompt.includes("This is a review question")) {
      const phrase = /Target phrase: “(.+?)”/.exec(prompt)[1];
      return { question: "Your friend wants to stop working for tonight. What would you say? (answer: " + phrase + ")", hint: "Think of the end of the day." };
    }
    if (prompt.includes("This is a review answer")) {
      const phrase = /Target phrase: “(.+?)”/.exec(prompt)[1];
      const answer = prompt.split("\n---\n")[1] || "";
      const ok = answer.toLowerCase().includes(phrase.toLowerCase());
      return { recalled: ok, mixedUpWith: null, rating: ok ? 9 : 3, usedPhrase: ok, verdict: ok ? "Yes, that is the one." : "That is not the phrase I was after.", fixes: [], mistakes: [], correct: [], better: "Let's " + phrase + ".", sayTips: [] };
    }
    if (prompt.includes("again as if to a three-year-old")) return { simple: "A tiny bird is tired. The sun goes down. The bird says: that is enough for now.", picture: "🐦🌇" };
    if (prompt.includes("Explain the phrase as if to a three-year-old")) {
      const m = /Teach this phrase now: “(.+?)”/.exec(prompt);
      const phrase = m ? m[1] : ["call it a day", "once in a blue moon", "spill the beans"][n++ % 3];
      return { phrase, meaning: "to stop working for now", simple: "You build with blocks. You get sleepy. You put the blocks away and say: I am done for today!", picture: "🧱😴🌙", examples: { work: "We fixed the last bug, so let's " + phrase + ".", friend: "I'm tired of this game. Shall we " + phrase + "?", family: "Mum, you've cooked all afternoon. Time to " + phrase + "." }, task: "Tell me about the last time you wanted to stop something. Use the phrase.", confusableWith: [] };
    }
    const tracked = [...prompt.matchAll(/- id (\S+) \| ([^|]+) \|/g)].map((x) => ({ id: x[1], title: x[2].trim() }));
    const first = tracked[0];
    return {
      rating: 7, usedPhrase: true, verdict: "Natural idea, with one slip in the tense.",
      fixes: [{ category: "grammar", point: "Say “I finished”, because it happened yesterday.", mistakeId: first ? first.id : null }, { category: "word choice", point: "“Tired” sounds more natural than “fatigued” here." }, { category: "stress", point: "Lean on the word day." }],
      mistakes: first ? [{ id: first.id, title: first.title, said: "I finish yesterday", better: "I finished yesterday" }] : [{ id: null, title: "Past tense with yesterday", category: "grammar", said: "I finish yesterday", better: "I finished yesterday" }],
      correct: tracked.slice(1, 2).map((t) => t.id), better: "I was tired, so I decided to call it a day.", sayTips: ["Say the whole phrase in one breath."]
    };
  };
  const run = (prompt, opts, shape) => new Promise((res, rej) => {
    fake.calls.push({ prompt, tier: opts && opts.modelTier });
    const t = setTimeout(() => {
      if (fake.fail) return rej({ code: fake.fail, message: "fake" });
      res(shape(prompt));
    }, fake.delay);
    opts && opts.signal && opts.signal.addEventListener("abort", () => { clearTimeout(t); rej({ code: "cancelled" }); });
  });
  const sample = (p, o) => run(p, o, () => ({ text: "(translated explanation) सरल व्याख्या।", truncated: false }));
  sample.json = (p, o) => run(p, o, reply);

  let ttsHandler = () => {};
  const tts = {
    speak(lines) { fake.spoken.push(lines.map((l) => l.text)); ttsHandler({ state: "speaking" }); fake.ttsTimer = setTimeout(() => ttsHandler({ state: "idle", reason: "completed" }), 1500); return Promise.resolve({ playedMs: 1 }); },
    stop() { clearTimeout(fake.ttsTimer); ttsHandler({ state: "idle", reason: "stopped" }); return Promise.resolve(); },
    onState(h) { ttsHandler = h; return () => {}; }
  };

  const on = {}; let mic = "idle";
  const setMic = (state, reason) => { mic = state; on.state && on.state({ state, reason }); };
  const dictation = {
    start() { setMic("listening"); fake.micTimer = setTimeout(() => { on.partial({ text: "yesterday I finish" }); fake.micTimer = setTimeout(() => { on.partial({ text: "" }); on.final({ text: " Yesterday I finish late so I call it a day." }); }, 300); }, 200); return Promise.resolve(); },
    stop() { clearTimeout(fake.micTimer); setMic("idle", "stopped"); return Promise.resolve(); },
    onPartial(h) { on.partial = h; }, onFinal(h) { on.final = h; }, onState(h) { on.state = h; }
  };

  const KEY = "fake_claude_db";
  const read = () => JSON.parse(sessionStorage.getItem(KEY) || "{}");
  const listeners = {};
  const snap = (path) => { const d = read()[path]; return { exists: !!d, data: () => d, metadata: { fromCache: false, hasPendingWrites: false } }; };
  fake.remoteWrite = (path, data) => { const all = read(); all[path] = data; sessionStorage.setItem(KEY, JSON.stringify(all)); (listeners[path] || []).forEach((h) => h(snap(path))); };
  fake.read = read;
  const db = { doc: (path) => ({
    get() { return Promise.resolve(snap(path)); },
    set(data) { fake.writes++; return new Promise((r) => setTimeout(() => { fake.remoteWrite(path, JSON.parse(JSON.stringify(data))); r(); }, 30)); },
    onSnapshot(h) { (listeners[path] = listeners[path] || []).push(h); setTimeout(() => h(snap(path)), 60); return () => {}; }
  }) };

  const all = { sample, tts, dictation, db, user: { id: () => Promise.resolve("u_test") }, downloads: { save: (r) => { fake.saved.push(r); return Promise.resolve({ status: "saved" }); } } };
  window.claude = { use: (name) => Promise.resolve(fake.missing.includes(name) ? null : all[name] || null) };
  window.confirm = () => false; // like the real frame, where the browser's confirm does nothing
})();
