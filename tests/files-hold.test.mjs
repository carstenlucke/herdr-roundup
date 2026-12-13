// node --test 'tests/*.test.mjs' (Node 22.15 or later).
// roundup-files stays on a subfolder while a delta run of its own has the focus (FIL-88, FIL-127):
// git -C moves that pane's folder to the repo's top, and following it would switch the panel's
// folder (a new ctx: list, cursor, and the keyboard the panel takes back after Space).
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { herdr, reset, mount, space, tab, pane, terminal, program, waitFor, clock } from "./support/harness.mjs";
import { cleanup, write, repo } from "./support/git-repo.mjs";
import { byId, unwrap, sameRun } from "../mods/roundup-files/diff.js";

const Files = (await import("../mods/roundup-files/main.js")).default;
const DELTA = byId("delta"), HUNK = byId("hunk");
const inShell = (argv) => ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...argv];

beforeEach(reset);
after(cleanup);

// A repo with a subfolder; the panel on the subfolder, from shell p1 in tab tb1 of space s1.
async function onSub() {
  const top = repo({ "a.txt": "a\n", "sub/s.txt": "s\n", "sub/t.txt": "t\n" });
  write(top, { "sub/s.txt": "s2\n", "sub/t.txt": "t2\n" });
  const sub = join(top, "sub");
  const world = { panes: [pane("p1", "tb1", { terminal: "t1", cwd: sub })], terminals: [terminal("t1", { argv: ["/bin/zsh", "-l"] })] };
  const set = (focus, f = {}) => herdr.set({
    spaces: [space("s1", [tab("tb1", { active: true })], { active: true, folder: sub }), space("s2", [tab("tb2")])],
    panes: world.panes, terminals: world.terminals,
    focused: { space: "s1", tab: "tb1", pane: focus, terminal: world.panes.find((p) => p.pane === focus)?.terminal ?? null, cwd: null, ...f },
  });
  set("p1");
  const { view, cx } = mount(Files, { props: {} });
  view.sync(cx);
  await waitFor(() => !view.loading && view.inRepo(), 4000, "git read");
  view.cursor = "s.txt";
  // A pane comes, focused: in tb1 unless said otherwise.
  const focus = (p, argv, f) => {
    world.panes = [...world.panes.filter((x) => x.pane !== p.pane), p];
    if (argv !== undefined) world.terminals = [...world.terminals.filter((t) => t.address !== p.terminal), ...(argv ? [terminal(p.terminal, { argv })] : [])];
    set(p.pane, f);
    view.sync(cx);
  };
  return { view, cx, top: view.git.top, sub, focus, world };
}

test("FIL-88, FIL-127: a delta run of the panel's own at the repo's top keeps the panel on its subfolder, also over a replacing split", async () => {
  const { view, top, sub, focus } = await onSub();
  const ctx = view.ctx;
  focus(pane("p2", "tb1", { terminal: "t2", cwd: top, program: program("git") }), DELTA.argv({ top, file: "sub/s.txt" }));
  assert.equal(view.root, sub, "Space on s.txt: the delta pane's folder is the top, the panel stays");
  assert.equal(view.ctx, ctx, "the same ctx: the keyboard comes back (reclaim asks current(ctx))");
  assert.equal(view.cursor, "s.txt");
  // ↓ Space: a split beside it shows up with the top as its folder before terminals() knows it.
  const run = DELTA.argv({ top, file: "sub/t.txt" });
  view.expect({ ctx: view.ctx, tab: "tb1", run, before: new Set(["p1", "p2"]) });
  focus(pane("p3", "tb1", { terminal: "t3", cwd: top, program: program("shell") }), null);
  assert.equal(view.root, sub, "the split, its argv not known yet: expected, held");
  focus(pane("p3", "tb1", { terminal: "t3", cwd: top, program: program("git") }), run);
  view.expect(null);
  focus(pane("p3", "tb1", { terminal: "t3", cwd: top, program: program("git") }));
  assert.equal(view.root, sub, "its argv known: its own rule holds it");
  assert.equal(view.ctx, ctx);
  assert.equal(view.cursor, "s.txt");
});

