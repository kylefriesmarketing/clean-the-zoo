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

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;   // silences ambience beds too
}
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
  // physics: a soft wooden knock when a toy lands, and the dry shuffle of
  // plastic animals being pushed aside as you wade through the pile
  thud()     { tone(150 + Math.random() * 50, 0.09, { type: 'triangle', vol: 0.10, slide: -60 });
               noise(0.05, { vol: 0.04, hp: 900 }); },
  rustle()   { noise(0.13, { vol: 0.035, hp: 1600 }); },
  // a short animal call — pitch and shape derived from the species index, so
  // every species has a consistent "voice" without any audio files
  call(idx) {
    const base = 190 + (idx * 53) % 520;
    const kind = idx % 3;
    if (kind === 0) {                       // a two-note chirp
      tone(base * 2, 0.09, { type: 'triangle', vol: 0.055, slide: 140 });
      tone(base * 2.4, 0.08, { type: 'triangle', vol: 0.045, at: 0.10, slide: -90 });
    } else if (kind === 1) {                // a low call
      tone(base * 0.7, 0.22, { type: 'sine', vol: 0.06, slide: -50 });
    } else {                                // a rasp
      tone(base, 0.14, { type: 'square', vol: 0.022, slide: -70 });
      noise(0.10, { vol: 0.018, hp: 700 });
    }
  },
};

// --- ambient beds (per-zone; switched by main on habitat change) -------------
// Continuous nodes + timers are tracked and torn down on every switch so beds
// never stack (the Age of Toys ambience-leak lesson).
let ambKind = null;
const ambNodes = [], ambTimers = [];

function ambStop() {
  for (const n of ambNodes) { try { n.stop ? n.stop() : n.disconnect(); } catch (_) {} }
  ambNodes.length = 0;
  for (const t of ambTimers) clearTimeout(t);
  ambTimers.length = 0;
}
function windBed(gainV, lp) {
  const a = ctx();
  const len = a.sampleRate * 2;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {                       // brown-ish noise
    last = (last + (Math.random() * 2 - 1) * 0.02) * 0.98;
    d[i] = last * 3;
  }
  const src = a.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
  const g = a.createGain(); g.gain.value = gainV;
  src.connect(f); f.connect(g); g.connect(master);
  src.start();
  ambNodes.push(src, g);
}
function chirpLoop(min, max, fn) {
  const tick = () => {
    if (ambKind === null) return;
    fn();
    ambTimers.push(setTimeout(tick, (min + Math.random() * (max - min)) * 1000));
  };
  ambTimers.push(setTimeout(tick, 800 + Math.random() * 1200));
}

export function ambience(kind) {
  if (kind === ambKind) return;
  let a; try { a = ctx(); } catch (_) { return; }      // before user gesture: no-op
  ambKind = null;                                       // stops chirp chains
  ambStop();
  ambKind = kind;
  if (!kind) return;
  if (kind === 'outdoor') {
    windBed(0.045, 480);
    chirpLoop(2.5, 7, () => {                           // distant songbirds
      const f0 = 1800 + Math.random() * 900;
      tone(f0, 0.12, { type: 'sine', vol: 0.035, slide: -500 });
      tone(f0 * 0.8, 0.1, { type: 'sine', vol: 0.03, at: 0.15, slide: 300 });
    });
  } else if (kind === 'water') {
    windBed(0.03, 240);
    chirpLoop(0.7, 2.4, () => {                         // rising bubbles
      tone(260 + Math.random() * 160, 0.14, { type: 'sine', vol: 0.04, slide: 420 });
    });
  } else if (kind === 'house') {
    windBed(0.022, 200);                                // hushed room tone
    chirpLoop(4, 9, () => {
      tone(1046, 0.5, { type: 'triangle', vol: 0.015 }); // soft glasshouse chime
      tone(1568, 0.4, { type: 'triangle', vol: 0.01, at: 0.12 });
    });
  }
}
