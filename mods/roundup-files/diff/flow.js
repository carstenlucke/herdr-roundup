// How a diff or the git client is shown, one request after the other: the panel's requests go to
// a worker of its own, which plans from what Herdr shows, opens, waits until what it opened is
// there, replaces and steers. No Herdr imports: main.js passes Herdr in (`env` below), so
// tests/diff-flow.test.mjs runs it in node with stand-ins.
//
// Why one at a time: a plan is made from panes(), and a pane just asked for shows there only a
// moment later. Two requests planned at once both saw no pane and both opened one (two hunk
// panes, two lazygit tabs), both replaced the same delta pane, and two steers raced (the older
// file shown last). So a request ends only once the next one can plan again: what it opened
// shows as the tool's pane, a pane it replaced is gone, and a new hunk session has registered,
// each waited for within a bound (a bound that runs out ends the wait, it proves nothing).
//
// env: { run, panes, terminals, focused, exec, hc, sleep, now, after,
//        current(ctx), tool() (the diff tool, or null with a toast), sure(tool), toast(n),
//        how(tool) (how to get a tool missing here, for its toast),
//        reclaim(ctx) (the panel takes the keyboard back), foregroundOf(terminal),
//        expect(x) (optional: a pane about to open, for the panel to stay on its folder; null: none) }
// exec and hc are bounded already (boundedExec): one that never answers can't hold the worker.

import { diffPlan, gitPlan, argvs, shows, machineOf, forRepo, replaceable, sameRun, launched, FRESH_WAIT, SHOWN_WAIT, bounded } from "../diff.js";

export { sameRun };

// How long an opened pane gets to show up as the tool's, and a replaced one to go.
export const SHOW_MS = 5000, GONE_MS = 5000;
// How often the worker looks again while it waits.
const STEP_MS = 100;
// How long after the opened pane took the keyboard the panel takes it back (took).
export const KEEP_MS = 250;
// How many panes behind a tab's shell a request asks about (`hc get`) before it plans without
// replacing one: each question may take its bound.
export const PROVE_MAX = 3;

// exec bounded by its own timeout and a second: an answer that never comes is { code: null }.
export const boundedExec = (exec, after) => (cmd, args, opts = {}) =>
  bounded(exec(cmd, args, opts), (opts.timeout ?? 5000) + 1000, after, { code: null, stdout: "", stderr: "" });

// ── the worker ───────────────────────────────────────────────────────────────────────────
// Two places: the last diff asked for and the last git client asked for. A new request takes
// the place of one still waiting there; the one running sees it through `stop()` and leaves
// what is left of it (planning, steering, toasts, focus) to the new one, but a change to the
// panes it began is seen through. A request that fails doesn't hold the next.
// put(kind, job, start): start(task) runs task(env) in a task of the panel (cx.spawn) when the
// worker isn't running; task returns once both places are empty.
export function worker() {
  const w = { wants: { diff: null, git: null }, seq: { diff: 0, git: 0 }, n: 0, busy: false, killed: new Set(), opened: null, unclear: null, went: null };
  async function loop(env) {
    try {
      for (;;) {
        const kind = ["diff", "git"].filter((k) => w.wants[k]).sort((a, b) => w.wants[a].n - w.wants[b].n)[0];
        if (!kind) return;
        const job = w.wants[kind];
        w.wants[kind] = null;
        const stop = () => w.seq[kind] !== job.seq;
        try { await (kind === "diff" ? showDiff : showGit)(env, job, stop, w); }
        catch (e) { if (!stop()) env.toast({ title: kind === "diff" ? "Could not show the diff" : "Could not open the git client", body: String(e?.message ?? e), level: "error", timeout: 4000 }); }
      }
    } finally { w.busy = false; w.went = null; }
  }
  return {
    put(kind, job, start) {
      w.wants[kind] = { ...job, seq: ++w.seq[kind], n: ++w.n };
      if (w.busy) return;
      w.busy = true;
      try { start(loop); } catch (e) { w.busy = false; throw e; }
    },
    get busy() { return w.busy; },
  };
}