test("FIL-88: the panel follows the top where it isn't a delta run of its own here", async () => {
  const cases = {
    "a shell that went to the top": (top) => [pane("p2", "tb1", { terminal: "t2", cwd: top }), ["/bin/zsh", "-l"]],
    "delta in a tab, behind Herdr's shell": (top) => [pane("p2", "tb1", { terminal: "t2", cwd: top, program: program("git") }), inShell(DELTA.argv({ top, file: "a.txt" }))],
    "an old launcher tab with git log": (top) => [pane("p2", "tb1", { terminal: "t2", cwd: top, program: program("git") }), inShell(["git", "log"])],
    "hunk started by hand": (top) => [pane("p2", "tb1", { terminal: "t2", cwd: top, program: program("hunk") }), ["hunk", "diff"]],
    "delta for another repo": (top) => [pane("p2", "tb1", { terminal: "t2", cwd: `${top}-other`, program: program("git") }), DELTA.argv({ top: `${top}-other`, file: "a.txt" })],
  };
  for (const [name, make] of Object.entries(cases)) {
    reset();
    const { view, top, focus } = await onSub();
    const [p, argv] = make(top);
    focus(p, argv);
    assert.equal(view.root, p.cwd, name);
  }
});

test("FIL-88: a delta run of its own in another space, or one that came another way than expected, is followed", async () => {
  let { view, top, focus } = await onSub();
  focus(pane("p9", "tb2", { terminal: "t9", cwd: top, program: program("git") }), DELTA.argv({ top, file: "sub/s.txt" }), { space: "s2", tab: "tb2" });
  assert.equal(view.root, top, "another space's tab: not the tab the folder came from");
  reset();
  ({ view, top, focus } = await onSub());
  view.expect({ ctx: view.ctx, tab: "tb1", run: DELTA.argv({ top, file: "sub/t.txt" }), before: new Set(["p1"]) });
  focus(pane("p4", "tb1", { terminal: "t4", cwd: top }), ["git", "log"]);
  assert.equal(view.root, top, "a new pane, but not the run expected");
});

test("FIL-88: a worktree inside the repo: its delta doesn't hold the repo's panel (the other way round: diff's pinned)", async () => {
  const { view, top, focus } = await onSub();
  const wt = join(top, ".claude", "worktrees", "task");
  write(top, { ".claude/worktrees/task/x.txt": "x\n" });
  focus(pane("p2", "tb1", { terminal: "t2", cwd: wt, program: program("git") }), DELTA.argv({ top: wt, file: "x.txt" }));
  assert.equal(view.root, wt);
});

// Herdr for the panel's own worker (main.js's starter): a tab opened shows 300 ms later in the
// repo's top, focused, a split beside a pane 300 ms later, an ended run goes 200 ms later; a
// hunk pane registers its session 500 ms after it showed. Every change is shown to the panel
// (sync), as its timer would.
function world(env, tool) {
  const { view, cx, top, focus, world: w } = env;
  const runs = [], navigated = [], born = new Map();
  let n = 10;
  const later = (ms, fn) => clock.schedule(ms, fn, cx);
  const argvOf = (t) => w.terminals.find((x) => x.address === t)?.argv ?? null;
  const add = (tb, argv) => { const id = `p${++n}`; born.set(id, clock.now); focus(pane(id, tb, { terminal: `t${n}`, cwd: top, program: program(tool === HUNK ? "hunk" : "git") }), argv, { tab: tb }); };
  herdr.onRun(({ name, args }) => {
    runs.push(name);
    if (name === "terminal.open" && args.place === "tab") later(300, () => add("tb9", ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...args.argv]));
    if (name === "pane.split") later(300, () => add(w.panes.find((p) => p.pane === args.pane).tab, args.argv));
    if (name === "pane.focus") { const p = w.panes.find((x) => x.pane === args.pane); focus(p, undefined, { tab: p.tab }); }
    if (name === "terminal.kill") later(200, () => {
      w.panes = w.panes.filter((p) => p.terminal !== args.terminal); w.terminals = w.terminals.filter((t) => t.address !== args.terminal);
      herdr.set({ panes: w.panes, terminals: w.terminals });
      view.sync(cx);
    });
  });
  herdr.onExec((c) => {
    if (c.command !== "hunk") return undefined;
    if (c.args[1] === "navigate") { navigated.push(c.args[4]); return { stdout: "{}" }; }
    const live = w.panes.filter((p) => p.program.key === "hunk" && clock.now - born.get(p.pane) >= 500);
    return { stdout: JSON.stringify({ sessions: live.map((p) => ({ sessionId: `s-${p.pane}`, repoRoot: top })) }) };
  });
  herdr.onHc((c) => (c.args[0] === "get" ? { stdout: JSON.stringify({ foreground: { argv: unwrap(argvOf(c.args[1])) } }) } : undefined));
  view.diffTool = async () => tool;
  clock.useFakeNow();
  const drive = async () => { for (let i = 0; i < 3000 && view.flow.busy; i++) await clock.advance(10); assert.equal(view.flow.busy, false, "the worker is idle"); };
  return { runs, navigated, drive };
}

