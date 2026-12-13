// The diff pane and the git client: which review tools a machine has, and where a diff opens (a
// pane beside the focused one, kept, and told or replaced for the file asked for, or a tab of
// its own). The tools themselves are diff/<tool>.js, listed in diff/registry.js. No Herdr
// imports: main.js passes exec, panes and run in, so tests/diff.test.mjs runs it in node.

export { TOOLS, AUTO, byId, withRole, choose, howTo } from "./diff/registry.js";
export { sessionIds, navigateArgs, steer, sessionsNow, listed, sessionsBefore } from "./diff/hunk.js";
export { program, launched, unwrap, foreground, sameRun } from "./diff/launch.js";
import { launched, unwrap, foreground, sameRun } from "./diff/launch.js";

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
// and still runs it. Started directly (a split), the pane ends with the program; a tab's
// program runs behind Herdr's shell launcher, which leaves a shell when it ended, and in that
// shell anything may run next (`less`, `vim hunk`) with the start argv unchanged: there the
// program running now must be one the tool runs as (`runs`; delta's is git). That is enough
// to keep a pane or bring it to the front, not to end it (`replaceable`).
// `argv`: the terminal's, from terminals().
const lower = (v) => String(v ?? "").toLowerCase();
const named = (p, list) => [p.program?.key, p.program?.name].some((v) => (list ?? []).includes(lower(v)));
export const shows = (p, argv, tool) => Boolean(p?.terminal) && (named(p, tool.programs)
  || (Array.isArray(argv) && tool.mine(argv) && (launched(argv) ? named(p, tool.runs) : !p.program?.shell)));

// Whether pane `old` (a pane of `tool`, about to be replaced) may be ended: its terminal was
// started as Roundup starts the tool, and runs that start still. Started directly, it ended
// with it, so its argv says enough. Behind a tab's shell the program in front must be that
// very start (`foregroundOf(terminal)`: `hc get`'s foreground argv, null without an answer):
// a `git log` typed there after delta ended is someone's work, and so is another Roundup
// call (another -C, another file) typed or pasted there. No answer: not ended.
export async function replaceable(old, argv, tool, foregroundOf) {
  if (!old?.terminal || !Array.isArray(argv) || !tool.mine(argv)) return false;
  if (!launched(argv)) return true;
  const fg = await foregroundOf(old.terminal).catch(() => null);
  return Array.isArray(fg) && !launched(fg) && sameRun(fg, unwrap(argv));
}

// `hc get`'s answer for a terminal: its foreground argv (launch.js), null without one.
export const foregroundIn = (r) => (r?.code === 0 ? foreground(r.stdout) : null);

// A promise bounded by `ms`: `fallback` when it hasn't settled by then (or rejected). An exec
// or hc call can stay without an answer for good (FIL-128); its own timeout doesn't help then.
// `after(ms, fn)`: a timer that can be cancelled (cx.timer.after), cancelled once it is settled.
export async function bounded(promise, ms, after, fallback = null) {
  let timer = null;
  try {
    const deadline = new Promise((resolve) => { timer = after(ms, () => resolve(fallback)); });
    return await Promise.race([Promise.resolve(promise).catch(() => fallback), deadline]);
  } catch { return fallback; }
  finally { try { timer?.cancel?.(); } catch {} }
}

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

// Whether pane p (of `tool`) is for this repo: a tool whose run names its repo (`topOf`, delta's
// -C) when that is exactly one of `tops`, as a linked worktree inside the repo (.claude/
// worktrees/…) is another repo whose diff mustn't be replaced; else its folder in the repo.
export function forRepo(p, argv, tool, tops) {
  const t = tool.topOf?.(argv);
  if (t != null) return tops.some((x) => trim(x) && trim(x) === trim(t));
  return inRepo(p.cwd, tops);
}

// Whether a terminal started with argv is a run of Roundup's own for exactly one of `tops`,
// started directly (a split ends with it): a run that names its repo (`topOf`) and moves to
// its top (delta's git -C). The panel stays on its folder while such a pane is focused
// (main.js's holds): its folder is the top only because git went there. Not a tab's run
// behind Herdr's shell (anything may run there later), not hunk or lazygit (they stay in
// the folder they were started in), not one for another repo or worktree.
export function pinned(argv, tops, tools) {
  if (!Array.isArray(argv) || launched(argv)) return false;
  return tools.some((t) => { const top = t.topOf?.(argv); return top != null && t.mine(argv) && tops.some((x) => trim(x) && trim(x) === trim(top)); });
}

// The panes of `tool` for this repo on this machine: the one in the shown tab, one in another.
export function toolPanes(panes, argv, { tool, tab, on, tops, skip = null }) {
  const mine = panes.filter((p) => !skip?.has(p.pane) && shows(p, argv.get(p.terminal), tool) && machineOf(p.pane) === (on ?? null) && forRepo(p, argv.get(p.terminal), tool, tops));
  return { here: mine.find((p) => p.tab === tab) ?? null, other: mine.find((p) => p.tab !== tab) ?? null };
}

// ── what showing a diff does ─────────────────────────────────────────────────────────────
// place "right": the repo's pane of `tool` in the shown tab; without one, a pane opens right of
// the focused one (`terminal.open`), in `root`, the panel's folder: a split takes the split
// pane's folder, and from a mod pane (a preview tab) the space's (live, Herdr 0.1.21), not the
// repo's. Not `top`: the panel follows the focused pane, and would leave a subfolder for the
// top. place "tab": the repo's pane in another tab; without one, a new tab in `top`.
// A pane there is kept (`reuse`; the panel keeps the keyboard, a tab comes to the front) and
// the tool is told the file afterwards, unless the tool needs a run of its own per file (file
// "argv"): then the new run opens beside the old pane, which is closed (`replace`), so it
// takes its place wherever the person put it.
// A pane opened right with argv (split or terminal.open) runs the program itself and closes
// when it ends (q, live); a tab's program runs in Herdr's shell launcher, which leaves a shell in the tab afterwards. The tab gets no
// name: the tab bar then names it by what runs in it, the shell again after the program ended.
// `skip`: panes not to count (one that may not be replaced: then it is planned as without it).
export function diffPlan({ tool, place, panes, argv, tab, on, tops, top, root = top, file = null, untracked = false, skip = null }) {
  const { here, other } = toolPanes(panes, argv, { tool, tab, on, tops, skip });
  const shown = place === "tab" ? other : here, focus = place === "tab";
  const run = tool.argv({ top, file: tool.file === "argv" ? file : null, untracked });
  if (shown && tool.file !== "argv") return { reuse: shown.pane, focus };
  if (shown) return { replace: shown, focus, open: ["pane.split", { direction: "right", pane: shown.pane, argv: run }] };
  if (place === "tab") return { open: ["terminal.open", { argv: run, folder: top, place: "tab" }] };
  return { open: ["terminal.open", { argv: run, folder: root, place: "right" }] };
}

// The git client: the repo's pane comes to the front, wherever it is; without one, a tab of its own.
export function gitPlan({ tool, panes, argv, tab, on, tops, top }) {
  const { here, other } = toolPanes(panes, argv, { tool, tab, on, tops });
  const shown = here ?? other;
  return shown ? { reuse: shown.pane, focus: true } : { open: ["terminal.open", { argv: tool.argv({ top }), folder: top, place: "tab" }] };
}
