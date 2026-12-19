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
const validDay = d => Number.isInteger(d) && d >= 0 && d <= 6 ? d : null;
function cleanWeek(w) {
  if (!w || !Array.isArray(w.sessions)) return null;
  const seen = new Set();
  const sessions = w.sessions.filter(s => s && TYPE[s.type] && typeof s.id === "string" && !seen.has(s.id) && seen.add(s.id))
    .map(s => {
      const done = s.done === true;
      return { id: s.id, type: s.type, day: validDay(s.day), plan: validDay(s.plan), done, doneAt: done && isDateKey(s.doneAt) ? s.doneAt : null };
    });
  return { targets: cleanTargets(w.targets), sessions };
}
// Checks and repairs stored or imported data. Returns null when it is not Weekly data at all.
function parseState(raw) {
  if (!raw || raw.v !== 1 || typeof raw.weeks !== "object" || raw.weeks === null) return null;
  const weeks = {};
  for (const [k, w] of Object.entries(raw.weeks)) { const c = isWeekKey(k) && cleanWeek(w); if (c) weeks[k] = c; }
  return { v: 1, targets: cleanTargets(raw.targets), weeks };
}
function load() {
  try { const parsed = parseState(JSON.parse(localStorage.getItem(STORE_KEY))); if (parsed) return parsed; } catch (e) {}
  return { v: 1, targets: { ...DEFAULT_TARGETS }, weeks: {} };
}
let state = load();
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {} }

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
function generateWeek(key) {
  const prev = previousWeek(key);
  const sessions = [];
  for (const { id } of TYPES) {
    const days = prev ? prev.sessions.filter(s => s.type === id && s.plan !== null).map(s => s.plan).sort((a, b) => a - b) : [];
    for (let i = 0; i < state.targets[id]; i++) sessions.push({ id: `${key}-${id}-${i}`, type: id, day: days[i] ?? null, plan: days[i] ?? null, done: false, doneAt: null });
  }
  return { targets: { ...state.targets }, sessions };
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
function change(key, fn) {
  if (!state.weeks[key]) state.weeks[key] = generateWeek(key);
  fn(state.weeks[key]);
  save();
  render();
}
const doneCount = (week, type) => week.sessions.filter(s => s.type === type && s.done).length;
const weekComplete = week => TYPES.every(({ id }) => doneCount(week, id) >= week.targets[id]) && TYPES.some(({ id }) => week.targets[id] > 0);

// Brings the number of sessions of one kind in line with a new target. Done sessions are never removed;
// among the rest, unplanned ones go first, then the latest in the week.
function fitToTarget(week, type, n) {
  week.targets[type] = n;
  const mine = () => week.sessions.filter(s => s.type === type);
  let i = mine().length;
  while (i < n) week.sessions.push({ id: newId(type), type, day: null, plan: null, done: false, doneAt: null }), i++;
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
  styrka: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path fill="#FFC9D6" d="M46 120C38 86 58 52 94 46c34-6 62 16 66 48 4 30-14 58-44 66-30 8-62-8-70-40Z"/></svg>',
  kondition: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path fill="#F9E27D" d="M40 132c0-40 30-74 70-80 18-3 22 14 8 22-24 14-36 34-38 60-1 14-40 14-40-2Z"/><circle fill="#F9E27D" cx="140" cy="70" r="22"/></svg>',
  rehab: '<svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path fill="#4A2212" d="M120 40c-38 4-66 36-62 74 4 36 36 60 70 54 12-2 22-8 30-16-30 2-56-18-60-48-3-26 6-50 22-64Z"/></svg>',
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
  return `<h2 class="label">Statistik</h2><p class="hint">${since}. Den här veckan räknas när den är slut.</p>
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

function render() {
  const key = viewKey, monday = parseKey(key), week = weekFor(key), when = weekWhen(key);
  const unplanned = week.sessions.filter(s => s.day === null).sort(byType);
  const scroll = app.querySelector(".scroll");
  const scrollTop = scroll && app.dataset.week === key ? scroll.scrollTop : 0;
  app.dataset.week = key;
  app.innerHTML = `
  <div class="gutter top-bar"><div class="wrap top">
    <h1 class="wordmark">WEEKLY</h1>
    <div class="nav-right">
      <button class="icon-btn" data-update aria-label="Uppdatera appen">${ICON.update}</button>
      <button class="icon-btn" data-settings aria-label="Inställningar">${ICON.settings}</button>
    </div>
  </div></div>
  <div class="scroll gutter"><div class="wrap">
    <div class="week-head">
      <button class="icon-btn" data-shift="-1" aria-label="Föregående vecka">${ICON.prev}</button>
      <div><h2 class="week-title">Vecka ${isoWeek(monday)}</h2><p class="week-dates">${weekRange(monday)}${when === "current" ? " · denna vecka" : ""}</p></div>
      <button class="icon-btn" data-shift="1" aria-label="Nästa vecka">${ICON.next}</button>
    </div>
    ${when !== "current" ? '<button class="back-now" data-week="now">Till denna vecka</button>' : ""}
    ${tilesHtml(week)}
    ${weekComplete(week) ? '<p class="week-done">Alla veckans pass är klara.</p>' : ""}
    ${when !== "past" ? goalsHtml(week) : ""}
    ${unplanned.length ? `<h2 class="label">${when === "past" ? "Utan dag" : "Att planera"}</h2>
      ${when === "past" ? "" : '<p class="hint">Tryck på ett pass för att välja dag.</p>'}
      <ul class="unplanned">${unplanned.map(s => sessionRow(s, key)).join("")}</ul>` : ""}
    <h2 class="label">Veckan</h2>
    <div class="days">${DAYS.map((name, i) => {
      const list = week.sessions.filter(s => s.day === i).sort(byType);
      const isToday = when === "current" && i === todayIndex();
      return `<section class="day${isToday ? " is-today" : ""}">
        <div class="day-head"><span class="day-name">${name}</span><span class="day-date">${dayDate(monday, i)}</span>${isToday ? '<span class="today-tag">Idag</span>' : ""}
          <button class="icon-btn add" data-add="${i}" aria-label="Lägg till pass på ${name.toLowerCase()}">${ICON.plus}</button></div>
        ${list.length ? `<ul>${list.map(s => sessionRow(s, key)).join("")}</ul>` : '<p class="rest">Vila</p>'}
      </section>`;
    }).join("")}</div>
    ${statsHtml()}
    ${historyHtml()}
    <div class="bottom"></div>
  </div></div>`;
  app.querySelector(".scroll").scrollTop = scrollTop;
}

// ---------- Sheets ----------
let sheetEl = null;
function openSheet(html, cls = "") {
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
function openSettings() {
  openSheet(`${sheetTop("Inställningar")}
    <p class="sheet-label" style="margin-top:4px">Pass per vecka</p>
    ${TYPES.map(({ id, name }) => `<div class="stepper t-${id}"><span class="stepper-name"><span class="dot"></span>${name}</span>
      <span class="stepper-ctrl"><button class="icon-btn" data-target="${id}" data-step="-1" aria-label="Färre ${name.toLowerCase()}pass"${state.targets[id] <= 0 ? " disabled" : ""}>${ICON.minus}</button>
      <span class="stepper-val" aria-live="polite">${state.targets[id]}</span>
      <button class="icon-btn" data-target="${id}" data-step="1" aria-label="Fler ${name.toLowerCase()}pass"${state.targets[id] >= MAX_TARGET ? " disabled" : ""}>${ICON.plus}</button></span></div>`).join("")}
    <p class="note">Ändringen gäller den här veckan och framåt. Pass du redan bockat av ligger kvar.</p>
    <p class="sheet-label">Säkerhetskopia</p>
    <p class="note" style="margin-top:0">Allt sparas i telefonens webbläsare. Spara en kopia ibland, till exempel i Filer eller iCloud, så finns historiken kvar om telefonen byts eller webbläsaren rensas.</p>
    <button class="big-btn ghost" data-export>Spara säkerhetskopia</button>
    <label class="big-btn ghost file-btn">Läs in säkerhetskopia<input type="file" accept="application/json,.json" data-import class="visually-hidden"></label>
    <p class="note" data-import-msg hidden></p>
    <a class="link-row" href="tom/" target="_blank" rel="noopener"><span>Gamla träningsappen</span><span class="mark" aria-hidden="true">›</span></a>`, "settings");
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
  fillWeeks();
  save();
  viewKey = todayKey();
  closeSheet();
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
function stepTarget(type, step) {
  const n = clampTarget(state.targets[type] + step);
  if (n === state.targets[type]) return;
  state.targets[type] = n;
  const now = todayKey();
  for (const [k, w] of Object.entries(state.weeks)) if (k >= now) fitToTarget(w, type, n);
  save();
  render();
  openSettings();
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
  if ("importConfirm" in d) return confirmImport();
});
document.addEventListener("change", e => { if (e.target.matches("[data-import]")) readImport(e.target); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

// Keep "today" right when the app is left open over midnight or reopened days later.
let lastToday = todayKey() + todayIndex();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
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