// ── waiting ──────────────────────────────────────────────────────────────────────────────
// check() until it gives something, at most ms: its value, or null when the time ran out.
async function until(env, ms, check) {
  const end = env.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (env.now() >= end) return null;
    await env.sleep(STEP_MS);
  }
}

// The pane a run just opened: not there before, started with `run`, the tool's in the eyes of
// toolPanes (its machine, its folder in the repo), in tab `tab`, or in a new tab (tab null).
export function opened(panes, argv, { tool, run, on, tops, before, tabs, tab }) {
  return panes.find((p) => !before.has(p.pane) && (tab ? p.tab === tab : !tabs.has(p.tab))
    && machineOf(p.pane) === (on ?? null) && sameRun(argv.get(p.terminal), run)
    && shows(p, argv.get(p.terminal), tool) && forRepo(p, argv.get(p.terminal), tool, tops)) ?? null;
}

const where = (env) => ({ all: env.panes(), argv: argvs(env.terminals()) });

// Whether pane x (pane, terminal, tab) still stands as it stood.
const holds = (all, x) => all.some((y) => y.pane === x.pane && y.terminal === x.terminal && y.tab === x.tab);

// Whether the window still shows where a request was asked from: its tab (and space), or the
// tab the worker itself brought to the front for a request that waited then (carried). A tab
// or space chosen by hand meanwhile means: not here any more, nothing opens, is replaced or
// focused there, and no telling begins. current(ctx) can't say it: two tabs in the same folder
// share it. It is looked at once, before acting: a telling under way (`session list`, a new
// session's registration) goes on to its end, and as it tells every session of the repo
// (hunk.js's steer), it can also set back one of the same repo shown meanwhile in another tab.
function inPlace(env, job, w) {
  const f = env.focused();
  if (job.space && f?.space !== job.space) return false;
  return !job.tab || f?.tab === job.tab || carried(env, job, w);
}

// Whether the panel still shows the folder a request was asked from, or the worker's own move
// carries it: a tab it opened in the repo's top makes the panel follow there (a new ctx),
// and a second Shift-Space from a subfolder, asked before, would else be dropped.
const still = (env, job, w) => env.current(job.ctx) || carried(env, job, w);

// The one move the worker made itself (went: it opened a tab or brought one to the front, kept
// until it is idle): it carries a request for a tab (a diff in a tab, lazygit) that was asked
// from the same folder, tab, top and machine, was waiting by then, and finds that tab in front.
// A tab the worker opened before it was idle, chosen by hand later, is the person's choice.
function carried(env, job, w) {
  const g = w?.went;
  return Boolean(g) && job.place !== "right" && g.from === job.ctx && g.fromTab === (job.tab ?? null) && g.top === job.top
    && g.on === (job.on ?? null) && job.n <= g.n && env.focused()?.tab === g.tab;
}

// The worker brought tab `tab` to the front for `job` (carried).
function went(w, job, tab) {
  if (tab) w.went = { from: job.ctx, fromTab: job.tab ?? null, top: job.top, on: job.on ?? null, tab, n: w.n };
}

// The panel asked from its keys keeps the keyboard: the pane just opened takes it once it shows
// (some time after the command, longer for a slow tool), so the panel takes it back only then:
// once `pane` is the focused one (at most 1.5 s), and still a moment later. False when it never
// was, or another one is by then (someone clicked elsewhere): the keyboard stays there.
async function took(env, pane) {
  const has = () => (env.focused()?.pane ?? null) === pane;
  for (let i = 0; i < 30 && !has(); i++) await env.sleep(50);
  if (!has()) return false;
  await env.sleep(KEEP_MS);
  return has();
}

