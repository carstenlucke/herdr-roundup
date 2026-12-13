// node --test 'tests/*.test.mjs' (Node 22.15 or later).
// roundup-files stays on a subfolder while a delta run of its own has the focus (FIL-88, FIL-127):
// git -C moves that pane's folder to the repo's top, and following it would switch the panel's
// folder (a new ctx: list, cursor, and the keyboard the panel takes back after Space).
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { herdr, reset, mount, space, tab, pane, terminal, program, waitFor } from "./support/harness.mjs";
import { cleanup, write, repo } from "./support/git-repo.mjs";
import { byId } from "../mods/roundup-files/diff.js";

const Files = (await import("../mods/roundup-files/main.js")).default;
const DELTA = byId("delta");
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
