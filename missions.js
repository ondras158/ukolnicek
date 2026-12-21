// Čistá logika misí: typy, šablony, řazení a formátování. Bez DOM, testuje se v Node.

export const MISSION_TYPES = {
  flowers:  { label: 'Květiny',    icon: '🌹', color: '#ff3d7f' },
  shopping: { label: 'Nákup',      icon: '🛒', color: '#2ee6a6' },
  coffee:   { label: 'Kafe',       icon: '☕', color: '#ffb347' },
  date:     { label: 'Rande',      icon: '💘', color: '#c86bff' },
  dinner:   { label: 'Jídlo',      icon: '🍝', color: '#ff7a45' },
  pickup:   { label: 'Vyzvednout', icon: '📦', color: '#4dc3ff' },
  gym:      { label: 'Fitko',      icon: '🏋️', color: '#7cff4d' },
  custom:   { label: 'Jiná mise',  icon: '⭐', color: '#ffe14d' },
};

export const PRESETS = [
  { type: 'flowers', title: 'Kup kytku', description: 'Zastav se v květinářství a vyber kytku, která se ti líbí.', reward: 'Pusa a večer na gauči' },
  { type: 'shopping', title: 'Nákup', description: 'Dojdi na nákup.', reward: 'Výběr filmu na dnešní večer', list: true },
  { type: 'coffee', title: 'Přines kafe', description: 'Vyzvedni kafe a dones ho do cíle. Nesmí vychladnout!', reward: 'Masáž zad (10 minut)' },
  { type: 'date', title: 'Rande', description: 'Dostav se na místo setkání. Dress code: tak, jak se ti líbí.', reward: 'Večeře na mě' },
  { type: 'dinner', title: 'Vyzvedni jídlo', description: 'Jídlo je objednané. Vyzvedni ho a dones domů.', reward: 'Já myju nádobí' },
  { type: 'pickup', title: 'Vyzvedni balík', description: 'Balík čeká na výdejním místě.', reward: 'Čokoláda dle výběru' },
  { type: 'gym', title: 'Fitko', description: 'Dojdi si zacvičit. Žádné výmluvy!', reward: 'Proteinová odměna dle výběru' },
  { type: 'custom', title: '', description: '', reward: '' },
];

export function typeOf(key) {
  return MISSION_TYPES[key] || MISSION_TYPES.custom;
}