// The panel takes the keyboard back from `pane` for a request still current (keep). Overtaken
// once `pane` took it, the request hands that on (w.opened): the next one takes it back if it is
// asked from the keys too and finds this pane. A pane that never took it (or lost it to a click
// elsewhere) leaves nothing to hand on.
async function reclaim(env, job, stop, pane, w) {
  const has = await took(env, pane);
  if (has && stop()) { w.opened = pane; return; }
  if (w.opened === pane) w.opened = null;
  if (has && env.current(job.ctx)) env.reclaim(job.ctx);
}

// ── a diff ───────────────────────────────────────────────────────────────────────────────
// job: { ctx, on, tops, top, root, file, untracked, place, keep, tab, pane } (tab and pane: what
// was focused when it was asked for: a second Shift-Space plans from the same tab as the first).
export async function showDiff(env, job, stop, w = { killed: new Set(), opened: null, unclear: null, went: null, n: 0 }) {
  // A pane the request before opened for the panel's keys and left to this one, overtaken. It
  // stays handed on until a request not overtaken ends: one overtaken in turn leaves it to the
  // next (B overtaken by C while it asks for the tool: C takes the keyboard back).
  const handed = w.opened;
  try { await diff(env, job, stop, w, handed); }
  finally { if (!stop() && w.opened === handed) w.opened = null; }
}

