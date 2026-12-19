# CLAUDE.md

Keep this file current. When the workflow, the structure or a standing preference changes, update it in the same change.

## Workflow

- The app is served by GitHub Pages from `main` (`.github/workflows/pages.yml`). Finish changes in the session and merge them to `main`, so the app updates. No pull request is needed.
- Before replacing something larger, save the current `main` as a backup branch named `backup/<name>-YYYY-MM-DD`.
- Check changes in a phone-width browser (390 px) with Playwright before merging.
- Talk to Simon in Swedish. The app's text is Swedish.

## What the app is

The app is called Weekly (the repo and the address are still WO). Its icon is an abstract picture of flow in the RECIPES manner: flat lime on ultraviolet, a calm round shape followed by soft oval slices that grow thinner and shorter, after a reference photo Simon sent. Simon chose the simple round shape and soft slices.

A simple weekly planner for training, built like RECIPES (`simonjsv98/recipes`): one static page, plain JavaScript, no build, the same font, tiles and calm rows.

Colours: Simon chose the scheme "Ultraviolett, lime & persika" (violet #5B3DF5 for Styrka, lime #D4F25A for Kondition, peach #FFB38A for Rehab) out of several, wanting a current look with contrasting hues rather than shades of one colour. Each kind sets `--c`, `--on`, `--blob` and `--ring` in `index.html`; `--ring` is a darker shade for rings and dots so pale colours read on the light background.

- Each week has a target number of sessions per kind: Styrka 2 (focus on the back), Kondition 2 (20 minutes), Rehab 5 (changeable under Inställningar). Simon's goals and reasons for each kind (`detail` and `why` in `TYPES`) are shown under "Målen" on the start page (current and later weeks) and in each session's sheet, to keep him motivated. Keep them in his words. Sessions are only ticked off; they hold no exercises or notes. Simon chose this.
- Sessions are placed on weekdays. A new week takes each session's planned day (`plan`) from the latest earlier week. Ticking off a session that is unplanned or planned later this week moves its `day` to today but keeps `plan`.
- Every week from the first one used up to the current week is stored (`fillWeeks`, on start and when the app comes back the next day), also weeks when the app was never opened, so they count as 0 in the statistics. Simon wants every week kept for trends later. Weeks ahead are only stored once something in them changes.
- A ticked-off session has `doneAt`, the date it was done (its day in that week, or today when it has no day).
- Each week keeps its own `targets`, so statistics judge it by the targets that applied then.
- "Statistik" on the start page covers the weeks that are over: done of target per kind (extra sessions count), weeks with everything done and complete weeks in a row (the current week adds to the streak once it is complete).
- Two views (`mode` in `app.js`). The start page (dashboard) shows the week's tiles, a "Planera veckan" card with the week in miniature (a dot per session per day), "Idag" with today's sessions as cards with a round check, Målen, Statistik and earlier weeks. The card opens the schedule, a view of its own with a close button (X) in the header; it is a step in the browser history (the view follows `history.state`, also after a reload or a forward swipe), so the back gesture and Escape close it too. Focus moves to the schedule's heading and back to the card. Simon asked for the dashboard first and the schedule behind a button.
- The schedule fits the whole week on an iPhone screen without scrolling (checked at 390x664, Safari with its bars): "Att planera" as a tray at the top, then seven compact day rows (short day name and date, the sessions as small chips in their colour, filled with a tick when done, dashed when missed, and a + for adding). Small phones (320 px) may scroll. Keep it compact when changing it.
- Planning: a chip moves the moment it is dragged (chips have `touch-action: none`, no hold), to a day or back to the tray; a tap opens the sheet with tick and day buttons (a touch must move 10 px before it drags, and a small wobble that ends where it started still counts as a tap). Every move shows a toast with Ångra, since on small phones a scroll that starts on a chip moves it (pointer events, only the first finger counts; the view scrolls near the edges on small phones). The chip lifts while dragged, its place shows as a dashed chip and the day under the finger is highlighted. "Fördela åt mig" (in the tray) spreads the unplanned sessions over the days left (fewest per day, never two of a kind on one day, Styrka and Kondition not on neighbouring days of the same kind), and sets each one's plan spread over the whole week, so later weeks inherit a spread plan. A session with no free day stays unplanned and the toast says so. Ångra in the toast resets only the sessions it moved that are still untouched.
- Charts under Statistik: one small column chart per kind (small multiples, titled), the last 12 weeks, the target as a dashed step line, the current week lighter, a tooltip on hover/tap/focus and "Visa som tabell". Bars use a darker step of each colour (`--mark`) for contrast; lime and peach are not told apart under red-green colour blindness, which is fine because they never share a chart. Follow the dataviz skill when changing them.
- "Över tid" at the very bottom of the start page (`heatHtml`), as Simon asked: three numbers (sessions in all, training days, sessions per week on average over the weeks that are over) and a calendar with a square per day, one violet hue from light to dark by sessions done that day (0, 1, 2, 3+). It is at least wide enough to fill the screen; older weeks scroll sideways with the day letters standing still, and the newest week shows first. Days before the first week and days still to come are empty outlines. Everything in the section counts by `doneAt`, and only days up to today (a tick in a week ahead counts on its day). It shows also before anything is ticked, with a line on how it fills up. A tap shows the day and what was done, just above the square; the table lists each week's training days.
- Cloud: Simon wanted a cloud account so nothing is lost, and chose a file in a private GitHub repo over Supabase. Under Inställningar → Molnet he connects a repo (default `simonjsv98/weekly-data`, must be private) with a fine-grained token (Contents read and write on that repo only), kept in localStorage under `wo.cloud.v1`. The app saves locally first, then sends the whole state to `weekly.json` 1.5 s after a change (REST contents API, with the file's sha); it fetches and merges on start, when the app comes back and when the net returns. Merging is per session (`mergeStates`, `mergeWeek`, `mergeSession`). Every edit goes through `editWeek`:
  - Ticking (done, doneAt) and placing (day, plan) are stamped separately (`tAt`, `pAt`), so a tick on one device and a move of the same session on another both survive.
  - Removed sessions are kept in `gone` as id → {at, soft}. A removed session stays removed unless it was changed after the removal. `soft` removals come from a lower target and never take a ticked session.
  - Week targets have their own `targetsAt`.
  - New sessions from a higher target take slot ids (`key-type-i`), so two devices raising the same target make one session.
  - After a merge, extra empty slot sessions (not done, no day, a `key-type-i` id) above the target are trimmed the same way on every device. Sessions that are ticked, placed or added by Simon are never trimmed, so a sync with the device's own file changes nothing.
  - Weeks the app made and nobody touched carry `gen: true`. They never win over a real week and are made again after a merge from the weeks before them, keeping their own targets (`regenerateWeeks`).
  - Weeks without any stamps (data from before the cloud) take the fuller side whole.
  - The global targets have `targetsAt`; on a tie the non-default targets win.
  - Reading in a backup sets `resetAt`, and anything older on the other side gives way (`sinceReset`; a week edited after the reset stays whole).
  - The newer clock wins, so devices are assumed to have the right time.

  Reviews found data loss with simpler rules (week-level last-write-wins, `gone` always winning, a tick lost to a move or to Ångra on another device). Keep the scratch tests for those cases: e2e6 and e2e7 with a mocked GitHub, and rev4 with simulated devices.
When a repo is connected, a status pill in the header (and smaller under the date in the schedule) shows the cloud at a glance, as Simon asked: a green dot "Sparat", yellow "Sparar" (a change waiting or being sent), red "Lokalt" (only on the phone for now: no net, GitHub busy or an error). A tap opens Molnet in Inställningar. Without a cloud it is hidden.
A failed request or a busy GitHub (rate limit, 5xx) waits quietly ("Ingen anslutning", "GitHub hinner inte"); a refusal from GitHub (expired key, no access) shows a banner on the start page that opens Inställningar with "Byt nyckel eller repo" open. Never send anything when no repo is connected.
- Removing the home screen app on iOS deletes its data, and Safari and the home screen app keep separate data; the cloud is what protects against both. Do not tell Simon to remove and re-add the app without saying so.
- Data lives in localStorage under `wo.vecka.v1`, and the app asks for persistent storage. Inställningar has "Spara säkerhetskopia" (a JSON file, through the share sheet on the phone) and "Läs in säkerhetskopia" (replaces everything after a confirmation).

## Structure

- `index.html` holds the styles; `app.js` holds the data, rendering and actions.
- `sw.js` replaces the service worker the previous app installed and removes itself; `app.js` also unregisters it and deletes the old `wo-*` caches. The app itself has no service worker; the refresh button in the header reloads the files.
- The Pages workflow also serves two earlier apps: `tom/` (the previous training app, built from `backup/tom-app-2026-12-19`) and `odla/` (the garden app ODLA, copied from `backup/odla-2026-12-19`). Both keep their data, since they share the origin. The app has no link to them; Simon asked to remove the link to the old training app from Inställningar.
