// ============================================================================
// CLEAN THE ZOO! — meta.js
// The retention layer from brief §9: lifetime stats, badges, and three daily
// missions. Pure logic + its own localStorage key — the game calls hooks and
// gets back a list of things that just happened (so main.js owns all UI/sfx).
// ============================================================================

export const META_KEY = 'ctz-meta-v1';

// --- badges -----------------------------------------------------------------
// check(M, ctx) — M = the meta state, ctx = { G, SP, HAB_KEYS } at the moment
// of the event. Badges are LIFETIME and never un-earn.
export const BADGES = [
  { id: 'firstfriend', icon: '🐣', name: 'First Friend',
    desc: 'Return your very first animal.',
    check: M => M.lifetime >= 1 },
  { id: 'species1', icon: '✅', name: 'Species Sorted',
    desc: 'Complete every animal of one species.',
    check: M => M.speciesDone >= 1 },
  { id: 'habitat1', icon: '🎉', name: 'Habitat Restored',
    desc: 'Fully restore one habitat.',
    check: M => M.habitatsDone >= 1 },
  { id: 'century', icon: '💯', name: 'Century',
    desc: 'Return 100 animals in total.',
    check: M => M.lifetime >= 100 },
  { id: 'thousand', icon: '🏆', name: 'Thousand Paws',
    desc: 'Return 1,000 animals in total.',
    check: M => M.lifetime >= 1000 },
  { id: 'steady', icon: '🎯', name: 'Steady Hands',
    desc: 'Place 50 animals in a row without a mistake.',
    check: M => M.bestStreak >= 50 },
  { id: 'allhabs', icon: '🗺️', name: 'Whole Zoo Keeper',
    desc: 'Restore all ten habitats in one round.',
    check: (M, c) => c && c.HAB_KEYS.every(k => c.G.placedByHab[k] >= c.HABITATS[k].total) },
  { id: 'fullzoo', icon: '🦁', name: 'The Zoo Is Clean',
    desc: 'Return all 1,500 animals.',
    check: M => M.zooCleans >= 1 },
  { id: 'speedrun', icon: '⚡', name: 'Dawn Patrol',
    desc: 'Clean the whole zoo in under 60 minutes.',
    check: M => M.bestTime !== null && M.bestTime <= 3600 },
  { id: 'naturalist', icon: '📖', name: 'Naturalist',
    desc: 'Complete all 120 species at least once.',
    check: M => Object.keys(M.speciesEver || {}).length >= 120 },
  { id: 'missions5', icon: '📋', name: 'Dependable',
    desc: 'Finish 5 daily missions.',
    check: M => M.missionsDone >= 5 },
  { id: 'twice', icon: '🔁', name: 'Encore',
    desc: 'Clean the zoo twice.',
    check: M => M.zooCleans >= 2 },
];

// --- daily missions ---------------------------------------------------------
// Deterministic from the calendar date, so a player's three missions are stable
// all day (and identical for everyone — matches the brief's shared-daily model).
const MISSION_POOL = [
  { id: 'place60',  icon: '🧹', text: 'Return 60 animals',           goal: 60,  reward: 250, kind: 'place' },
  { id: 'place120', icon: '🧺', text: 'Return 120 animals',          goal: 120, reward: 450, kind: 'place' },
  { id: 'species3', icon: '✅', text: 'Complete 3 species',          goal: 3,   reward: 400, kind: 'species' },
  { id: 'species5', icon: '🏅', text: 'Complete 5 species',          goal: 5,   reward: 650, kind: 'species' },
  { id: 'aquatic30',icon: '🐠', text: 'Return 30 aquarium animals',  goal: 30,  reward: 300, kind: 'hab', hab: 'aquarium' },
  { id: 'farm30',   icon: '🚜', text: 'Return 30 farm animals',      goal: 30,  reward: 300, kind: 'hab', hab: 'farm' },
  { id: 'jungle30', icon: '🌴', text: 'Return 30 jungle animals',    goal: 30,  reward: 300, kind: 'hab', hab: 'jungle' },
  { id: 'bfly24',   icon: '🦋', text: 'Return 24 butterflies',       goal: 24,  reward: 280, kind: 'hab', hab: 'butterfly' },
  { id: 'arctic30', icon: '❄️', text: 'Return 30 arctic animals',    goal: 30,  reward: 300, kind: 'hab', hab: 'arctic' },
  { id: 'streak25', icon: '🎯', text: 'Place 25 in a row, no mistakes', goal: 25, reward: 350, kind: 'streak' },
  { id: 'habitat1', icon: '🎉', text: 'Fully restore any habitat',   goal: 1,   reward: 700, kind: 'habdone' },
];

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function hash32(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h;
}
export function missionsFor(dayKey) {
  // pick 3 distinct pool entries deterministically from the date
  const h = hash32(dayKey);
  const idx = [], pool = MISSION_POOL.length;
  let cur = h;
  while (idx.length < 3) {
    cur = (cur * 1664525 + 1013904223) >>> 0;
    const p = cur % pool;
    if (!idx.includes(p)) idx.push(p);
  }
  return idx.map(i => ({ ...MISSION_POOL[i] }));
}

