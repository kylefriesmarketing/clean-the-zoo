// ============================================================================
// CLEAN THE ZOO! — audio.js
// All-WebAudio synth (no files): soft pickup pop, distinct correct chime,
// gentle incorrect cue, transformation flourish, habitat fanfare — per brief §12.
// ============================================================================

let ac = null, master = null;
let muted = false;

function ctx() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }
export function unlock() { try { ctx(); } catch (_) {} }

function tone(freq, dur, { type = 'sine', vol = 0.25, at = 0, slide = 0, attack = 0.005 } = {}) {
  if (muted) return;
  let a; try { a = ctx(); } catch (_) { return; }
  const t0 = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noise(dur, { vol = 0.12, at = 0, hp = 2000 } = {}) {
  if (muted) return;
  let a; try { a = ctx(); } catch (_) { return; }
  const t0 = a.currentTime + at;
  const len = Math.ceil(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t0);
}

// --- Public cues ------------------------------------------------------------
export const sfx = {
  pop()      { tone(520, 0.09, { type: 'sine', vol: 0.3, slide: 260 }); },          // pickup
  select()   { tone(760, 0.05, { type: 'triangle', vol: 0.12 }); },                  // cycle carry
  drop()     { tone(340, 0.12, { type: 'sine', vol: 0.2, slide: -140 }); },
  correct()  { [523, 659, 784].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.22, at: i * 0.06 })); },
  wrong()    { tone(196, 0.2, { type: 'sine', vol: 0.14 }); tone(185, 0.22, { type: 'sine', vol: 0.1, at: 0.02 }); },
  transform(){ [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.16, at: i * 0.05 }));
               noise(0.35, { vol: 0.06, at: 0.1, hp: 4000 }); },                     // sparkle
  species()  { [659, 784, 1047].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.2, at: i * 0.08 })); },
  fanfare()  { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) =>
                 tone(f, 0.28, { type: 'triangle', vol: 0.2, at: i * 0.11 })); },    // habitat done
  finale()   { [392, 523, 659, 784, 1047, 1319, 1568].forEach((f, i) => {
                 tone(f, 0.5, { type: 'triangle', vol: 0.18, at: i * 0.13 });
                 tone(f / 2, 0.5, { type: 'sine', vol: 0.1, at: i * 0.13 });
               }); noise(0.8, { vol: 0.08, at: 0.6, hp: 3000 }); },                  // full zoo
  buy()      { [440, 587].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.08, at: i * 0.05 })); },
  denied()   { tone(160, 0.15, { type: 'square', vol: 0.06 }); },
  click()    { tone(880, 0.03, { type: 'triangle', vol: 0.08 }); },
  whistleUp(){ tone(900, 0.3, { type: 'sine', vol: 0.1, slide: 500 }); },
};
