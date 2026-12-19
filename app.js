"use strict";
// Weekly: plan the week's sessions on days and tick them off.
// Each week holds a fixed number of sessions per kind (the targets). Weeks are keyed by their Monday, "YYYY-MM-DD".

// Simon's own goals and reasons for each kind, shown on the start page and in each session's sheet.
const TYPES = [
  { id: "styrka", name: "Styrka", detail: "fokus på ryggen", why: "För att klara mycket arbete vid ladan, på en nivå du klarar utan att överanstränga dig." },
  { id: "kondition", name: "Kondition", detail: "20 minuter", why: "För mer ork och hälsa på lång sikt." },
  { id: "rehab", name: "Rehab", detail: "", why: "För mindre smärta i vardagen och möjligheten att göra det du vill i framtiden." },
];
const TYPE = Object.fromEntries(TYPES.map(t => [t.id, t]));
const DEFAULT_TARGETS = { styrka: 2, kondition: 2, rehab: 5 };
const MAX_TARGET = 14;
const STORE_KEY = "wo.vecka.v1";
const DAYS = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];
const DAYS_SHORT = ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"];
const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
const MONTHS_SHORT = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

// ---------- Dates ----------
const pad = n => String(n).padStart(2, "0");
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekday = d => (d.getDay() + 6) % 7; // 0 = Monday
const mondayOf = d => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -weekday(d));
const isWeekKey = k => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && dateKey(parseKey(k)) === k && parseKey(k).getDay() === 1;
function isoWeek(monday) {
  const thursday = addDays(monday, 3);
  const jan4 = new Date(thursday.getFullYear(), 0, 4);
  return 1 + Math.round((thursday - mondayOf(jan4)) / 864e5 / 7);
}
function weekRange(monday) {
  const sunday = addDays(monday, 6);
  if (monday.getMonth() === sunday.getMonth()) return `${monday.getDate()}–${sunday.getDate()} ${MONTHS[monday.getMonth()]}`;
  return `${monday.getDate()} ${MONTHS_SHORT[monday.getMonth()]} – ${sunday.getDate()} ${MONTHS_SHORT[sunday.getMonth()]}`;
}
const dayDate = (monday, i) => { const d = addDays(monday, i); return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; };

// ---------- State ----------
const clampTarget = n => Math.max(0, Math.min(MAX_TARGET, Math.round(Number(n)) || 0));
function cleanTargets(t) {
  const out = {};
  for (const { id } of TYPES) out[id] = t && Number.isFinite(Number(t[id])) ? clampTarget(t[id]) : DEFAULT_TARGETS[id];
  return out;
}
const isDateKey = k => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && dateKey(parseKey(k)) === k;
const stampOk = t => Number.isFinite(t) && t > 0;
const validDay = d => Number.isInteger(d) && d >= 0 && d <= 6 ? d : null;
function cleanWeek(w) {
  if (!w || !Array.isArray(w.sessions)) return null;
  const seen = new Set();
  const sessions = w.sessions.filter(s => s && TYPE[s.type] && typeof s.id === "string" && !seen.has(s.id) && seen.add(s.id))
    .map(s => {
      const done = s.done === true;
      const out = { id: s.id, type: s.type, day: validDay(s.day), plan: validDay(s.plan), done, doneAt: done && isDateKey(s.doneAt) ? s.doneAt : null };
      for (const f of ["at", "tAt", "pAt"]) if (stampOk(s[f])) out[f] = s[f];
      return out;
    });
  const out = { targets: cleanTargets(w.targets), sessions };
  for (const f of ["updatedAt", "targetsAt"]) if (stampOk(w[f])) out[f] = w[f];
  // gone: id -> { at, soft }. soft = taken away by a lower target, which never takes a ticked session.
  const gone = {};
  if (Array.isArray(w.gone)) w.gone.forEach(id => { if (typeof id === "string") gone[id] = { at: 0, soft: false }; });
  else if (w.gone && typeof w.gone === "object") for (const [id, g] of Object.entries(w.gone)) if (g && stampOk(g.at)) gone[id] = { at: g.at, soft: g.soft === true };
  if (Object.keys(gone).length) out.gone = gone;
  if (w.gen === true) out.gen = true;
  return out;
}
// Checks and repairs stored or imported data. Returns null when it is not Weekly data at all.
function parseState(raw) {
  if (!raw || raw.v !== 1 || typeof raw.weeks !== "object" || raw.weeks === null) return null;
  const weeks = {};
  for (const [k, w] of Object.entries(raw.weeks)) { const c = isWeekKey(k) && cleanWeek(w); if (c) weeks[k] = c; }
  const out = { v: 1, targets: cleanTargets(raw.targets), weeks };
  for (const f of ["targetsAt", "resetAt"]) if (stampOk(raw[f])) out[f] = raw[f];
  return out;
}
function load() {
  try { const parsed = parseState(JSON.parse(localStorage.getItem(STORE_KEY))); if (parsed) return parsed; } catch (e) {}
  return { v: 1, targets: { ...DEFAULT_TARGETS }, weeks: {} };
}
let state = load();
function saveLocal() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {} }
// Every save also goes to the cloud a moment later, when a GitHub repo is connected (see Cloud below).
function save() { saveLocal(); scheduleSync(); }

