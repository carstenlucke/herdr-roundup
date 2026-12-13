// The diff pane and lazygit: which review tools a machine has, where a diff opens (a pane of
// `hunk diff --watch` beside the focused one, kept and steered to the file asked for, or a tab
// of its own), and hunk's commands for a live session. No Herdr imports: main.js passes exec,
// panes and run in, so tests/diff.test.mjs runs it in node.

// How long a pane just opened gets to register its session, and a file just changed to
// show up in a watching one.
export const FRESH_WAIT = 6000, SHOWN_WAIT = 2000;

export const TOOLS = {
  hunk: { name: "hunk", missing: "hunk isn't installed here", how: "npm i -g hunkdiff, brew install hunk, or see hunk.dev" },
  lazygit: { name: "lazygit", missing: "lazygit isn't installed here", how: "brew install lazygit, or see github.com/jesseduffield/lazygit" },
};

const trim = (p) => String(p ?? "").replace(/[\\/]+$/, "");
const key = (on, tool) => `${on ?? ""}\n${tool}`;

// ── which tools a machine has ────────────────────────────────────────────────────────────
// true, false, or undefined: not asked yet.
export const installed = (cache, on, tool) => cache.get(key(on, tool))?.ok;

// How long `--version` may take, and how long a question without an answer is believed.
export const PROBE_MS = 8000, PROBE_TRUST = PROBE_MS + 1000;
const waiting = (e, now) => Boolean(e?.pending) && now - e.since < PROBE_TRUST;

// Whether the machine still has to be asked: never asked, or asked and left without an answer.
export const unasked = (cache, on, tool, now = Date.now()) => { const e = cache.get(key(on, tool)); return !e || (e.ok === undefined && !waiting(e, now)); };

// Asks the machine (`<tool> --version` ran and ended with 0); a second call while one runs gets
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

// Whether pane p runs `tool` now: Herdr's program table has it by key, or shows the process's name.
export const runs = (p, tool) => Boolean(p?.terminal) && [p.program?.key, p.program?.name].some((v) => String(v ?? "").toLowerCase() === tool);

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
export function toolPanes(panes, { tool, tab, on, tops }) {
  const mine = panes.filter((p) => runs(p, tool) && machineOf(p.pane) === (on ?? null) && inRepo(p.cwd, tops));
  return { here: mine.find((p) => p.tab === tab) ?? null, other: mine.find((p) => p.tab !== tab) ?? null };
}

// ── what showing a diff does ─────────────────────────────────────────────────────────────
// place "right": the repo's hunk pane in the shown tab stays where it is and is steered (the
// panel keeps the keyboard); without one, a pane opens right of `pane`, the focused one.
// place "tab": the repo's hunk pane in another tab comes to the front; without one, a new tab.
// --watch: hunk follows the working tree, new files included.
// A pane split with argv runs the program itself and closes when it ends (q); a tab's program
// runs in Herdr's shell launcher, which leaves a shell in the tab afterwards. The tab gets no
// name: the tab bar then names it by what runs in it, the shell again after the program ended.
export function diffPlan({ place, panes, tab, pane, on, tops, top }) {
  const { here, other } = toolPanes(panes, { tool: "hunk", tab, on, tops });
  const argv = ["hunk", "diff", "--watch"];
  if (place === "tab") return other ? { reuse: other.pane, focus: true } : { open: ["terminal.open", { argv, folder: top, place: "tab" }] };
  if (here) return { reuse: here.pane, focus: false };
  // The split starts in the focused pane's folder, inside the repo: that is where the panel is.
  return { open: pane ? ["pane.split", { direction: "right", pane, argv }] : ["terminal.open", { argv, folder: top, place: "right" }] };
}

// lazygit: the repo's pane comes to the front, wherever it is; without one, a tab of its own.
export function gitPlan({ panes, tab, on, tops, top }) {
  const { here, other } = toolPanes(panes, { tool: "lazygit", tab, on, tops });
  const shown = here ?? other;
  return shown ? { reuse: shown.pane, focus: true } : { open: ["terminal.open", { argv: ["lazygit"], folder: top, place: "tab" }] };
}

// ── hunk's live sessions ─────────────────────────────────────────────────────────────────
// The ids of the sessions `hunk session list --json` names for the repo. Anything else it
// printed (no daemon, an older hunk's form) is no session.
export function sessionIds(stdout, tops) {
  let list;
  try { list = JSON.parse(stdout)?.sessions; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const want = tops.map(trim).filter(Boolean);
  return list.filter((s) => s && typeof s.sessionId === "string" && want.includes(trim(s.repoRoot))).map((s) => s.sessionId);
}

export const navigateArgs = (id, file) => ["session", "navigate", id, "--file", file, "--hunk", "1", "--json"];

// Steers the repo's sessions to `file`: "shown" when one went there, "missing" when none of
// them lists the file, "none" without a session. `before`: the ids known before a pane was
// opened; then only a new one counts. `wait` ms: for a session to register, or a watching one
// to take the file in. Every session of the repo is steered: which pane each one is in isn't
// known here.
export async function steer({ exec, sleep, on, tops, file, before = null, wait = 0, now = Date.now }) {
  const until = now() + wait;
  for (;;) {
    const r = await exec("hunk", ["session", "list", "--json"], { on, timeout: 5000 }).catch(() => null);
    let ids = r?.code === 0 ? sessionIds(r.stdout, tops) : [];
    if (before) ids = ids.filter((id) => !before.has(id));
    let state = "none";
    if (ids.length) {
      const went = await Promise.all(ids.map((id) => exec("hunk", navigateArgs(id, file), { on, timeout: 5000 }).then((x) => x.code === 0, () => false)));
      if (went.some(Boolean)) return "shown";
      state = "missing";
    }
    if (now() >= until) return state;
    await sleep(300);
  }
}

// The session ids the repo has now (for `before`).
export async function sessionsNow({ exec, on, tops }) {
  const r = await exec("hunk", ["session", "list", "--json"], { on, timeout: 5000 }).catch(() => null);
  return new Set(r?.code === 0 ? sessionIds(r.stdout, tops) : []);
}