// --- state ------------------------------------------------------------------
export function freshMeta() {
  return {
    v: 1,
    lifetime: 0, speciesDone: 0, habitatsDone: 0, zooCleans: 0,
    wrong: 0, streak: 0, bestStreak: 0, bestTime: null,
    speciesEver: {}, badges: {}, missionsDone: 0,
    day: todayKey(), prog: [0, 0, 0], claimed: [false, false, false],
  };
}
export function loadMeta() {
  let m = null;
  try { m = JSON.parse(localStorage.getItem(META_KEY)); } catch (_) {}
  if (!m || m.v !== 1) m = freshMeta();
  if (m.day !== todayKey()) {           // new day → fresh missions
    m.day = todayKey(); m.prog = [0, 0, 0]; m.claimed = [false, false, false];
  }
  return m;
}
export function saveMeta(M) {
  try { localStorage.setItem(META_KEY, JSON.stringify(M)); } catch (_) {}
}

// --- event hooks ------------------------------------------------------------
// Each returns an array of { type, ... } events for main.js to present.
export function onPlaced(M, ctx, info) {
  // info: { habKey, speciesCompleted, habitatCompleted, speciesKey }
  const out = [];
  M.lifetime++;
  M.streak++;
  if (M.streak > M.bestStreak) M.bestStreak = M.streak;
  if (info.speciesCompleted) {
    M.speciesDone++;
    M.speciesEver[info.speciesKey] = 1;
  }
  if (info.habitatCompleted) M.habitatsDone++;
  bumpMissions(M, out, m => {
    if (m.kind === 'place') return 1;
    if (m.kind === 'hab') return m.hab === info.habKey ? 1 : 0;
    if (m.kind === 'species') return info.speciesCompleted ? 1 : 0;
    if (m.kind === 'habdone') return info.habitatCompleted ? 1 : 0;
    return 0;
  });
  // streak missions track the streak value rather than accumulating
  const ms = missionsFor(M.day);
  ms.forEach((m, i) => {
    if (m.kind === 'streak' && M.streak > M.prog[i]) {
      M.prog[i] = Math.min(m.goal, M.streak);
      if (M.prog[i] >= m.goal && !M.claimed[i]) {
        M.claimed[i] = true; M.missionsDone++;
        out.push({ type: 'mission', mission: m });
      }
    }
  });
  out.push(...checkBadges(M, ctx));
  return out;
}
export function onWrong(M) { M.wrong++; M.streak = 0; }
export function onZooClean(M, ctx, seconds) {
  const out = [];
  M.zooCleans++;
  if (M.bestTime === null || seconds < M.bestTime) M.bestTime = Math.round(seconds);
  out.push(...checkBadges(M, ctx));
  return out;
}
function bumpMissions(M, out, amountFor) {
  const ms = missionsFor(M.day);
  ms.forEach((m, i) => {
    if (M.claimed[i]) return;
    const add = amountFor(m);
    if (!add) return;
    M.prog[i] = Math.min(m.goal, M.prog[i] + add);
    if (M.prog[i] >= m.goal) {
      M.claimed[i] = true; M.missionsDone++;
      out.push({ type: 'mission', mission: m });
    }
  });
}
export function checkBadges(M, ctx) {
  const out = [];
  for (const b of BADGES) {
    if (M.badges[b.id]) continue;
    let ok = false;
    try { ok = !!b.check(M, ctx); } catch (_) { ok = false; }
    if (ok) { M.badges[b.id] = Date.now(); out.push({ type: 'badge', badge: b }); }
  }
  return out;
}
