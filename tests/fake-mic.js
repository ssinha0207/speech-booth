// Preview-only test harness (never loaded by the app). Paste into the page console:
//   await import("/tests/fake-mic.js")
// Replaces the microphone with synthetic speech-like audio, replaces speech recognition
// with scripted text, and lets the clock run faster for long drills.
const realNow = Date.now.bind(Date);
let offset = 0, speed = 1, anchor = realNow();
Date.now = () => Math.round(anchor + offset + (realNow() - anchor) * speed);
window.__speed = (k) => { const now = Date.now(); anchor = realNow(); offset = now - anchor; speed = k; };
window.__heard = "um I think the main point is that mornings need a plan sorry does that make sense we should pack the night before it saves time and nobody has to rush";
window.__micCalls = [];
const ctx = new AudioContext();
navigator.mediaDevices.getUserMedia = async (c) => {
  window.__micCalls.push(c);
  await ctx.resume();
  const osc = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
  osc.type = "sawtooth";
  const t = ctx.currentTime;
  for (let i = 0; i < 600; i++) {
    const s = t + i * 1.4;                       // 1.0 s of "speech", 0.4 s of silence
    osc.frequency.setValueAtTime(110 + (i % 5) * 14, s);
    gain.gain.setValueAtTime(0.35, s);
    gain.gain.setValueAtTime(0.0001, s + 1.0);
  }
  osc.connect(gain).connect(dest);
  osc.start();
  return dest.stream;
};
class FakeRecognition {
  start() {
    this.timer = setTimeout(() => {
      const result = [{ transcript: window.__heard }];
      result.isFinal = true;
      if (window.__heard) this.onresult?.({ resultIndex: 0, results: [result] });
    }, 300);
  }
  stop() { setTimeout(() => this.onend?.(), 150); }
  abort() { clearTimeout(this.timer); }
}
window.SpeechRecognition = FakeRecognition;
window.webkitSpeechRecognition = FakeRecognition;
window.confirm = () => true;
// Click a visible button by its label; used to drive the flows from the console.
window.__sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.__click = async (text, waitMs = 15000) => {
  const end = performance.now() + waitMs;
  while (performance.now() < end) {
    const b = [...document.querySelectorAll("button")].find((x) => x.offsetParent && !x.disabled && x.textContent.includes(text));
    if (b) { b.click(); await window.__sleep(150); return true; }
    await window.__sleep(150);
  }
  throw new Error("no button: " + text + " | sheet: " + document.getElementById("pg-sheet-body").innerText.slice(0, 400));
};
// One whole checkpoint take: read, then "make one point".
window.__take = async (heardPoint, heardRead, markAfter = 1500) => {
  await window.__click("Begin take");
  window.__heard = heardRead;
  await window.__click("Start reading");
  await window.__sleep(5000);
  await window.__click("I've finished");
  window.__heard = heardPoint;
  await window.__click("Show topic");
  await window.__click("Start now");
  await window.__sleep(markAfter);
  await window.__click("That was my point");
  await window.__sleep(3500);
  await window.__click("Stop");
  await window.__click("Keep this take");
};