test("FIL-137: Shift-Space twice (or three times) from a subfolder: the tab the first opens in the repo's top carries the next", async () => {
  for (const [tool, files] of [[HUNK, ["s.txt", "t.txt"]], [DELTA, ["s.txt", "t.txt"]], [HUNK, ["s.txt", "t.txt", "u.txt"]]]) {
    reset();
    const env = await onSub();
    const { view, cx, top, sub } = env;
    const { runs, navigated, drive } = world(env, tool);
    const what = `${tool.id}, ${files.length} requests`;
    view.showDiff(files[0], "tab", cx);
    for (const f of files.slice(1)) {
      await clock.advance(100);
      assert.equal(view.root, sub, `${what}: asked before the first one's tab shows`);
      view.showDiff(f, "tab", cx);
    }
    await drive();
    assert.equal(view.root, top, `${what}: the panel followed the new tab to the top (a new ctx)`);
    assert.equal(runs.filter((r) => r === "terminal.open").length, 1, what);
    const last = `sub/${files.at(-1)}`;
    if (tool === HUNK) assert.deepEqual(navigated, [last], `${what}: the last file told, no other`);
    else {
      assert.ok(runs.includes("pane.split"), `${what}: B's run beside A's`);
      const left = env.world.panes.filter((p) => p.program.key === "git");
      assert.equal(left.length, 1, `${what}: one delta pane`);
      assert.ok(sameRun(env.world.terminals.find((t) => t.address === left[0].terminal).argv, DELTA.argv({ top, file: last })), `${what}: it shows ${last}`);
    }
  }
});

test("FIL-88: through the worker, the panel stays only for the split it expects: in the top, before its argv; a run that throws expects nothing", async () => {
  // Space on s.txt with delta: terminal.open right of p1; the pane shows 300 ms later as `make` says.
  const press = async (make) => {
    reset();
    const env = await onSub();
    const { drive } = world(env, DELTA);
    herdr.onRun(({ name, args }) => {
      if (name === "terminal.open" && args.place === "right") clock.schedule(300, () => { const [p, argv] = make(env.top, args.argv); env.focus(p, argv); }, env.cx);
    });
    env.view.showDiff("s.txt", "right", env.cx);
    await clock.advance(400);
    const root = env.view.root;
    await drive();
    return { ...env, root };
  };
  const shell = (cwd) => pane("p7", "tb1", { terminal: "t7", cwd });
  let e = await press((top) => [shell(top), null]);
  assert.equal(e.root, e.sub, "a pane in the top whose argv isn't known yet: expected, held");
  e = await press((top) => [shell(`${top}-other`), null]);
  assert.equal(e.root, `${e.top}-other`, "a pane elsewhere, its argv not known: followed");
  e = await press((top) => [shell(join(top, ".claude", "worktrees", "task")), null]);
  assert.equal(e.root, join(e.top, ".claude", "worktrees", "task"), "a worktree inside the repo: followed");
  e = await press((top, run) => [pane("p7", "tb1", { terminal: "t7", cwd: top, program: program("git") }), inShell(run)]);
  assert.equal(e.root, e.top, "the very run, but behind Herdr's shell launcher: its argv decides, followed");
  // run() throws: the expectation goes with it.
  reset();
  const env = await onSub();
  const { drive } = world(env, DELTA);
  herdr.onRun(({ name }) => { if (name === "terminal.open") throw new Error("refused"); });
  env.view.showDiff("s.txt", "right", env.cx);
  await drive();
  assert.equal(env.view.expected, null);
});