async function diff(env, job, stop, w, handed) {
  const { ctx, on, tops, top, file, untracked, place, keep } = job;
  const tool = await env.tool();
  if (!tool || stop() || !still(env, job, w)) return;
  const io = { exec: env.exec, sleep: env.sleep, now: env.now, on, tops, stop };
  const ask = { tool, place, tab: job.tab, on, tops, top, root: job.root ?? top, file, untracked };
  // A pane whose run was ended and is still shown isn't replaced again.
  const gone = (all) => new Set(all.filter((p) => w.killed.has(p.terminal)).map((p) => p.pane));
  // A pane whose run may not be ended (diff.js's replaceable) is planned as if it weren't there:
  // every pane the plan would replace, each before its split opens (a split beside someone's
  // work is a split too many, even when that work isn't ended later). A pane started directly
  // is proven by its argv; one behind a tab's shell costs a question, and after PROVE_MAX of
  // them the rest of those are left out unasked: the diff opens without replacing one of them.
  // Not all left out after the first that fails: a tab's run that may not be ended mustn't keep
  // Roundup's own split behind it from being replaced.
  const plan = async () => {
    let { all, argv } = where(env);
    for (const t of w.killed) if (!argv.has(t)) w.killed.delete(t);
    const skip = gone(all);
    let p = diffPlan({ ...ask, panes: all, argv, skip }), asked = 0;
    while (p.replace) {
      const start = argv.get(p.replace.terminal);
      if (launched(start) && asked >= PROVE_MAX) skip.add(p.replace.pane);
      else {
        if (launched(start)) asked++;
        if (await replaceable(p.replace, start, tool, env.foregroundOf)) break;
        ({ all, argv } = where(env));
        for (const x of gone(all)) skip.add(x);
        skip.add(p.replace.pane);
      }
      p = diffPlan({ ...ask, panes: all, argv, skip });
    }
    return { p, all, argv };
  };
  // seen: the terminals' argv the plan was made from (the start a pane to replace was proven by).
  let { p, all, argv: seen } = await plan();
  if (stop() || !still(env, job, w)) return;
  // The sessions there are before a pane opens (hunk): the new one is then told apart, also for
  // all changes. Then planned again: a pane may have come meanwhile.
  let mark = null, unknown = false;
  if (p.open && tool.mark) {
    mark = await tool.mark(io);
    unknown = !mark;
    if (stop() || !still(env, job, w)) return;
    ({ p, all, argv: seen } = await plan());
    if (stop() || !still(env, job, w)) return;
  }
  // Asked a while ago (the tool, the proof, mark): is the window still where it was asked from?
  if (!inPlace(env, job, w)) return;
  if (!p.open) {
    if (p.focus) { env.run("pane.focus", { pane: p.reuse }); went(w, job, all.find((x) => x.pane === p.reuse)?.tab); }
    // That pane took the keyboard from the panel: asked from its keys too, this one takes it back.
    else if (keep && handed === p.reuse) await reclaim(env, job, stop, p.reuse, w);
    // A pane opened without knowing the sessions before it: its own isn't known yet, and
    // telling the repo's sessions now could reach only an old one. Not told, for as long as
    // the new one may take to register.
    if (w.unclear?.pane === p.reuse && env.now() < w.unclear.until) return untold(env, tool, stop, file);
    return tell(env, tool, io, stop, { file, mark: null, wait: SHOWN_WAIT });
  }
  // (terminal.open right splits the pane focused then: inPlace keeps it in the tab asked from.)
  // From here the panes change: what was begun is seen through, also when a newer request waits.
  const before = new Set(all.map((x) => x.pane)), tabs = new Set(all.map((x) => x.tab));
  const run = p.open[1].argv;
  const tab = p.replace ? p.replace.tab : p.open[1].place === "tab" ? null : (env.focused()?.tab ?? job.tab);
  // A run that moves to the repo's top, started directly: the panel stays on its folder while
  // it has the focus (diff.js's pinned). A split shows up in panes(), with the old pane's
  // folder (the top), before terminals() knows its argv (live): the panel is told what comes.
  // Told always that it came or didn't, also when run throws.
  const expect = Boolean(tool.topOf) && tab != null;
  let fresh;
  if (expect) env.expect?.({ ctx, tab, run, before });
  try {
    env.run(...p.open);
    fresh = await until(env, SHOW_MS, () => { const { all: now, argv } = where(env); return opened(now, argv, { tool, run, on, tops, before, tabs, tab }); });
  } finally { if (expect) env.expect?.(null); }
  if (fresh && !tab) went(w, job, fresh.tab);
  // Without the new pane the step ends here: nothing swapped or ended (two panes rather than a
  // lost diff), no focus, no keyboard taken back, no session told (one that came up by itself
  // isn't this one's).
  if (!fresh) {
    if (p.replace && !stop()) env.toast({ title: `The new ${tool.name} pane didn't show up`, body: "The last one stays.", level: "info", timeout: 3000 });
    return;
  }
  const old = p.replace;
  let ended = false;
  if (old) {
    // Asked again just before: in a tab, something else may run there by now. The answer may
    // take a while, so both panes are looked at again after it: the new one still showing
    // its run, the old one still the tool's with the start it was planned and proven with, for
    // exactly this repo's top (forRepo, also right where it is ended). run() answers nothing,
    // and a swap Herdr refuses would still end the old run: unsure, neither happens. The new
    // pane not proven (gone, or running something else): nothing more, no focus, no keyboard
    // taken back. Only the old one not proven: two panes, and the new one is used as asked.
    const start = seen.get(old.terminal);
    const ok = holds(env.panes(), old) && await replaceable(old, start, tool, env.foregroundOf);
    const { all: now, argv } = where(env);
    const was = now.find((x) => x.pane === old.pane), is = now.find((x) => x.pane === fresh.pane);
    const freshHere = holds(now, fresh) && sameRun(argv.get(fresh.terminal), run) && shows(is, argv.get(fresh.terminal), tool);
    if (!freshHere) return;
    const oldHere = ok && holds(now, old) && JSON.stringify(argv.get(old.terminal)) === JSON.stringify(start) && shows(was, start, tool) && forRepo(was, start, tool, tops);
    if (oldHere) {
      // The two trade places and the old run ends, its pane with it. Herdr gives a closed
      // pane's room to the one before it, now the new one: the pane keeps the place and the
      // size the person gave it (ended where it stood, it would halve with every file).
      env.run("pane.swap", { pane: fresh.pane, target: old.pane });
      env.run("terminal.kill", { terminal: old.terminal });
      w.killed.add(old.terminal);
      ended = true;
    }
  }
  // The new pane takes the keyboard. Asked from the panel's keys, the panel takes it back once
  // that pane has it, unless a newer request came: then that one does, if it is asked from the
  // keys too and finds this pane. A pane replaced leaves the keyboard where it was, as a pane
  // that is told does; a tab's gets it. Nothing is focused across a change by hand.
  if (keep) {
    if (stop()) w.opened = fresh.pane;
    else await reclaim(env, job, stop, fresh.pane, w);
  } else if (!stop() && old && inPlace(env, job, w)) {
    const now = env.panes();
    if (p.focus) { if (holds(now, fresh)) { env.run("pane.focus", { pane: fresh.pane }); went(w, job, fresh.tab); } }
    else if (job.pane && job.pane !== old.pane && now.some((x) => x.pane === job.pane) && env.focused()?.pane === fresh.pane) env.run("pane.focus", { pane: job.pane });
  }
  // The next request plans only once the old pane is gone (one still shown isn't ended again).
  if (ended) await until(env, GONE_MS, () => !env.panes().some((x) => x.pane === old.pane));
  if (unknown) { w.unclear = { pane: fresh.pane, until: env.now() + FRESH_WAIT }; return untold(env, tool, stop, file); }
  return tell(env, tool, io, stop, { file, mark, wait: FRESH_WAIT });
}