let counter = 0;
const newId = type => `${type}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// A week that has not been touched yet is drawn from the targets, with each session on the day it was planned for last time.
// `plan` is the day the session was planned for; `day` is where it sits now, which moves to today when a later session is ticked off early.
// Weeks up to the current one are stored as they come (see fillWeeks), so every week counts in the statistics,
// also weeks when the app was never opened. Weeks ahead are only stored once something in them changes.
function previousWeek(key) {
  const keys = Object.keys(state.weeks).filter(k => k < key).sort();
  return keys.length ? state.weeks[keys[keys.length - 1]] : null;
}
function generateWeek(key, targets = state.targets) {
  const prev = previousWeek(key);
  const sessions = [];
  for (const { id } of TYPES) {
    const days = prev ? prev.sessions.filter(s => s.type === id && s.plan !== null).map(s => s.plan).sort((a, b) => a - b) : [];
    for (let i = 0; i < targets[id]; i++) sessions.push({ id: `${key}-${id}-${i}`, type: id, day: days[i] ?? null, plan: days[i] ?? null, done: false, doneAt: null });
  }
  // gen: made by the app and not touched since. Such a week never wins over a real one from another device,
  // and it is made again from the weeks before it after a merge.
  return { targets: { ...targets }, sessions, gen: true };
}
const weekFor = key => state.weeks[key] || generateWeek(key);
// Stores every week from the first one used up to the current week, in order, so each takes its plan from the one before.
// Returns true when something was added.
function fillWeeks() {
  const now = todayKey();
  const keys = Object.keys(state.weeks).filter(k => k <= now).sort();
  let key = keys.length ? keys[0] : now, added = false;
  for (let guard = 0; key <= now && guard < 1000; guard++) {
    if (!state.weeks[key]) { state.weeks[key] = generateWeek(key); added = true; }
    key = dateKey(addDays(parseKey(key), 7));
  }
  return added;
}
// The newest version of a week wins when devices are merged. An edit is always stamped later than the version it
// was made on, even when this device's clock is behind another's.
// Each session that changes gets the time (at), and a removed session is remembered (gone), so devices can be
// merged session by session.
// Ticking (done, doneAt) and placing (day, plan) are stamped apart (tAt, pAt), so a tick on one device and a move
// of the same session on another both survive. soft marks removals made by a lower target.
const tickOf = s => `${s.done}|${s.doneAt}`, placeOf = s => `${s.day}|${s.plan}`;
function editWeek(w, fn, soft = false) {
  const before = new Map(w.sessions.map(s => [s.id, { tick: tickOf(s), place: placeOf(s) }]));
  const targetsBefore = JSON.stringify(w.targets);
  fn(w);
  const stamp = Math.max(Date.now(), (w.updatedAt || 0) + 1, (w.targetsAt || 0) + 1, ...w.sessions.map(s => (s.at || 0) + 1));
  for (const s of w.sessions) {
    const b = before.get(s.id);
    if (!b || b.tick !== tickOf(s)) s.tAt = s.at = stamp;
    if (!b || b.place !== placeOf(s)) s.pAt = s.at = stamp;
  }
  const ids = new Set(w.sessions.map(s => s.id));
  for (const id of before.keys()) if (!ids.has(id)) (w.gone = w.gone || {})[id] = { at: stamp, soft };
  if (JSON.stringify(w.targets) !== targetsBefore) w.targetsAt = stamp;
  w.updatedAt = stamp;
  delete w.gen;
}
function change(key, fn) {
  if (!state.weeks[key]) state.weeks[key] = generateWeek(key);
  editWeek(state.weeks[key], fn);
  save();
  render();
}
const doneCount = (week, type) => week.sessions.filter(s => s.type === type && s.done).length;
const weekComplete = week => TYPES.every(({ id }) => doneCount(week, id) >= week.targets[id]) && TYPES.some(({ id }) => week.targets[id] > 0);

// Brings the number of sessions of one kind in line with a new target. Done sessions are never removed;
// among the rest, unplanned ones go first, then the latest in the week.
// New sessions take the first free slot id of the week (key-type-i), so two devices adding to the same target make
// the same session rather than two.
function fitToTarget(key, week, type, n) {
  week.targets[type] = n;
  const mine = () => week.sessions.filter(s => s.type === type);
  for (let slot = 0; mine().length < n; slot++) {
    const id = `${key}-${type}-${slot}`;
    if (!week.sessions.some(s => s.id === id)) week.sessions.push({ id, type, day: null, plan: null, done: false, doneAt: null });
  }
  while (mine().length > n) {
    const removable = mine().filter(s => !s.done).sort((a, b) => (b.day ?? 99) - (a.day ?? 99));
    if (!removable.length) break;
    week.sessions.splice(week.sessions.indexOf(removable[0]), 1);
  }
}

// ---------- View state ----------
const app = document.getElementById("app");
const todayKey = () => dateKey(mondayOf(new Date()));
let viewKey = todayKey();

const ICON = {
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  update: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3l1.7-1.8"/><path d="M20 20v-4.5h-4.5"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.5 4 4 9-9"/></svg>',
};
// Soft shapes for the tiles, in the spirit of the RECIPES covers.
const BLOBS = {
  styrka: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path d="M46 120C38 86 58 52 94 46c34-6 62 16 66 48 4 30-14 58-44 66-30 8-62-8-70-40Z"/></svg>',
  kondition: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path d="M40 132c0-40 30-74 70-80 18-3 22 14 8 22-24 14-36 34-38 60-1 14-40 14-40-2Z"/><circle cx="140" cy="70" r="22"/></svg>',
  rehab: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path d="M120 40c-38 4-66 36-62 74 4 36 36 60 70 54 12-2 22-8 30-16-30 2-56-18-60-48-3-26 6-50 22-64Z"/></svg>',
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Where today falls relative to the week on screen: "past", "current" or "future".
function weekWhen(key) { const now = todayKey(); return key === now ? "current" : key < now ? "past" : "future"; }
const todayIndex = () => weekday(new Date());

function sessionMeta(s, key) {
  if (s.done) return { text: "Klart", missed: false };
  const when = weekWhen(key);
  const passed = s.day !== null && (when === "past" || (when === "current" && s.day < todayIndex()));
  return passed ? { text: "Inte gjort", missed: true } : { text: "", missed: false };
}
function sessionRow(s, key) {
  const name = TYPE[s.type].name;
  const meta = sessionMeta(s, key);
  return `<li class="srow t-${s.type}${s.done ? " done" : ""}">
    <button class="check" data-toggle="${s.id}" aria-pressed="${s.done}" aria-label="${s.done ? "Ångra" : "Bocka av"} ${name}"><i>${ICON.check}</i></button>
    <button class="srow-main" data-open="${s.id}"><span class="srow-name">${name}</span>${meta.text ? `<span class="srow-meta${meta.missed ? " missed" : ""}">${meta.text}</span>` : ""}<span class="mark" aria-hidden="true">›</span></button>
  </li>`;
}
const byType = (a, b) => TYPES.findIndex(t => t.id === a.type) - TYPES.findIndex(t => t.id === b.type);

function tilesHtml(week) {
  return `<div class="tiles">${TYPES.map(({ id, name }) => {
    const done = doneCount(week, id), target = week.targets[id];
    const pips = Math.max(target, done);
    return `<div class="tile t-${id}" role="img" aria-label="${name}: ${done} av ${target} klara">${BLOBS[id]}
      <span class="tile-count">${done}<small> / ${target}</small></span>
      <span class="tile-name">${name}</span>
      <span class="pips">${Array.from({ length: Math.min(pips, MAX_TARGET) }, (_, i) => `<i class="pip${i < done ? " on" : ""}"></i>`).join("")}</span>
    </div>`;
  }).join("")}</div>`;
}

// ---------- Charts ----------
// One small column chart per kind (small multiples), each titled, so identity never rests on colour alone.
// Done sessions per week as columns, the week's target as a dashed reference line. The current week is drawn lighter.
const CHART_WEEKS = 12;
const chartKeys = () => Object.keys(state.weeks).filter(k => k <= todayKey()).sort().slice(-CHART_WEEKS);
function chartSvg(type, keys) {
  const W = Math.max(260, Math.min(600, document.documentElement.clientWidth - 40)), H = 132;
  const left = 22, right = 44, top = 14, bottom = 22, plotW = W - left - right, plotH = H - top - bottom;
  const weeks = keys.map(k => state.weeks[k]);
  const done = weeks.map(w => doneCount(w, type)), targets = weeks.map(w => w.targets[type]);
  const ymax = Math.max(1, ...done, ...targets);
  const y = v => top + plotH - (v / ymax) * plotH;
  const slot = plotW / keys.length, barW = Math.min(24, slot * 0.62);
  const now = todayKey();
  let out = `<line class="ch-grid" x1="${left}" x2="${left + plotW}" y1="${y(0)}" y2="${y(0)}"/>
    <line class="ch-grid" x1="${left}" x2="${left + plotW}" y1="${y(ymax)}" y2="${y(ymax)}"/>
    <text class="ch-tick" x="${left - 6}" y="${y(0) + 4}" text-anchor="end">0</text>
    <text class="ch-tick" x="${left - 6}" y="${y(ymax) + 4}" text-anchor="end">${ymax}</text>`;
  keys.forEach((k, i) => {
    const cx = left + slot * (i + 0.5), v = done[i], current = k === now;
    if (v > 0) {
      const x = cx - barW / 2, yt = y(v), h = y(0) - yt, r = Math.min(4, h, barW / 2);
      out += `<path class="ch-bar${current ? " current" : ""}" d="M${x} ${y(0)}V${yt + r}Q${x} ${yt} ${x + r} ${yt}H${x + barW - r}Q${x + barW} ${yt} ${x + barW} ${yt + r}V${y(0)}Z"/>`;
    }
    out += `<text class="ch-tick" x="${cx}" y="${H - 6}" text-anchor="middle">${isoWeek(parseKey(k))}</text>`;
  });
  // The target as a dashed step line over the weeks, named at its end.
  const steps = targets.map((t, i) => `${i ? "L" : "M"}${left + slot * i} ${y(t)}H${left + slot * (i + 1)}`).join("");
  out += `<path class="ch-ref" d="${steps}"/><text class="ch-ref-label" x="${left + plotW + 6}" y="${y(targets[targets.length - 1]) + 4}">Mål ${targets[targets.length - 1]}</text>`;
  // Last value named on its cap.
  const li = keys.length - 1;
  if (done[li] > 0) out += `<text class="ch-val" x="${left + slot * (li + 0.5)}" y="${y(done[li]) - 5}" text-anchor="middle">${done[li]}</text>`;
  // Hit areas: the whole slot, bigger than the bar, reachable by keyboard too.
  keys.forEach((k, i) => {
    const tip = `${done[i]} av ${targets[i]}|Vecka ${isoWeek(parseKey(k))}${k === now ? ", pågår" : ""}`;
    out += `<rect class="ch-hit" x="${left + slot * i}" y="${top - 6}" width="${slot}" height="${plotH + 6}" tabindex="0" data-tip="${tip}" data-x="${left + slot * (i + 0.5)}" aria-label="${tip.replace("|", ", ")}"/>`;
  });
  return `<svg class="ch t-${type}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${TYPE[type].name}, klara pass per vecka">${out}</svg>`;
}
function chartsHtml() {
  const keys = chartKeys();
  if (keys.length < 2) return "";
  const shown = TYPES.filter(({ id }) => keys.some(k => state.weeks[k].targets[id] > 0 || doneCount(state.weeks[k], id) > 0));
  if (!shown.length) return "";
  return `<div class="charts">${shown.map(({ id, name }) => `<figure class="chart">
      <figcaption><span class="dot t-${id}"></span>${name}<span class="ch-sub">klara pass per vecka</span></figcaption>
      ${chartSvg(id, keys)}<div class="ch-tip" hidden><b></b><span></span></div></figure>`).join("")}
    <details class="ch-table"><summary>Visa som tabell</summary><table>
      <thead><tr><th>Vecka</th>${shown.map(t => `<th>${t.name}</th>`).join("")}</tr></thead>
      <tbody>${keys.slice().reverse().map(k => `<tr><td>${isoWeek(parseKey(k))}${k === todayKey() ? " (pågår)" : ""}</td>${shown.map(t => `<td>${doneCount(state.weeks[k], t.id)} av ${state.weeks[k].targets[t.id]}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></details></div>`;
}
function showTip(hit) {
  const fig = hit.closest(".chart"), tip = fig.querySelector(".ch-tip");
  const [value, label] = hit.dataset.tip.split("|");
  tip.querySelector("b").textContent = value;
  tip.querySelector("span").textContent = label;
  tip.hidden = false;
  fig.querySelectorAll(".ch-hit.on").forEach(h => h.classList.remove("on"));
  hit.classList.add("on");
  // In the calendar, which scrolls sideways, the square's place on screen is what counts.
  const r = hit.getBoundingClientRect(), x = hit.closest(".heat-scroll") ? r.left + r.width / 2 - fig.getBoundingClientRect().left : Number(hit.dataset.x), max = fig.clientWidth - tip.offsetWidth;
  tip.style.left = `${Math.max(0, Math.min(max, x - tip.offsetWidth / 2))}px`;
  if (hit.closest(".heat-scroll")) tip.style.top = `${r.top - fig.getBoundingClientRect().top - tip.offsetHeight - 8}px`;
}
function hideTips(fig) {
  (fig ? [fig] : document.querySelectorAll(".chart")).forEach(f => { f.querySelector(".ch-tip").hidden = true; f.querySelectorAll(".ch-hit.on").forEach(h => h.classList.remove("on")); });
}
document.addEventListener("pointermove", e => { const hit = e.target.closest && e.target.closest(".ch-hit"); if (hit) showTip(hit); });
// On touch a tap shows the tooltip (see the click handler) and a tap elsewhere hides it; leaving only hides for mouse and pen.
document.addEventListener("pointerout", e => { if (e.pointerType === "touch") return; const fig = e.target.closest && e.target.closest(".chart"); if (fig && !fig.contains(e.relatedTarget)) hideTips(fig); });
document.addEventListener("focusin", e => { if (e.target.classList && e.target.classList.contains("ch-hit")) showTip(e.target); });
document.addEventListener("focusout", e => { if (e.target.classList && e.target.classList.contains("ch-hit")) hideTips(e.target.closest(".chart")); });
document.addEventListener("scroll", e => { if (e.target.classList && e.target.classList.contains("heat-scroll")) hideTips(e.target.closest(".chart")); }, { capture: true, passive: true });
let lastWidth = document.documentElement.clientWidth;
window.addEventListener("resize", () => {
  const w = document.documentElement.clientWidth;
  if (w === lastWidth) return;
  lastWidth = w;
  // Redrawing mid-drag would pull the touched row out from under the finger; wait until the drag ends.
  if (typeof drag !== "undefined" && drag) pendingRender = true; else render();
});

// Statistics over the weeks that are over. Extra sessions count, so a kind can pass 100 %.
function statsHtml() {
  const now = todayKey();
  const keys = Object.keys(state.weeks).filter(k => k < now).sort();
  if (!keys.length) return "";
  const weeks = keys.map(k => state.weeks[k]);
  const complete = weeks.filter(weekComplete).length;
  let streak = 0;
  for (let i = weeks.length - 1; i >= 0 && weekComplete(weeks[i]); i--) streak++;
  if (state.weeks[now] && weekComplete(state.weeks[now])) streak++;
  const rows = TYPES.map(({ id, name }) => {
    const done = weeks.reduce((n, w) => n + doneCount(w, id), 0), target = weeks.reduce((n, w) => n + w.targets[id], 0);
    if (!target && !done) return "";
    const pct = target ? `${Math.round(100 * done / target)} %` : "";
    return `<li class="t-${id}"><span class="stepper-name"><span class="dot"></span>${name}</span><span class="st-val">${done} av ${target} pass${pct ? ` · <b>${pct}</b>` : ""}</span></li>`;
  }).join("");
  const since = `Sedan vecka ${isoWeek(parseKey(keys[0]))}${parseKey(keys[0]).getFullYear() !== new Date().getFullYear() ? ` ${parseKey(keys[0]).getFullYear()}` : ""}, ${keys.length} ${keys.length === 1 ? "vecka" : "veckor"}`;
  return `<h2 class="label">Statistik</h2>${chartsHtml()}<p class="hint stats-hint">${since}. Den här veckan räknas när den är slut.</p>
    <ul class="stats">${rows}
      <li><span>Veckor med allt klart</span><span class="st-val">${complete} av ${keys.length}</span></li>
      <li><span>Klara veckor i rad</span><span class="st-val">${streak}</span></li>
    </ul>`;
}

const goalLine = (type, n) => [`${n} ${n === 1 ? "pass" : "pass"} i veckan`, TYPE[type].detail].filter(Boolean).join(" · ");
function goalsHtml(week) {
  return `<h2 class="label">Målen</h2><ul class="goals">${TYPES.filter(({ id }) => week.targets[id] > 0).map(({ id, name, why }) =>
    `<li class="t-${id}"><span class="dot"></span><span><b>${name}</b> <span class="g-what">${goalLine(id, week.targets[id])}</span><span class="g-why">${why}</span></span></li>`).join("")}</ul>`;
}

function historyHtml() {
  const now = todayKey();
  const keys = Object.keys(state.weeks).filter(k => k < now && state.weeks[k].sessions.length).sort().reverse().slice(0, 12);
  if (!keys.length) return "";
  return `<h2 class="label">Tidigare veckor</h2><ul class="history">${keys.map(k => {
    const w = state.weeks[k];
    const meta = TYPES.map(({ id, name }) => `${name} ${doneCount(w, id)}/${w.targets[id]}`).join(" · ");
    return `<li><button data-week="${k}"><span class="h-text"><span>Vecka ${isoWeek(parseKey(k))}</span><span class="h-meta">${meta}</span></span>${weekComplete(w) ? '<span class="h-ok">Klar</span>' : '<span class="mark" aria-hidden="true">›</span>'}</button></li>`;
  }).join("")}</ul>`;
}

// All training over time, at the bottom of the start page: a calendar with one square per day, darker the more
// sessions were done that day (one hue, light to dark). Weeks run left to right, the newest at the right edge.
// At least HEAT_MIN weeks are drawn; days before the first stored week and days still to come are empty outlines.
const HEAT_MIN = 12, HEAT_STEP = 16, HEAT_CELL = 13;
function heatHtml() {
  const stored = Object.keys(state.weeks).sort();
  if (!stored.length) return "";
  const now = todayKey(), today = dateKey(new Date()), first = stored[0];
  const perDay = {};
  // By the day it was done, and only days that have come: a tick in a week ahead waits until its day.
  for (const k of stored) for (const x of state.weeks[k].sessions) if (x.done && x.doneAt && x.doneAt <= today) (perDay[x.doneAt] = perDay[x.doneAt] || []).push(x.type);
  const total = Object.values(perDay).reduce((n, l) => n + l.length, 0), days = Object.keys(perDay).length;
  if (!total) return "";
  const span = Math.round((parseKey(now) - parseKey(first)) / 6048e5) + 1;
  // Enough weeks to fill the width; more than fit scroll sideways, with the day letters standing still.
  const fit = Math.floor((Math.min(600, document.documentElement.clientWidth - 40) - 20 + 3) / HEAT_STEP);
  const cols = Math.max(HEAT_MIN, fit, span), start = addDays(parseKey(now), -7 * (cols - 1));
  const left = 1.5, top = 18, W = left + cols * HEAT_STEP, H = top + 7 * HEAT_STEP;
  const labels = [0, 2, 4, 6].map(r => `<text class="ch-tick" x="0" y="${top + r * HEAT_STEP + 10}">${DAYS_SHORT[r][0]}</text>`).join("");
  let out = "";
  let lastMonth = -1, lastLabel = -99;
  for (let c = 0; c < cols; c++) {
    const mon = addDays(start, 7 * c), m = addDays(mon, 6).getMonth(), lx = left + c * HEAT_STEP;
    if (m !== lastMonth && c < cols - 1) {
      // A month that only just shows at the left edge gives way to the next one.
      const nextChange = c + 1 < cols && addDays(mon, 13).getMonth() !== m;
      // Nor is a label drawn that would stick halfway out at the left edge when the newest weeks show.
      const cut = c < cols - fit && c >= cols - fit - 2;
      if (!(c === 0 && nextChange) && !cut && lx - lastLabel >= 28) { out += `<text class="ch-tick" x="${lx}" y="11">${MONTHS_SHORT[m]}</text>`; lastLabel = lx; }
    }
    lastMonth = m;
    for (let r = 0; r < 7; r++) {
      const d = addDays(mon, r), k = dateKey(d), x = left + c * HEAT_STEP, y = top + r * HEAT_STEP;
      const list = perDay[k] || [], n = list.length;
      const cls = k > today || (k < first && !n) ? "out" : `l${Math.min(3, n)}`;
      out += `<rect class="hm ${cls}${k === today ? " today" : ""}" x="${x}" y="${y}" width="${HEAT_CELL}" height="${HEAT_CELL}" rx="3"/>`;
      if (cls === "out") continue;
      const what = TYPES.map(({ id, name }) => { const i = list.filter(t => t === id).length; return i ? (i > 1 ? `${name} ×${i}` : name) : ""; }).filter(Boolean).join(", ");
      const tip = `${n ? `${n} pass` : "Inget pass"}|${DAYS_SHORT[r]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${what ? ` · ${what}` : ""}`;
      out += `<rect class="ch-hit hm-hit" x="${x - 1.5}" y="${y - 1.5}" width="${HEAT_STEP}" height="${HEAT_STEP}" data-tip="${esc(tip)}" data-x="${x + HEAT_CELL / 2}"/>`;
    }
  }
  // Tiles and table count the same way as the calendar: by the day each session was done.
  const weeksWith = stored.filter(k => k <= now);
  const daysOf = k => [0, 1, 2, 3, 4, 5, 6].map(i => perDay[dateKey(addDays(parseKey(k), i))] || []);
  const inWeek = k => daysOf(k).reduce((n, l) => n + l.length, 0);
  const over = weeksWith.filter(k => k < now);
  const avg = over.length ? over.reduce((n, k) => n + inWeek(k), 0) / over.length : null;
  const best = Math.max(0, ...weeksWith.map(inWeek));
  const fmt = v => (Math.round(v * 10) / 10).toString().replace(".", ",");
  return `<h2 class="label">Över tid</h2>
    <div class="heat-nums">
      <p><b>${total}</b><span>pass totalt</span></p>
      <p><b>${days}</b><span>${days === 1 ? "träningsdag" : "träningsdagar"}</span></p>
      <p><b>${avg === null ? best : fmt(avg)}</b><span>${avg === null ? "bästa veckan" : "pass per vecka i snitt"}</span></p>
    </div>
    <figure class="chart heat">
      <figcaption class="sr-only">Klara pass per dag sedan vecka ${isoWeek(parseKey(first))}. Siffrorna per dag finns i tabellen.</figcaption>
      <div class="heat-row"><svg class="heat-days" width="20" height="${H}" aria-hidden="true">${labels}</svg><div class="heat-scroll" style="max-width:${left + fit * HEAT_STEP}px"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${out}</svg></div></div>
      <div class="ch-tip" hidden><b></b><span></span></div>
      <div class="heat-legend" aria-hidden="true">Pass per dag <i class="hm-key l0"></i>0 <i class="hm-key l1"></i>1 <i class="hm-key l2"></i>2 <i class="hm-key l3"></i>3+ <i class="hm-key today"></i>idag</div>
    </figure>
    <details class="ch-table"><summary>Visa som tabell</summary><table>
      <thead><tr><th>Vecka</th><th>Pass</th><th>Dagar</th></tr></thead>
      <tbody>${weeksWith.slice().reverse().map(k => { const ds = daysOf(k); return `<tr><td>${isoWeek(parseKey(k))}${k === now ? " (pågår)" : ""}</td><td>${inWeek(k)}</td><td>${ds.map((l, i) => l.length ? `${DAYS_SHORT[i]}${l.length > 1 ? ` ${l.length}` : ""}` : "").filter(Boolean).join(", ") || "–"}</td></tr>`; }).join("")}</tbody>
    </table></details>`;
}

// The start page: the week at a glance, today's sessions, the goals and the statistics.
// The week's schedule, where sessions are moved between days, is its own view (see planHtml).
let mode = "dash";
const scrollMemo = {};
function dashHtml(key, monday, week, when) {
  const today = when === "current" ? week.sessions.filter(s => s.day === todayIndex()).sort(byType) : [];
  return `
  <div class="gutter top-bar"><div class="wrap top">
    <h1 class="wordmark">WEEKLY</h1>
    <div class="nav-right">
      ${syncBadgeHtml()}
      <button class="icon-btn" data-update aria-label="Uppdatera appen">${ICON.update}</button>
      <button class="icon-btn" data-settings aria-label="Inställningar">${ICON.settings}</button>
    </div>
  </div></div>
  <div class="scroll gutter"><div class="wrap">
    ${cloudBannerHtml()}
    <div class="week-head">
      <button class="icon-btn" data-shift="-1" aria-label="Föregående vecka">${ICON.prev}</button>
      <div><h2 class="week-title">Vecka ${isoWeek(monday)}</h2><p class="week-dates">${weekRange(monday)}${when === "current" ? " · denna vecka" : ""}</p></div>
      <button class="icon-btn" data-shift="1" aria-label="Nästa vecka">${ICON.next}</button>
    </div>
    ${when !== "current" ? '<button class="back-now" data-week="now">Till denna vecka</button>' : ""}
    ${tilesHtml(week)}
    ${weekComplete(week) ? '<p class="week-done">Alla veckans pass är klara.</p>' : ""}
    ${planCardHtml(week, when)}
    ${when === "current" ? `<h2 class="label">Idag</h2>${today.length ? `<ul class="today-list">${today.map(s => sessionRow(s, key)).join("")}</ul>` : '<p class="hint">Inget pass planerat idag.</p>'}` : ""}
    ${when !== "past" ? goalsHtml(week) : ""}
    ${statsHtml()}
    ${historyHtml()}
    ${heatHtml()}
    <div class="bottom"></div>
  </div></div>`;
}
// The button into the schedule, with the week in miniature: one column per day, one dot per session.
function planCardHtml(week, when) {
  const open = week.sessions.filter(s => s.day === null && !s.done).length;
  const sub = when === "past" ? "Se hur veckan blev" : open ? `${open} pass att planera` : "Alla pass har en dag";
  return `<button class="plan-card" data-plan>
    <span class="pc-head"><span><span class="pc-title">${when === "past" ? "Veckoschemat" : "Planera veckan"}</span><span class="pc-sub${open && when !== "past" ? " todo" : ""}">${sub}</span></span><span class="mark" aria-hidden="true">›</span></span>
    <span class="pc-strip" aria-hidden="true">${DAYS_SHORT.map((d, i) => `<span class="pc-day${when === "current" && i === todayIndex() ? " today" : ""}"><span class="pc-d">${d.slice(0, 1)}</span><span class="pc-dots">${week.sessions.filter(s => s.day === i).sort(byType).map(s => `<i class="t-${s.type}${s.done ? " done" : ""}"></i>`).join("")}</span></span>`).join("")}</span>
  </button>`;
}
// A session in the schedule: a small chip in its colour, filled when done. Tap opens it, drag moves it.
function chipHtml(s, key) {
  const name = TYPE[s.type].name, meta = sessionMeta(s, key);
  return `<button class="chip t-${s.type}${s.done ? " done" : ""}${meta.missed ? " missed" : ""}" data-open="${s.id}" aria-label="${name}${meta.text ? `, ${meta.text.toLowerCase()}` : ""}">${s.done ? ICON.check : "<i></i>"}${name}</button>`;
}
function planHtml(key, monday, week, when) {
  const unplanned = week.sessions.filter(s => s.day === null).sort(byType);
  const canSpread = when !== "past" && unplanned.some(s => !s.done);
  return `
  <div class="gutter top-bar"><div class="wrap top plan-top">
    <button class="icon-btn" data-plan-close aria-label="Stäng veckoschemat">${ICON.close}</button>
    <div class="plan-title"><h1 tabindex="-1">Vecka ${isoWeek(monday)}</h1><p>${weekRange(monday)}${syncBadgeHtml(true)}</p></div>
    <span class="plan-nav"><button class="icon-btn" data-shift="-1" aria-label="Föregående vecka">${ICON.prev}</button><button class="icon-btn" data-shift="1" aria-label="Nästa vecka">${ICON.next}</button></span>
  </div></div>
  <div class="scroll plan-scroll"><div class="wrap plan">
    <section class="tray" data-drop="none">
      <div class="tray-head"><h2>${when === "past" ? "Utan dag" : "Att planera"}</h2>${canSpread ? '<button class="pill-btn" data-distribute>Fördela åt mig</button>' : ""}</div>
      ${unplanned.length ? `<div class="chips">${unplanned.map(s => chipHtml(s, key)).join("")}</div>` : '<p class="tray-empty">Alla pass har en dag.</p>'}
    </section>
    <div class="pdays">${DAYS_SHORT.map((d, i) => {
      const list = week.sessions.filter(s => s.day === i).sort(byType);
      const isToday = when === "current" && i === todayIndex();
      return `<section class="pday${isToday ? " today" : ""}" data-drop="${i}" aria-label="${DAYS[i]} ${dayDate(monday, i)}">
        <span class="pday-label"><b>${d}</b><small>${isToday ? "Idag" : addDays(monday, i).getDate()}</small></span>
        <div class="chips">${list.length ? list.map(s => chipHtml(s, key)).join("") : '<span class="pday-rest">Vila</span>'}</div>
        <button class="icon-btn add" data-add="${i}" aria-label="Lägg till pass på ${DAYS[i].toLowerCase()}">${ICON.plus}</button>
      </section>`;
    }).join("")}</div>
    <p class="hint plan-hint">Dra ett pass till en dag. Tryck på det för att bocka av eller välja dag.</p>
  </div></div>`;
}
function render() {
  const key = viewKey, monday = parseKey(key), week = weekFor(key), when = weekWhen(key);
  const old = app.querySelector(".scroll");
  if (old && app.dataset.mode) scrollMemo[app.dataset.mode] = app.dataset.week === key ? old.scrollTop : 0;
  const scrollTop = app.dataset.mode === mode && app.dataset.week === key ? (old ? old.scrollTop : 0) : mode === "dash" ? (scrollMemo.dash || 0) : 0;
  app.dataset.week = key;
  app.dataset.mode = mode;
  const oldHeat = app.querySelector(".heat-scroll"), heatLeft = oldHeat && oldHeat.scrollLeft < oldHeat.scrollWidth - oldHeat.clientWidth - 2 ? oldHeat.scrollLeft : null;
  app.innerHTML = mode === "plan" ? planHtml(key, monday, week, when) : dashHtml(key, monday, week, when);
  app.querySelector(".scroll").scrollTop = scrollTop;
  const heat = app.querySelector(".heat-scroll");
  if (heat) heat.scrollLeft = heatLeft === null ? heat.scrollWidth : heatLeft;
}
// The schedule is a step in the browser history, so the phone's back gesture closes it too. The view always follows
// history.state, also after a reload or a forward swipe.
const planInHistory = () => !!(history.state && history.state.weeklyPlan);
function showMode(next, focusSel) {
  if (drag) dragEnd(false);
  closeSheet(true);
  hideToast();
  mode = next;
  render();
  const el = app.querySelector(focusSel);
  if (el) el.focus({ preventScroll: true });
}
function openPlan() {
  if (mode === "plan") return;
  if (!planInHistory()) history.pushState({ weeklyPlan: true }, "");
  showMode("plan", ".plan-title h1");
}
function closePlan() {
  if (mode !== "plan") return;
  showMode("dash", "[data-plan]");
  if (planInHistory()) history.back(); // popstate then finds the dashboard already shown
}
window.addEventListener("popstate", () => {
  const next = planInHistory() ? "plan" : "dash";
  if (next !== mode) showMode(next, next === "plan" ? ".plan-title h1" : "[data-plan]");
});
if (planInHistory()) mode = "plan";

// ---------- Sheets ----------
let sheetEl = null;
function openSheet(html, cls = "") {
  hideToast();
  // Redrawing an open sheet of the same kind keeps it in place, without the entry animation.
  if (sheetEl && sheetEl.dataset.kind === cls) { sheetEl.firstChild.innerHTML = html; return; }
  closeSheet(true);
  sheetEl = document.createElement("div");
  sheetEl.className = "sheet-wrap";
  sheetEl.dataset.kind = cls;
  sheetEl.innerHTML = `<div class="sheet gutter ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(sheetEl);
  const first = sheetEl.querySelector("[data-autofocus]") || sheetEl.querySelector("button");
  if (first) first.focus({ preventScroll: true });
}
function closeSheet(instant) {
  if (!sheetEl) return;
  const el = sheetEl;
  sheetEl = null;
  sheetSession = null;
  if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.remove(); return; }
  el.classList.add("closing");
  setTimeout(() => el.remove(), 200);
}
const sheetTop = title => `<div class="top"><h2 class="sheet-title">${title}</h2><button class="icon-btn" data-close aria-label="Stäng" style="margin-right:-10px">${ICON.close}</button></div>`;

let sheetSession = null, sheetWeek = null, removeArmed = false;
function openSession(id) {
  const week = weekFor(viewKey), s = week.sessions.find(x => x.id === id);
  if (!s) return;
  closeSheet(true);
  sheetSession = id; sheetWeek = viewKey; removeArmed = false;
  const monday = parseKey(viewKey), name = TYPE[s.type].name;
  const where = s.day === null ? "Ingen dag vald" : `${DAYS[s.day]} ${dayDate(monday, s.day)}`;
  openSheet(`${sheetTop(name)}
    <p class="sheet-sub">${where} · vecka ${isoWeek(monday)}</p>
    <p class="sheet-why">${esc(goalLine(s.type, week.targets[s.type]))}. ${TYPE[s.type].why}</p>
    <div class="t-${s.type}"><button class="big-btn${s.done ? " ghost" : ""}" data-sheet-toggle data-autofocus>${s.done ? "Ångra – inte klart" : `${ICON.check.replace("<svg", '<svg width="20" height="20" style="fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round"')} Klart`}</button></div>
    <p class="sheet-label">Dag</p>
    <div class="day-picks">${DAYS_SHORT.map((d, i) => `<button class="day-pick" data-move="${i}" aria-pressed="${s.day === i}">${d}<small>${dayDate(monday, i)}</small></button>`).join("")}
      <button class="day-pick" data-move="none" aria-pressed="${s.day === null}">Ingen<small>dag</small></button></div>
    <button class="text-btn" data-remove>Ta bort passet</button>`, "session");
}
function openAdd(day) {
  const week = weekFor(viewKey), monday = parseKey(viewKey);
  openSheet(`${sheetTop(`Lägg till pass`)}
    <p class="sheet-sub">${DAYS[day]} ${dayDate(monday, day)}</p>
    <div class="type-picks" style="margin-top:18px">${TYPES.map(({ id, name }) => {
      const left = week.sessions.filter(s => s.type === id && s.day === null && !s.done).length;
      const sub = left ? `${left} att planera` : "Extra pass";
      return `<button class="type-pick t-${id}" data-add-type="${id}" data-day="${day}" data-key="${viewKey}"><b>${name}</b><span>${sub}</span></button>`;
    }).join("")}</div>`, "add");
}
function openSettings(keepTyped = false) {
  // Redrawn after a target changed, it keeps what was typed in the cloud fields.
  const keep = keepTyped && sheetEl && sheetEl.dataset.kind === "settings" ? [...sheetEl.querySelectorAll("[data-cloud-repo], [data-cloud-token], .cloud-change")].map(el => el.tagName === "DETAILS" ? el.open : el.value) : null;
  openSheet(`${sheetTop("Inställningar")}
    <p class="sheet-label" style="margin-top:4px">Pass per vecka</p>
    ${TYPES.map(({ id, name }) => `<div class="stepper t-${id}"><span class="stepper-name"><span class="dot"></span>${name}</span>
      <span class="stepper-ctrl"><button class="icon-btn" data-target="${id}" data-step="-1" aria-label="Färre ${name.toLowerCase()}pass"${state.targets[id] <= 0 ? " disabled" : ""}>${ICON.minus}</button>
      <span class="stepper-val" aria-live="polite">${state.targets[id]}</span>
      <button class="icon-btn" data-target="${id}" data-step="1" aria-label="Fler ${name.toLowerCase()}pass"${state.targets[id] >= MAX_TARGET ? " disabled" : ""}>${ICON.plus}</button></span></div>`).join("")}
    <p class="note">Ändringen gäller den här veckan och framåt. Pass du redan bockat av ligger kvar.</p>
    ${cloudSettingsHtml()}
    <p class="sheet-label">Säkerhetskopia</p>
    <p class="note" style="margin-top:0">Allt sparas i telefonens webbläsare. Spara en kopia ibland, till exempel i Filer eller iCloud, så finns historiken kvar om telefonen byts eller webbläsaren rensas.</p>
    <button class="big-btn ghost" data-export>Spara säkerhetskopia</button>
    <label class="big-btn ghost file-btn">Läs in säkerhetskopia<input type="file" accept="application/json,.json" data-import class="visually-hidden"></label>
    <p class="note" data-import-msg hidden></p>
    <a class="link-row" href="tom/" target="_blank" rel="noopener"><span>Gamla träningsappen</span><span class="mark" aria-hidden="true">›</span></a>`, "settings");
  if (keep) [...sheetEl.querySelectorAll("[data-cloud-repo], [data-cloud-token], .cloud-change")].forEach((el, i) => { if (i < keep.length) el.tagName === "DETAILS" ? (el.open = keep[i]) : (el.value = keep[i]); });
}
let pendingImport = null;
function exportData() {
  const name = `weekly-${dateKey(new Date())}.json`;
  const file = new File([JSON.stringify({ ...state, exported: new Date().toISOString() }, null, 1)], name, { type: "application/json" });
  // On the phone the share sheet offers "Spara i Filer"; elsewhere the file downloads.
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(() => {}); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function readImport(input) {
  const msg = sheetEl && sheetEl.querySelector("[data-import-msg]");
  const f = input.files && input.files[0];
  input.value = "";
  if (!f || !msg) return;
  let parsed = null;
  try { parsed = parseState(JSON.parse(await f.text())); } catch (e) {}
  msg.hidden = false;
  if (!parsed) { pendingImport = null; msg.textContent = "Filen är ingen säkerhetskopia från Weekly."; return; }
  pendingImport = parsed;
  const n = Object.keys(parsed.weeks).length;
  msg.innerHTML = `Filen har ${n} ${n === 1 ? "vecka" : "veckor"}. Det ersätter allt som finns i appen nu.<button class="big-btn" data-import-confirm>Ersätt med säkerhetskopian</button>`;
}
function confirmImport() {
  if (!pendingImport) return;
  state = pendingImport; pendingImport = null;
  // The backup replaces everything, also in the cloud: it counts as the newest version of every week.
  // resetAt: in the cloud, everything older than this gives way to the backup.
  const now = Date.now();
  state.targetsAt = state.resetAt = now;
  for (const w of Object.values(state.weeks)) { w.updatedAt = w.targetsAt = now; delete w.gen; delete w.gone; w.sessions.forEach(x => { x.at = x.tAt = x.pAt = now; }); }
  fillWeeks();
  save();
  viewKey = todayKey();
  closeSheet();
  render();
}

// ---------- Cloud ----------
// Everything is also kept in a file in a private GitHub repo of Simon's, so nothing is lost when the app is removed
// from the home screen or the phone is changed. The phone keeps working without the net: it saves locally first
// and sends the whole state a moment after each change. On start and when the app comes back, the file is fetched
// and merged week by week: the version of a week changed last wins (updatedAt), and so do the targets (targetsAt).
const CLOUD_KEY = "wo.cloud.v1", CLOUD_FILE = "weekly.json", DEFAULT_REPO = "simonjsv98/weekly-data";
function loadCloud() {
  try { const c = JSON.parse(localStorage.getItem(CLOUD_KEY)); if (c && typeof c.repo === "string" && typeof c.token === "string") return c; } catch (e) {}
  return null;
}
let cloud = loadCloud(), syncTimer = null, syncing = false, syncAgain = false, cloudOffArmed = false;
function saveCloud() { try { cloud ? localStorage.setItem(CLOUD_KEY, JSON.stringify(cloud)) : localStorage.removeItem(CLOUD_KEY); } catch (e) {} }
function scheduleSync() {
  if (!cloud) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = null; syncNow(); }, 1500);
  showSyncBadge();
}
const toB64 = str => { const bytes = new TextEncoder().encode(str); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); };
const fromB64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), c => c.charCodeAt(0)));
// The same data always gives the same text, so an unchanged state is never sent again.
function canonical(st) {
  const weeks = {};
  for (const k of Object.keys(st.weeks).sort()) weeks[k] = st.weeks[k];
  return JSON.stringify({ v: 1, targets: st.targets, targetsAt: st.targetsAt, resetAt: st.resetAt, weeks }, null, 1);
}
// Week by week, and within a week session by session: what was ticked last (tAt) and where it was placed last
// (pAt) win, each on its own. A removed session stays removed unless it was changed after the removal, or it is
// ticked and was only taken by a lower target. Weeks the app made and nobody touched (gen) give way to real ones
// and are made again afterwards from the merged weeks before them. Where nothing tells which is newer, the one
// with more in it wins, so data from before the cloud is never replaced by an empty week.
const content = x => (x.done ? 2 : 0) + (x.day !== null ? 1 : 0);
const weekContent = w => w.sessions.reduce((n, x) => n + content(x), 0);
const unstamped = w => !w.updatedAt && !w.targetsAt && !w.gone && w.sessions.every(x => !x.at);
function mergeSession(key, a, b) {
  const t = (a.tAt || 0) !== (b.tAt || 0) ? ((a.tAt || 0) > (b.tAt || 0) ? a : b) : b.done && !a.done ? b : a;
  const p = (a.pAt || 0) !== (b.pAt || 0) ? ((a.pAt || 0) > (b.pAt || 0) ? a : b) : b.day !== null && a.day === null ? b : a;
  const out = { id: a.id, type: a.type, day: p.day, plan: p.plan, done: t.done, doneAt: t.doneAt };
  if (out.done && out.day !== null) stampDone(key, out);
  for (const f of ["at", "tAt", "pAt"]) { const v = Math.max(a[f] || 0, b[f] || 0); if (v) out[f] = v; }
  return out;
}
function mergeWeek(key, l, r) {
  if (!l || !r) return l || r;
  if (!!l.gen !== !!r.gen) return l.gen ? r : l;
  if (l.gen) return r;
  if (unstamped(l) && unstamped(r)) return weekContent(l) > weekContent(r) ? l : r;
  const lu = l.updatedAt || 0, ru = r.updatedAt || 0;
  const newer = lu > ru || (lu === ru && weekContent(l) > weekContent(r)) ? l : r, older = newer === l ? r : l;
  const lt = l.targetsAt || 0, rt = r.targetsAt || 0;
  const targets = { ...(lt !== rt ? (lt > rt ? l : r) : newer).targets };
  const gone = {};
  for (const g of [l.gone, r.gone]) for (const [id, x] of Object.entries(g || {})) if (!gone[id] || x.at > gone[id].at) gone[id] = { ...x };
  const others = new Map(older.sessions.map(x => [x.id, x]));
  let sessions = [];
  for (const x of newer.sessions) { const o = others.get(x.id); sessions.push(o ? mergeSession(key, x, o) : { ...x }); others.delete(x.id); }
  for (const x of others.values()) sessions.push({ ...x });
  sessions = sessions.filter(x => { const g = gone[x.id]; return !g || (x.at || 0) > g.at || (g.soft && x.done); });
  sessions.forEach(x => delete gone[x.id]);
  // Never more of the app's own slot sessions than the target (two devices can each add one): the extra empty ones
  // go, the same way on every device. Ticked, placed and user-added sessions stay.
  for (const { id } of TYPES) {
    let mine = sessions.filter(x => x.type === id);
    while (mine.length > targets[id]) {
      const spare = mine.filter(x => !x.done && x.day === null && x.id.startsWith(`${key}-${id}-`)).sort((a, b) => (a.id < b.id ? 1 : -1))[0];
      if (!spare) break;
      sessions = sessions.filter(x => x !== spare);
      mine = mine.filter(x => x !== spare);
    }
  }
  const out = { targets, sessions, updatedAt: Math.max(lu, ru) };
  if (Math.max(lt, rt)) out.targetsAt = Math.max(lt, rt);
  if (Object.keys(gone).length) out.gone = gone;
  return out;
}
// After a backup was read in, what the other side has from before that moment gives way.
function sinceReset(st, resetAt) {
  if ((st.resetAt || 0) >= resetAt) return st;
  const weeks = {};
  for (const [k, w] of Object.entries(st.weeks)) {
    if ((w.updatedAt || 0) <= resetAt) continue;
    // The week was edited after the reset: keep it whole, but what was not changed since gives way to the backup.
    weeks[k] = { ...w, sessions: w.sessions.map(x => { if ((x.at || 0) > resetAt) return x; const { at, tAt, pAt, ...rest } = x; return rest; }) };
  }
  return { ...st, targets: (st.targetsAt || 0) > resetAt ? st.targets : null, weeks };
}
const isDefaultTargets = t => TYPES.every(({ id }) => t[id] === DEFAULT_TARGETS[id]);
function mergeStates(local, remote) {
  const resetAt = Math.max(local.resetAt || 0, remote.resetAt || 0);
  if (resetAt) { local = sinceReset(local, resetAt); remote = sinceReset(remote, resetAt); }
  const la = local.targets ? local.targetsAt || 0 : -1, ra = remote.targets ? remote.targetsAt || 0 : -1;
  const targets = la !== ra ? (la > ra ? local.targets : remote.targets) : isDefaultTargets(remote.targets) ? local.targets : remote.targets;
  const out = { v: 1, targets: { ...targets }, weeks: {} };
  if (Math.max(la, ra) > 0) out.targetsAt = Math.max(la, ra);
  if (resetAt) out.resetAt = resetAt;
  for (const k of new Set([...Object.keys(local.weeks), ...Object.keys(remote.weeks)])) out.weeks[k] = mergeWeek(k, local.weeks[k], remote.weeks[k]);
  return out;
}
// Untouched weeks are made again in order, each from the merged week before it, keeping their own targets.
function regenerateWeeks() {
  for (const k of Object.keys(state.weeks).sort()) {
    const w = state.weeks[k];
    if (w.gen) { delete state.weeks[k]; state.weeks[k] = generateWeek(k, w.targets); }
  }
}
class CloudError extends Error {}
class CloudWait extends Error {} // Not reachable or busy for now: try again later, without a warning.
function cloudFail(res) {
  const status = res.status;
  if (status === 429 || status >= 500 || (status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.get("retry-after")))) return new CloudWait("busy");
  if (status === 401) return new CloudError("Nyckeln fungerar inte längre. Den kan ha gått ut. Lägg in en ny under Inställningar.");
  if (status === 403) return new CloudError("Nyckeln får inte skriva i repot. Ge den rätten Contents: Read and write.");
  if (status === 404) return new CloudError("Hittar inte repot, eller så får nyckeln inte komma åt det.");
  return new CloudError(`GitHub svarade med fel ${status}. Försöker igen senare.`);
}
async function gh(conf, path, opts = {}) {
  try {
    return await fetch(`https://api.github.com/repos/${conf.repo}${path}`, {
      ...opts, cache: "no-store",
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${conf.token}`, "X-GitHub-Api-Version": "2022-11-28", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch (e) { throw new CloudWait("offline"); }
}
// Fetch, merge, and send back when something differs. A file changed by another device in between (409/422)
// is fetched and merged again.
async function syncNow() {
  if (!cloud) return;
  if (syncing) { syncAgain = true; return; }
  clearTimeout(syncTimer); syncTimer = null;
  syncing = true;
  showSyncBadge();
  const conf = cloud;
  try {
    for (let attempt = 0; ; attempt++) {
      const res = await gh(conf, `/contents/${CLOUD_FILE}`);
      let remote = null, sha = null;
      if (res.ok) {
        const j = await res.json().catch(() => ({}));
        sha = j.sha;
        try { remote = parseState(JSON.parse(fromB64(j.content || ""))); } catch (e) { remote = null; }
        if (!remote) throw new CloudError(`Filen ${CLOUD_FILE} i repot är inte från Weekly. Byt namn på den eller välj ett annat repo.`);
      } else if (res.status !== 404) throw cloudFail(res);
      else { const r = await gh(conf, ""); if (!r.ok) throw cloudFail(r); } // 404 on the file: is the repo there?
      if (cloud !== conf) return; // Disconnected meanwhile.
      if (remote) {
        const before = state;
        state = mergeStates(state, remote);
        regenerateWeeks();
        fillWeeks();
        if (canonical(before) !== canonical(state)) {
          saveLocal();
          if (typeof drag !== "undefined" && drag) pendingRender = true; else render();
        }
      }
      const text = canonical(state);
      if (remote && text === canonical(remote)) break;
      const put = await gh(conf, `/contents/${CLOUD_FILE}`, { method: "PUT", body: JSON.stringify({ message: `Weekly ${dateKey(new Date())}`, content: toB64(text), ...(sha ? { sha } : {}) }) });
      if (put.ok) break;
      if ((put.status === 409 || put.status === 422) && attempt < 3) continue;
      throw cloudFail(put);
    }
    if (cloud === conf) { cloud.at = Date.now(); cloud.error = null; }
  } catch (e) {
    // A failed request (no net, GitHub out of reach) is waited out quietly; a refusal from GitHub is shown.
    if (cloud === conf) cloud.error = e instanceof CloudWait ? e.message : e instanceof CloudError ? e.message : `Något gick fel när appen sparade i molnet (${e && e.message}).`;
  } finally {
    syncing = false;
    saveCloud();
    showCloudStatus();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
    else if (cloud === conf && cloud.error === "busy") { clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncTimer = null; syncNow(); }, 60000); }
  }
}
const clock = t => { const d = new Date(t); return `${dateKey(d) === dateKey(new Date()) ? "idag" : `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const cloudProblem = () => !!(cloud && cloud.error && cloud.error !== "offline" && cloud.error !== "busy");
function cloudStatusText() {
  if (!cloud) return "";
  if (cloud.error === "offline") return "Ingen anslutning just nu. Allt finns kvar i telefonen och sparas i molnet när nätet är tillbaka.";
  if (cloud.error === "busy") return "GitHub hinner inte just nu. Allt finns kvar i telefonen och appen försöker igen.";
  if (cloud.error) return cloud.error;
  return cloud.at ? `Senast sparat i molnet ${clock(cloud.at)}.` : "Sparar …";
}
// A real problem shows on the start page; being offline for a while does not.
function cloudBannerHtml() {
  if (!cloudProblem()) return "";
  return `<button class="cloud-banner" data-cloud-open><b>Sparas inte i molnet.</b> ${esc(cloud.error)}</button>`;
}
// The cloud at a glance in the header: green when the cloud has everything, yellow while saving,
// red when the changes are only on the phone for now. Hidden when no cloud is connected.
function syncState() {
  if (!cloud) return null;
  if (syncing) return ["busy", "Sparar"];
  if (cloud.error) return ["local", "Lokalt"];
  if (syncTimer || !cloud.at) return ["busy", "Sparar"];
  return ["ok", "Sparat"];
}
const SYNC_HELP = { ok: "Allt är sparat i molnet", busy: "Sparar i molnet", local: "Sparat bara i telefonen just nu" };
function syncBadgeHtml(small = false) {
  const st = syncState();
  if (!st) return "";
  return `<button class="sync${small ? " small" : ""} ${st[0]}" data-sync aria-label="${SYNC_HELP[st[0]]}. Visa molnet."><i aria-hidden="true"></i>${st[1]}</button>`;
}
function showSyncBadge() {
  app.querySelectorAll("[data-sync]").forEach(el => { el.outerHTML = syncBadgeHtml(el.classList.contains("small")); });
}
function showCloudStatus() {
  showSyncBadge();
  const el = sheetEl && sheetEl.querySelector("[data-cloud-status]");
  if (el) { el.textContent = cloudStatusText(); el.classList.toggle("bad", !!(cloud && cloudProblem())); }
  const banner = app.querySelector(".cloud-banner"), html = cloudBannerHtml();
  if (banner && !html) banner.remove();
  else if (html && !banner && mode === "dash") { const wrap = app.querySelector(".scroll .wrap"); if (wrap) wrap.insertAdjacentHTML("afterbegin", html); }
  else if (html && banner) banner.outerHTML = html;
}
function cloudSettingsHtml() {
  cloudOffArmed = false;
  if (cloud) return `<p class="sheet-label">Molnet</p>
    <p class="note" style="margin-top:0">Allt sparas också i filen ${CLOUD_FILE} i det privata GitHub-repot <b>${esc(cloud.repo)}</b>.</p>
    <p class="note cloud-status${cloudProblem() ? " bad" : ""}" data-cloud-status aria-live="polite">${esc(cloudStatusText())}</p>
    <button class="big-btn ghost" data-cloud-now>Spara i molnet nu</button>
    <details class="cloud-change"${cloudProblem() ? " open" : ""}><summary>Byt nyckel eller repo</summary>${cloudFieldsHtml(cloud.repo)}</details>
    <button class="text-btn" data-cloud-off>Koppla från molnet</button>
    <p class="note">När du kopplar från finns allt kvar i telefonen och i repot. Ta också bort nyckeln på GitHub om den inte ska användas mer.</p>`;
  return `<p class="sheet-label">Molnet</p>
    <p class="note" style="margin-top:0">Spara allt i ett privat GitHub-repo, så finns veckorna kvar även om appen tas bort eller telefonen byts, och flera enheter kan användas.</p>
    ${cloudFieldsHtml(DEFAULT_REPO)}`;
}
const cloudFieldsHtml = repo => `<label class="field"><span>Repo</span><input data-cloud-repo value="${esc(repo)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <label class="field"><span>Nyckel (fine-grained token)</span><input data-cloud-token type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <p class="note">Skapa nyckeln på <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens</a>. Välj <i>Only select repositories</i> med bara det här repot, och under Permissions <i>Contents: Read and write</i>. Ge den inte tillgång till andra repon.</p>
    <button class="big-btn" data-cloud-connect>Anslut</button>
    <p class="note" data-cloud-msg aria-live="polite" hidden></p>`;
// The repo answered 404: ask GitHub who the key belongs to and which repos it may use, to say what to change.
async function whyNotFound(repo, token) {
  const plain = new CloudError("Hittar inte repot, eller så får nyckeln inte komma åt det.");
  const get = async path => {
    try {
      const r = await fetch(`https://api.github.com${path}`, { cache: "no-store", headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" } });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  };
  const user = await get("/user");
  if (!user || !user.login) return plain;
  const [owner, name] = repo.split("/");
  if (user.login.toLowerCase() !== owner.toLowerCase()) return new CloudError(`Nyckeln hör till kontot ${user.login}, men repot ligger under ${owner}. Skriv repot som ${user.login}/${name}, eller skapa nyckeln på rätt konto.`);
  const list = await get("/user/repos?per_page=100&affiliation=owner");
  if (!Array.isArray(list)) return plain;
  const priv = list.filter(r => r.private).map(r => r.name);
  if (!priv.length) return new CloudError(`Nyckeln fungerar men har inte fått tillgång till något privat repo. Skapa en ny nyckel och välj Only select repositories → ${name}.`);
  return new CloudError(`Nyckeln fungerar men kommer bara åt ${priv.join(", ")}, inte ${name}. Kontrollera att repot heter just ${name}, eller skapa en ny nyckel med ${name} vald.`);
}
// Checks the repo and the key before anything is saved: the repo has to exist, be private and be reachable.
async function connectCloud(button) {
  const box = sheetEl, msg = box.querySelector("[data-cloud-msg]");
  const repo = box.querySelector("[data-cloud-repo]").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/+$/, "").replace(/\.git$/, "");
  const token = box.querySelector("[data-cloud-token]").value.trim();
  const say = text => { msg.hidden = false; msg.textContent = text; };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return say("Skriv repot som ägare/namn, till exempel simonjsv98/weekly-data.");
  if (!token) return say("Klistra in nyckeln från GitHub.");
  button.disabled = true; say("Kontrollerar …");
  try {
    const res = await gh({ repo, token }, "");
    if (res.status === 404) throw await whyNotFound(repo, token);
    if (!res.ok) throw cloudFail(res);
    const info = await res.json();
    if (!info.private) throw new CloudError("Repot är publikt. Gör det privat på GitHub först, så att ingen annan kan läsa din data.");
    cloud = { repo, token, at: 0, error: null };
    saveCloud();
    say("Ansluten. Hämtar och sparar …");
    await syncNow();
    if (sheetEl === box) openSettings();
  } catch (e) {
    say(e instanceof CloudError ? e.message : e instanceof CloudWait && e.message === "busy" ? "GitHub hinner inte just nu. Försök igen om en stund." : "Kunde inte nå GitHub. Kontrollera nätet och försök igen.");
  } finally { button.disabled = false; }
}
function disconnectCloud() {
  cloud = null; saveCloud(); clearTimeout(syncTimer); syncTimer = null;
  openSettings();
  render();
}

// ---------- Actions ----------
// The date a session was done: its day in the week, or today when it has no day.
function stampDone(key, s) {
  s.doneAt = s.done ? (s.day !== null ? dateKey(addDays(parseKey(key), s.day)) : dateKey(new Date())) : null;
}
function toggle(key, id) {
  change(key, week => {
    const s = week.sessions.find(x => x.id === id);
    if (!s) return;
    s.done = !s.done;
    // Ticking off a session that was planned for later this week (or not planned) moves it to today;
    // undoing puts it back on its planned day.
    if (s.done && weekWhen(key) === "current" && (s.day === null || s.day > todayIndex())) s.day = todayIndex();
    if (!s.done) s.day = s.plan;
    stampDone(key, s);
  });
}
function move(key, id, day) {
  change(key, week => { const s = week.sessions.find(x => x.id === id); if (s) { s.day = s.plan = day; stampDone(key, s); } });
}
function removeSession(key, id) {
  change(key, week => { const i = week.sessions.findIndex(x => x.id === id); if (i >= 0) week.sessions.splice(i, 1); });
}
function addSession(key, type, day) {
  change(key, week => {
    const free = week.sessions.find(s => s.type === type && s.day === null && !s.done);
    if (free) free.day = free.plan = day;
    else week.sessions.push({ id: newId(type), type, day, plan: day, done: false, doneAt: null });
  });
}
// Spreads sessions over the given days: fewest sessions per day first, never two of a kind on one day,
// and Styrka and Kondition not on neighbouring days of the same kind when it can be avoided.
// Returns a Map of session -> day, or null when no day is free of that kind.
function spread(todo, days, placed) {
  const out = new Map(), at = s => out.has(s) ? out.get(s) : s.day;
  const all = [...placed, ...todo];
  for (const s of todo) {
    const others = all.filter(x => x !== s && at(x) !== null && at(x) !== undefined);
    const free = days.filter(d => !others.some(x => x.type === s.type && at(x) === d));
    if (!free.length) { out.set(s, null); continue; }
    const score = d => others.filter(x => at(x) === d).length * 10 + d * 0.01
      + (s.type !== "rehab" && others.some(x => x.type === s.type && Math.abs(at(x) - d) === 1) ? 30 : 0);
    out.set(s, free.reduce((a, d) => (score(d) < score(a) ? d : a), free[0]));
  }
  return out;
}
// "Fördela åt mig": the plan (which later weeks copy) is spread over the whole week; in the current week the session
// itself goes on the planned day when that is still ahead, otherwise on one of the days left.
function distribute(key) {
  const when = weekWhen(key), first = when === "current" ? todayIndex() : 0;
  const all = [0, 1, 2, 3, 4, 5, 6], left = all.filter(d => d >= first);
  const moved = [];
  let unplaced = 0;
  change(key, week => {
    const todo = week.sessions.filter(s => s.day === null && !s.done).sort(byType);
    const placed = week.sessions.filter(s => s.day !== null);
    const plans = spread(todo, all, placed.map(x => ({ type: x.type, day: x.plan ?? x.day })));
    const ahead = todo.filter(s => plans.get(s) !== null && plans.get(s) >= first);
    ahead.forEach(s => { s.day = plans.get(s); });
    const rest = todo.filter(s => !ahead.includes(s));
    const days = spread(rest, left, week.sessions.filter(x => x.day !== null && !rest.includes(x)));
    for (const s of todo) {
      if (!ahead.includes(s)) s.day = days.get(s);
      s.plan = plans.get(s) ?? s.day;
      if (s.day === null) unplaced++;
      else moved.push([s.id, s.day]);
    }
  });
  if (!moved.length && !unplaced) return;
  const text = unplaced ? `${unplaced} pass fick ingen dag, det finns inte plats kvar i veckan.` : "Passen är fördelade.";
  // Ångra takes back only what this did, and only where it still stands.
  showToast(text, moved.length ? () => change(key, week => {
    for (const [id, day] of moved) { const s = week.sessions.find(x => x.id === id); if (s && s.day === day && !s.done) s.day = s.plan = null; }
  }) : null);
}
let toastEl = null, toastTimer = null, toastUndo = null;
function showToast(text, undo) {
  hideToast();
  toastUndo = undo;
  toastEl = document.createElement("div");
  toastEl.className = "toast";
  toastEl.setAttribute("role", "status");
  toastEl.innerHTML = `<span></span>${undo ? '<button data-undo>Ångra</button>' : ""}`;
  toastEl.querySelector("span").textContent = text;
  document.body.appendChild(toastEl);
  toastTimer = setTimeout(hideToast, 6000);
}
function hideToast() { clearTimeout(toastTimer); if (toastEl) toastEl.remove(); toastEl = null; toastUndo = null; }

function stepTarget(type, step) {
  const n = clampTarget(state.targets[type] + step);
  if (n === state.targets[type]) return;
  state.targets[type] = n;
  state.targetsAt = Math.max(Date.now(), (state.targetsAt || 0) + 1);
  const now = todayKey();
  for (const [k, w] of Object.entries(state.weeks)) if (k >= now) editWeek(w, x => fitToTarget(k, x, type, n), true);
  save();
  render();
  openSettings(true);
}
async function updateApp(button) {
  button.classList.add("updating");
  button.disabled = true;
  try {
    const files = [location.href.split("#")[0], ...[...document.scripts].map(s => s.src).filter(src => src.startsWith(location.origin))];
    await Promise.all(files.map(url => fetch(url, { cache: "reload" }).then(res => { if (!res.ok) throw new Error(url); })));
    location.reload();
  } catch (e) {
    button.classList.remove("updating");
    button.disabled = false;
  }
}

document.addEventListener("click", e => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
  const hit = e.target.closest && e.target.closest(".ch-hit");
  if (hit) return showTip(hit);
  hideTips();
  const t = e.target.closest("button, a");
  if (!t) { if (e.target === sheetEl) closeSheet(); return; }
  // A sheet on its way out ignores taps, so a quick second tap cannot hit what slides under the finger.
  if (t.closest(".sheet-wrap.closing")) return;
  const d = t.dataset;
  // Rows act on the week that is drawn; sheets on the week they were opened for.
  if ("toggle" in d) return toggle(app.dataset.week, d.toggle);
  if ("open" in d) return openSession(d.open);
  if ("add" in d) return openAdd(Number(d.add));
  if ("shift" in d) { viewKey = dateKey(addDays(parseKey(viewKey), 7 * Number(d.shift))); return render(); }
  if ("week" in d) { viewKey = d.week === "now" ? todayKey() : d.week; closeSheet(true); return render(); }
  if ("plan" in d) return openPlan();
  if ("planClose" in d) return closePlan();
  if ("settings" in d) return openSettings();
  if ("update" in d) return updateApp(t);
  if ("close" in d) return closeSheet();
  if ("sheetToggle" in d) { const id = sheetSession, key = sheetWeek; closeSheet(); return id && toggle(key, id); }
  if ("move" in d) { const id = sheetSession, key = sheetWeek; closeSheet(); return id && move(key, id, d.move === "none" ? null : Number(d.move)); }
  if ("remove" in d) {
    if (!removeArmed) { removeArmed = true; t.textContent = "Tryck igen för att ta bort"; return; }
    const id = sheetSession, key = sheetWeek; closeSheet(); return id && removeSession(key, id);
  }
  if ("addType" in d) { closeSheet(); return addSession(d.key, d.addType, Number(d.day)); }
  if ("target" in d) return stepTarget(d.target, Number(d.step));
  if ("export" in d) return exportData();
  if ("distribute" in d) return distribute(app.dataset.week);
  if ("undo" in d) { const u = toastUndo; hideToast(); return u && u(); }
  if ("importConfirm" in d) return confirmImport();
  if ("cloudConnect" in d) return connectCloud(t);
  if ("cloudNow" in d) return syncNow();
  if ("cloudOff" in d) {
    if (!cloudOffArmed) { cloudOffArmed = true; t.textContent = "Tryck igen för att koppla från"; return; }
    return disconnectCloud();
  }
  if ("cloudOpen" in d) return openSettings();
  if ("sync" in d) { openSettings(); const el = sheetEl && sheetEl.querySelector("[data-cloud-status]"); if (el) el.scrollIntoView({ block: "center" }); return; }
});
document.addEventListener("change", e => { if (e.target.matches("[data-import]")) readImport(e.target); });
document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (sheetEl) closeSheet(); else closePlan(); });

