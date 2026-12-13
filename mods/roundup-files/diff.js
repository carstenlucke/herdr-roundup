// The diff pane and the git client: which review tools a machine has, and where a diff opens (a
// pane beside the focused one, kept, and told or replaced for the file asked for, or a tab of
// its own). The tools themselves are diff/<tool>.js, listed in diff/registry.js. No Herdr
// imports: main.js passes exec, panes and run in, so tests/diff.test.mjs runs it in node.

export { TOOLS, AUTO, byId, withRole, choose } from "./diff/registry.js";
export { sessionIds, navigateArgs, steer, sessionsNow } from "./diff/hunk.js";

// How long a pane just opened gets to answer (hunk: to register its session), and a file just
// changed to show up in a watching one.
export const FRESH_WAIT = 6000, SHOWN_WAIT = 2000;

const trim = (p) => String(p ?? "").replace(/[\\/]+$/, "");
const key = (on, tool) => `${on ?? ""}\n${tool}`;

// ── which tools a machine has ────────────────────────────────────────────────────────────
// true, false, or undefined: not asked yet. `tool`: the program's name (a tool's `bin`).
export const installed = (cache, on, tool) => cache.get(key(on, tool))?.ok;

// How long `--version` may take, and how long a question without an answer is believed.
export const PROBE_MS = 8000, PROBE_TRUST = PROBE_MS + 1000;
const waiting = (e, now) => Boolean(e?.pending) && now - e.since < PROBE_TRUST;

// Whether the machine still has to be asked: never asked, or asked and left without an answer.
export const unasked = (cache, on, tool, now = Date.now()) => { const e = cache.get(key(on, tool)); return !e || (e.ok === undefined && !waiting(e, now)); };

// Asks the machine (`<bin> --version` ran and ended with 0); a second call while one runs gets
// the same answer. exec rejects where the program can't start: not installed. main.js asks when
// a repo first shows on a machine, and again when a tool that was missing is used.
// An exec can stay without an answer for good (`herdr-app check` on the installed mod strands
// the pending ones of its running copies), so a question is believed only for PROBE_TRUST, and
// `again` (a click) asks for itself: it must never wait on a promise that settles never.
export function probe(exec, cache, on, tool, { again = false, now = Date.now() } = {}) {
  const k = key(on, tool), e = cache.get(k);
  if (!again && waiting(e, now)) return e.pending;
  const pending = exec(tool, ["--version"], { on, timeout: PROBE_MS }).then((r) => r.code === 0, () => false)
    .then((ok) => { const cur = cache.get(k); cache.set(k, cur?.pending && cur.pending !== pending ? { ...cur, ok } : { ok }); return ok; });
  cache.set(k, { ok: e?.ok, pending, since: now });
  return pending;
}

// ── which pane already shows the repo ────────────────────────────────────────────────────
// A file's path as git and hunk name it: from the repo's top, with "/".
export const repoFile = (prefix, rel) => `${prefix ?? ""}${rel}`.replace(/\\/g, "/");

// The machine a pane id names ("vps/p3"), null for this computer.
export const machineOf = (id) => (String(id ?? "").includes("/") ? String(id).split("/")[0] : null);

// Whether pane p shows `tool` now: Herdr names the running program as the tool does (also one
// someone started from a shell), or the pane's terminal was started as Roundup starts the tool
// and still runs it (a tab's program runs in a shell, which is what is left when it ended).
// `argv`: the terminal's, from terminals().
const lower = (v) => String(v ?? "").toLowerCase();
export const shows = (p, argv, tool) => Boolean(p?.terminal) && (
  [p.program?.key, p.program?.name].some((v) => tool.programs.includes(lower(v)))
  || (!p.program?.shell && Array.isArray(argv) && tool.mine(argv)));

// terminals() as a lookup: a terminal's address → its argv.
export const argvs = (terminals) => new Map((terminals ?? []).map((t) => [t.address, t.argv]));

// Whether cwd is one of `tops` or below one: the repo's top as git names it, and as the panel
// reached it (through a link, /tmp), which is how a pane's folder is written.
export function inRepo(cwd, tops) {
  const c = trim(cwd);
  return Boolean(c) && tops.some((t) => { const top = trim(t); return Boolean(top) && (c === top || c.startsWith(`${top}/`) || c.startsWith(`${top}\\`)); });
}

// The repo's top the way the panel's folder is written: root without git's prefix. Null where
// they don't fit (git answered for another spelling of root).
export function logicalTop(root, prefix) {
  const r = trim(root).replace(/\\/g, "/"), p = trim(prefix).replace(/\\/g, "/");
  if (!p) return trim(root) || null;
  return r.endsWith(`/${p}`) ? r.slice(0, -p.length - 1) : null;
}

// The panes of `tool` for this repo on this machine: the one in the shown tab, one in another.
export function toolPanes(panes, argv, { tool, tab, on, tops }) {
  const mine = panes.filter((p) => shows(p, argv.get(p.terminal), tool) && machineOf(p.pane) === (on ?? null) && inRepo(p.cwd, tops));
  return { here: mine.find((p) => p.tab === tab) ?? null, other: mine.find((p) => p.tab !== tab) ?? null };
}

// ── what showing a diff does ─────────────────────────────────────────────────────────────
// place "right": the repo's pane of `tool` in the shown tab; without one, a pane opens right of
// `pane`, the focused one. place "tab": the repo's pane in another tab; without one, a new tab.
// A pane there is kept (`reuse`; the panel keeps the keyboard, a tab comes to the front) and
// the tool is told the file afterwards, unless the tool needs a run of its own per file (file
// "argv"): then the new run opens beside the old pane, which is closed (`replace`), so it
// takes its place wherever the person put it.
// A pane split with argv runs the program itself and closes when it ends (q); a tab's program
// runs in Herdr's shell launcher, which leaves a shell in the tab afterwards. The tab gets no
// name: the tab bar then names it by what runs in it, the shell again after the program ended.
export function diffPlan({ tool, place, panes, argv, tab, pane, on, tops, top, file = null, untracked = false }) {
  const { here, other } = toolPanes(panes, argv, { tool, tab, on, tops });
  const shown = place === "tab" ? other : here, focus = place === "tab";
  const run = tool.argv({ top, file: tool.file === "argv" ? file : null, untracked });
  if (shown && tool.file !== "argv") return { reuse: shown.pane, focus };
  if (shown) return { replace: shown, focus, open: ["pane.split", { direction: "right", pane: shown.pane, argv: run }] };
  if (place === "tab") return { open: ["terminal.open", { argv: run, folder: top, place: "tab" }] };
  // The split starts in the focused pane's folder, inside the repo: that is where the panel is.
  return { open: pane ? ["pane.split", { direction: "right", pane, argv: run }] : ["terminal.open", { argv: run, folder: top, place: "right" }] };
}

// The git client: the repo's pane comes to the front, wherever it is; without one, a tab of its own.
export function gitPlan({ tool, panes, argv, tab, on, tops, top }) {
  const { here, other } = toolPanes(panes, argv, { tool, tab, on, tops });
  const shown = here ?? other;
  return shown ? { reuse: shown.pane, focus: true } : { open: ["terminal.open", { argv: tool.argv({ top }), folder: top, place: "tab" }] };
}

// The pane a replacing run got: the tool's in that tab which wasn't there before.
export function newPane(panes, argv, { tool, tab, before }) {
  return panes.find((p) => p.tab === tab && !before.has(p.pane) && shows(p, argv.get(p.terminal), tool))?.pane ?? null;
}