// A file that couldn't be told: said, for a request not overtaken.
function untold(env, tool, stop, file) {
  if (file && tool.file === "steer" && !stop()) env.toast({ title: `${tool.name} couldn't be told the file`, body: `${file}: pick it there`, level: "info", timeout: 3000 });
}

// A tool that is told the file (hunk). After a pane opened (mark), its new session is waited
// for first, also without a file and also when a newer request came: that one then finds it
// and tells it its file. The file is told only to a request not overtaken. A pane that was
// there is told at once, for SHOWN_WAIT (a file the watching tool takes in a moment later).
async function tell(env, tool, io, stop, { file, mark, wait }) {
  if (tool.file !== "steer" || (!file && !mark)) return;
  const end = env.now() + wait;
  if (mark && (await tool.steer({ ...io, stop: () => false }, { file: null, mark, wait })) !== "shown") return;
  if (!file || stop()) return;
  const went = await tool.steer(io, { file, mark, wait: Math.max(0, end - env.now()) });
  if (went === "missing" && !stop()) env.toast({ title: `${tool.name} doesn't list this file`, body: file, level: "info", timeout: 3000 });
}

// ── the git client ───────────────────────────────────────────────────────────────────────
// Its pane comes to the front, or a tab of its own opens, waited for until it shows: a second
// click then finds it. job: { ctx, on, tops, top, tool, tab, space } (tab, space: focused when
// asked).
export async function showGit(env, job, stop, w = { went: null, n: 0 }) {
  const { on, tops, top, tool } = job;
  if (!(await env.sure(tool))) { if (!stop()) env.toast({ title: tool.missing, body: env.how(tool), level: "warning", timeout: 6000 }); return; }
  const at = { ...job, place: "tab" };
  if (stop() || !still(env, at, w) || !inPlace(env, at, w)) return;
  const { all, argv } = where(env);
  const p = gitPlan({ tool, panes: all, argv, tab: job.tab ?? env.focused()?.tab ?? null, on, tops, top });
  if (!p.open) { env.run("pane.focus", { pane: p.reuse }); went(w, job, all.find((x) => x.pane === p.reuse)?.tab); return; }
  const before = new Set(all.map((x) => x.pane)), tabs = new Set(all.map((x) => x.tab)), run = p.open[1].argv;
  env.run(...p.open);
  const fresh = await until(env, SHOW_MS, () => { const { all: now, argv: a } = where(env); return opened(now, a, { tool, run, on, tops, before, tabs, tab: null }); });
  if (fresh) went(w, job, fresh.tab);
}