// ---------- Drag and drop ----------
// In the schedule a chip moves the moment the finger moves (chips take no scroll gestures, see touch-action in the CSS),
// to a day or back to "Att planera". A tap without movement opens it. Pointer events cover touch, pen and mouse.
const SLOP = { mouse: 4, pen: 6, touch: 10 };
let drag = null, suppressClick = false, pendingRender = false;
function dragStart(e) {
  if (drag) return; // One drag at a time; a second finger is ignored.
  suppressClick = false; // A new touch is never the tail of the last drag.
  const chip = e.target.closest && e.target.closest(".plan .chip");
  if (!chip || e.button > 0 || sheetEl) return;
  drag = { id: chip.dataset.open, key: app.dataset.week, el: chip, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false, over: null, pointer: e.pointerId, slop: SLOP[e.pointerType] || 6 };
}
function activateDrag() {
  const r = drag.el.getBoundingClientRect();
  drag.active = true;
  drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
  drag.ghost = drag.el.cloneNode(true);
  drag.ghost.classList.add("drag-ghost");
  drag.ghost.removeAttribute("data-open");
  drag.ghost.style.width = `${r.width}px`;
  document.body.appendChild(drag.ghost);
  drag.el.classList.add("drag-source");
  document.body.classList.add("is-dragging");
  hideToast();
  if (navigator.vibrate) navigator.vibrate(10);
  moveGhost(drag.x, drag.y);
  autoScroll();
}
function moveGhost(x, y) {
  drag.x = x; drag.y = y;
  drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) rotate(-3deg) scale(1.08)`;
  drag.ghost.style.visibility = "hidden";
  const under = document.elementFromPoint(x, y);
  drag.ghost.style.visibility = "";
  const zone = under && under.closest(".plan [data-drop]");
  if (zone !== drag.over) {
    if (drag.over) drag.over.classList.remove("drop-over");
    drag.over = zone;
    if (zone) zone.classList.add("drop-over");
  }
}
// Scrolls the schedule when a chip nears the top or bottom edge, on phones too small to show the whole week.
function autoScroll() {
  if (!drag || !drag.active) return;
  const scroller = app.querySelector(".scroll"), r = scroller.getBoundingClientRect(), edge = 50;
  const speed = drag.y < r.top + edge ? -(r.top + edge - drag.y) / 4 : drag.y > r.bottom - edge ? (drag.y - (r.bottom - edge)) / 4 : 0;
  if (speed) { const before = scroller.scrollTop; scroller.scrollTop += speed; if (scroller.scrollTop !== before) moveGhost(drag.x, drag.y); }
  requestAnimationFrame(autoScroll);
}
function dragEnd(commit) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.active) { if (pendingRender) { pendingRender = false; render(); } return; }
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 400);
  d.ghost.remove();
  d.el.classList.remove("drag-source");
  document.body.classList.remove("is-dragging");
  if (d.over) d.over.classList.remove("drop-over");
  const day = commit && d.over ? (d.over.dataset.drop === "none" ? null : Number(d.over.dataset.drop)) : undefined;
  const s = weekFor(d.key).sessions.find(x => x.id === d.id);
  pendingRender = false;
  if (day !== undefined && s && s.day !== day) {
    const was = { day: s.day, plan: s.plan };
    move(d.key, d.id, day);
    // Every move can be taken back, in case a swipe meant for scrolling caught a chip.
    showToast(day === null ? `${TYPE[s.type].name} har ingen dag nu.` : `${TYPE[s.type].name} flyttat till ${DAYS[day].toLowerCase()}.`, () => change(d.key, week => {
      const x = week.sessions.find(y => y.id === d.id);
      if (x && x.day === day) { x.day = was.day; x.plan = was.plan; stampDone(d.key, x); }
    }));
    return;
  }
  render();
  // Dropped where it came from after a short wobble: that was a tap.
  if (commit && s && Math.hypot(d.x - d.x0, d.y - d.y0) < 16) openSession(d.id);
}
document.addEventListener("pointerdown", dragStart);
const ours = e => drag && e.pointerId === drag.pointer;
document.addEventListener("pointermove", e => {
  if (!ours(e)) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= drag.slop) return;
    activateDrag();
  }
  e.preventDefault();
  moveGhost(e.clientX, e.clientY);
});
document.addEventListener("pointerup", e => { if (ours(e)) dragEnd(true); });
document.addEventListener("pointercancel", e => { if (ours(e)) dragEnd(false); });
// Once a drag is under way the finger must not scroll the page.
document.addEventListener("touchmove", e => { if (drag && drag.active) e.preventDefault(); }, { passive: false });
document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest(".chip")) e.preventDefault(); });

// Keep "today" right when the app is left open over midnight or reopened days later.
let lastToday = todayKey() + todayIndex();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") { if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; syncNow(); } return; }
  syncNow(); // Fetch what other devices saved.
  const nowMark = todayKey() + todayIndex();
  if (nowMark === lastToday) return;
  const wasCurrent = viewKey === lastToday.slice(0, 10);
  lastToday = nowMark;
  if (fillWeeks()) save();
  if (wasCurrent) viewKey = todayKey();
  closeSheet(true);
  render();
});
// Another tab or the old app changed the data.
window.addEventListener("storage", e => { if (e.key === STORE_KEY) { state = load(); closeSheet(true); render(); } });

// Ask the browser to keep the data even when space runs low.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if (fillWeeks()) save();

// The previous version of the app installed a service worker; remove it so this page is always fresh.
if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
if ("caches" in window) caches.keys().then(keys => keys.filter(k => k.startsWith("wo-")).forEach(k => caches.delete(k))).catch(() => {});

render();
syncNow();
window.addEventListener("online", () => syncNow());