// Aktivní dřív, pak podle termínu (bez termínu na konec), pak nejnovější.
export function sortMissions(list) {
  return [...list].sort((a, b) => {
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;
    if (a.done) return (b.doneAt || 0) - (a.doneAt || 0);
    if ((a.due || '') !== (b.due || '')) {
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due < b.due ? -1 : 1;
    }
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

export function stats(list) {
  const live = list.filter((m) => !m.deleted);
  const done = live.filter((m) => m.done).length;
  return { active: live.length - done, done };
}

export function hasLocation(m) {
  return typeof m.lat === 'number' && typeof m.lng === 'number';
}

export function navUrl(m) {
  if (!hasLocation(m)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}`;
}

function shiftDays(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function short(iso, todayIso) {
  const [y, m, d] = iso.split('-').map(Number);
  return y === Number(todayIso.slice(0, 4)) ? `${d}. ${m}.` : `${d}. ${m}. ${y}`;
}

export function formatDue(iso, todayIso) {
  if (!iso) return '';
  if (iso === todayIso) return 'dnes';
  if (iso === shiftDays(todayIso, 1)) return 'zítra';
  if (iso < todayIso) return `po termínu (${short(iso, todayIso)})`;
  return short(iso, todayIso);
}

export function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// ---------- hráči ----------

export const LEGACY_PLAYER = '_profile';

export const RELATIONS = {
  partnerka: { label: 'Partnerka', female: true },
  partner:   { label: 'Partner',   female: false },
  kamaradka: { label: 'Kamarádka', female: true },
  kamarad:   { label: 'Kamarád',   female: false },
};

function isPlayerDoc(d) {
  return d.kind === 'player' || (d.id === LEGACY_PLAYER && !!d.name);
}

// Hráči z dokumentů kolekce. Starý profil (_profile) je první hráč, partnerka.
export function playersFrom(items) {
  return items
    .filter(isPlayerDoc)
    .map((d) => ({ ...d, relation: RELATIONS[d.relation] ? d.relation : 'partnerka' }))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

// Mise z dokumentů kolekce. Mise bez playerId patří starému profilu.
// Kdo misi zadal: createdBy, u starých misí (z doby jednoho zadavatele) _config.legacyCreator.
export function missionsFrom(items) {
  const legacyCreator = items.find((d) => d.id === CONFIG_ID)?.legacyCreator || null;
  return items
    .filter((d) => !d.kind && !isPlayerDoc(d) && d.id !== LEGACY_PLAYER && d.title)
    .map((d) => ({
      ...d,
      playerId: (Array.isArray(d.playerIds) && d.playerIds[0]) || d.playerId || LEGACY_PLAYER,
      createdBy: d.createdBy || legacyCreator,
    }));
}

// ---------- společné mise ----------
// Mise může mít víc účastníků (playerIds; staré mise jen playerId). Splněná je, když ji
// potvrdí aspoň dva účastníci (u mise pro jednoho stačí on). Body dostane, kdo potvrdil.

export function participants(m) {
  if (Array.isArray(m?.playerIds) && m.playerIds.length) return m.playerIds;
  return m?.playerId ? [m.playerId] : [];
}

export function isParticipant(m, id) {
  return !!id && participants(m).includes(id);
}

export function confirmNeed(m) {
  return Math.max(1, Math.min(2, participants(m).length));
}

// Kdo už potvrdil (u nesplněné mise ti, kdo čekají na ostatní).
export function confirmedList(m) {
  const all = participants(m);
  if (Array.isArray(m?.confirmedBy)) return m.confirmedBy.filter((id) => all.includes(id));
  return m?.done ? all : []; // staré mise před potvrzováním
}

// Komu se splněná mise počítá.
export function creditedPlayers(m) {
  return m?.done ? confirmedList(m) : [];
}

export function confirmPatch(m, id, now = Date.now()) {
  const confirmedBy = [...new Set([...confirmedList(m), id])];
  const patch = { confirmedBy };
  if (!m.done && confirmedBy.length >= confirmNeed(m)) Object.assign(patch, { done: true, doneAt: now, doneBy: id });
  return patch;
}

// Zadavatel uzná misi za všechny účastníky.
export function acknowledgePatch(m, id, now = Date.now()) {
  return { confirmedBy: [...participants(m)], done: true, doneAt: now, doneBy: id };
}

export function reopenPatch() {
  return { done: false, doneAt: null, doneBy: null, confirmedBy: [], rewardGivenAt: null, rewardGivenBy: null };
}

// ---------- odměny ----------
// Splněná mise s odměnou čeká, dokud zadavatel neodklikne předání (rewardGivenAt).
// Připomínka sám sobě odměnu nedluží.

export function rewardStatus(m) {
  if (!m?.done || !(m.reward || '').trim()) return null;
  const who = participants(m);
  if (m.createdBy && who.length === 1 && who[0] === m.createdBy) return null;
  return m.rewardGivenAt ? 'given' : 'pending';
}

export function rewardsFor(list, me) {
  const byDone = (a, b) => (b.doneAt || 0) - (a.doneAt || 0);
  const pending = list.filter((m) => rewardStatus(m) === 'pending');
  return {
    toGive: pending.filter((m) => m.createdBy === me).sort(byDone),
    toGet: pending.filter((m) => m.createdBy !== me && isParticipant(m, me)).sort(byDone),
    given: list
      .filter((m) => rewardStatus(m) === 'given' && (m.createdBy === me || isParticipant(m, me)))
      .sort((a, b) => (b.rewardGivenAt || 0) - (a.rewardGivenAt || 0)),
  };
}

export function rewardGivenPatch(id, now = Date.now()) {
  return { rewardGivenAt: now, rewardGivenBy: id };
}

// Mužský/ženský tvar podle vztahu hráče (bez hráče ženský – původní nastavení).
export function fem(player, male, female) {
  const r = RELATIONS[player?.relation];
  return !r || r.female ? female : male;
}

export function missionStatus(m) {
  if (m.deleted) return 'deleted';
  return m.done ? 'done' : 'active';
}

export function durationMs(m) {
  if (!m.done && !m.doneAt) return null;
  if (typeof m.createdAt !== 'number' || typeof m.doneAt !== 'number') return null;
  return Math.max(0, m.doneAt - m.createdAt);
}

export function formatDuration(ms) {
  if (ms == null) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'pár vteřin';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  const dLabel = d === 1 ? 'den' : d <= 4 ? 'dny' : 'dní';
  return d < 3 && h % 24 ? `${d} ${dLabel} ${h % 24} h` : `${d} ${dLabel}`;
}

export function playerStats(list, playerId) {
  const mine = list.filter((m) => isParticipant(m, playerId));
  const done = mine.filter((m) => missionStatus(m) === 'done');
  const durations = done.map(durationMs).filter((x) => x != null);
  return {
    active: mine.filter((m) => missionStatus(m) === 'active').length,
    done: done.length,
    deleted: mine.filter((m) => m.deleted).length,
    avgMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
  };
}

// ---------- úrovně ----------

// Hodnosti po úrovních: xp = kolik bodů celkem je potřeba, m/f = mužský/ženský tvar.
export const LEVELS = [
  { xp: 0,    m: 'Nováček',      f: 'Nováček' },
  { xp: 30,   m: 'Pochůzkář',    f: 'Pochůzkářka' },
  { xp: 80,   m: 'Kurýr',        f: 'Kurýrka' },
  { xp: 150,  m: 'Parťák',       f: 'Parťačka' },
  { xp: 250,  m: 'Profesionál',  f: 'Profesionálka' },
  { xp: 380,  m: 'Specialista',  f: 'Specialistka' },
  { xp: 550,  m: 'Veterán',      f: 'Veteránka' },
  { xp: 760,  m: 'Eso',          f: 'Eso' },
  { xp: 1000, m: 'Legenda',      f: 'Legenda' },
  { xp: 1300, m: 'Mistr misí',   f: 'Mistryně misí' },
];
const LEVEL_STEP = 350; // za každou další úroveň nad poslední hodností

export const XP_BASE = 10;
export const XP_ON_TIME = 5;
export const XP_FAST = 5;
export const XP_SELF = 2; // mise zadaná sama sobě (připomínka) – bez bonusů
const FAST_MS = 2 * 3600000;

function localISO(ms) {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// Body za jednu misi s rozpisem, za co jsou.
export function missionXp(m, playerId = m?.playerId) {
  if (!m?.done) return { total: 0, parts: [] };
  if (playerId != null && participants(m).length && !creditedPlayers(m).includes(playerId)) return { total: 0, parts: [] };
  // Ruční bonus (dodatečné body) – pevný počet bez dalších pravidel.
  if (typeof m.bonusXp === 'number') return { total: m.bonusXp, parts: [{ label: 'Bonus', xp: m.bonusXp }] };
  // Mise jen sama sobě = připomínka. Ve společné misi potvrzuje i někdo další, tak platí plné body.
  if (m.createdBy && m.createdBy === playerId && participants(m).length <= 1) return { total: XP_SELF, parts: [{ label: 'Vlastní mise', xp: XP_SELF }] };
  const parts = [{ label: 'Mise splněna', xp: XP_BASE }];
  if (m.due && typeof m.doneAt === 'number' && localISO(m.doneAt) <= m.due) parts.push({ label: 'V termínu', xp: XP_ON_TIME });
  const ms = durationMs(m);
  if (ms != null && ms <= FAST_MS) parts.push({ label: 'Bleskovka (do 2 h)', xp: XP_FAST });
  return { total: parts.reduce((a, p) => a + p.xp, 0), parts };
}

// Body hráče ze všech jeho splněných misí (i těch, které se pak skryly).
export function playerXp(list, playerId) {
  return list.filter((m) => isParticipant(m, playerId)).reduce((a, m) => a + missionXp(m, playerId).total, 0);
}

export function levelFor(xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++;
  let level = i + 1;
  let start = LEVELS[i].xp;
  let next = LEVELS[i + 1]?.xp;
  if (next == null) {
    const extra = Math.floor((xp - start) / LEVEL_STEP);
    level += extra;
    start += extra * LEVEL_STEP;
    next = start + LEVEL_STEP;
  }
  const need = next - start;
  const into = xp - start;
  return { level, xp, into, need, progress: into / need, rank: LEVELS[i] };
}

export function rankTitle(lv, player) {
  return fem(player, lv.rank.m, lv.rank.f);
}

// ---------- upozornění ----------

export const CONFIG_ID = '_config'; // { kind: 'config', pushWorker: 'https://…workers.dev' }
export const GIVER_ID = '_giver';   // starý dokument zadavatele (už se nepoužívá, jen se z něj uklízí)

// Přidá odběr (bez duplicit podle endpointu), drží nejvýš 5 posledních zařízení.
export function mergeSubscription(list, sub) {
  const rest = (list || []).filter((s) => s.endpoint !== sub.endpoint);
  return [...rest, sub].slice(-5);
}

export function removeEndpoints(list, endpoints) {
  const gone = new Set(endpoints);
  return (list || []).filter((s) => !gone.has(s.endpoint));
}

// ---------- seznam v popisu (např. nákup) ----------

const BULLET = /^\s*(?:[-*•·–]|\d+[.)])\s*/;

// Rozpozná v popisu seznam položek. Vrací { intro, items } nebo null, když je to obyčejný text.
// Seznam = aspoň 2 řádky (s odrážkami nebo bez), nebo aspoň 3 krátké položky oddělené čárkou/středníkem.
export function parseList(text) {
  if (!text || !text.trim()) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    let intro = '';
    if (lines[0].endsWith(':') && !BULLET.test(lines[0])) intro = lines.shift();
    const items = lines.map((l) => l.replace(BULLET, '').trim()).filter(Boolean);
    if (items.length >= 2 || (intro && items.length >= 1)) return { intro, items };
    return null;
  }
  const one = lines[0];
  const m = one.match(/^([^:]{1,60}):\s*(.+)$/);
  const intro = m ? m[1].trim() + ':' : '';
  const rest = m ? m[2] : one;
  const parts = rest.split(/\s*[,;]\s*/).map((p) => p.replace(BULLET, '').trim()).filter(Boolean);
  const short = parts.every((p) => p.length <= 30 && p.split(/\s+/).length <= 4);
  if (parts.length >= 3 && short) return { intro, items: parts };
  return null;
}

// Klíč položky pro uložení odškrtnutí (nezávislý na pořadí a velikosti písmen).
export function listKey(item) {
  return item.trim().toLowerCase().replace(/\s+/g, ' ');
}

// Rozdělí vložený text na položky seznamu (čárky, středníky, řádky; odrážky pryč).
export function splitItems(text) {
  return (text || '').split(/[,;\r\n]+/).map((p) => p.replace(BULLET, '').trim()).filter(Boolean);
}

// Seznam mise: samostatné pole items (z formuláře), jinak seznam rozpoznaný v popisu.
export function missionList(m) {
  if (Array.isArray(m.items) && m.items.length) return { intro: m.description || '', items: m.items };
  return parseList(m.description);
}
