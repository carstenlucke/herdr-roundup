// node --test 'tests/*.test.mjs' (Node 22.15 or later).
// roundup-files' toasts about a review tool the machine lacks (FIL-142): how to get it, by this
// computer's system or for another machine, the same on all three ways (no diff tool, another
// standing in for the chosen one, no git client).
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { herdr, reset, mount, space, tab, pane, terminal, waitFor } from "./support/harness.mjs";
import { cleanup, repo } from "./support/git-repo.mjs";
import { byId } from "../mods/roundup-files/diff.js";
import { RESTART } from "../mods/roundup-files/diff/registry.js";

const Files = (await import("../mods/roundup-files/main.js")).default;

beforeEach(reset);
after(cleanup);

const toasts = () => herdr.calls("notify").map(([n]) => n);
const SYSTEMS = {
  macos: { platform: "macos", wsl: undefined, on: null },
  windows: { platform: "windows", wsl: undefined, on: null },
  wsl: { platform: "windows", wsl: "Ubuntu", on: null },
  linux: { platform: "linux", wsl: undefined, on: null },
  "another machine": { platform: "macos", wsl: undefined, on: "vps" },
};
// What each system's toast says for delta and lazygit: brew on macOS only, winget and a restart
// on Windows, where to look elsewhere.
const DELTA_HOW = {
  macos: "brew install git-delta, or see dandavison.github.io/delta",
  windows: `winget install --id dandavison.delta -e, or see dandavison.github.io/delta. ${RESTART}`,
  wsl: "See dandavison.github.io/delta", linux: "See dandavison.github.io/delta", "another machine": "See dandavison.github.io/delta",
};
const LAZYGIT_HOW = {
  macos: "brew install lazygit, or see github.com/jesseduffield/lazygit",
  windows: `winget install --id JesseDuffield.lazygit -e, or see github.com/jesseduffield/lazygit. ${RESTART}`,
  wsl: "See github.com/jesseduffield/lazygit", linux: "See github.com/jesseduffield/lazygit", "another machine": "See github.com/jesseduffield/lazygit",
};
const HUNK_HOW = { macos: "npm i -g hunkdiff, brew install hunk, or see hunk.dev", windows: `npm i -g hunkdiff, or see hunk.dev. ${RESTART}` };

// The panel on a repo, on `system`; `has`: the tools whose --version ends with 0 there.
async function panel(system, has) {
  const s = SYSTEMS[system];
  const top = repo({ "a.txt": "a\n" });
  herdr.set({
    spaces: [space("s1", [tab("tb1", { active: true })], { active: true, folder: top })],
    panes: [pane("p1", "tb1", { terminal: "t1", cwd: top })], terminals: [terminal("t1", { argv: ["/bin/zsh", "-l"] })],
    focused: { space: "s1", tab: "tb1", pane: "p1", terminal: "t1", cwd: null },
  });
  herdr.onExec((c) => (c.args?.[0] === "--version" ? { code: has.includes(c.command) ? 0 : 1, stdout: "", stderr: "" } : undefined));
  const { view, cx } = mount(Files, { props: {} });
  view.sync(cx);
  await waitFor(() => !view.loading && view.inRepo(), 4000, "git read");
  // The system only now: the stub's git runs on this Mac, which the panel reads as macOS.
  herdr.set({ window: { ...herdr.stub.window, platform: s.platform }, settings: { ...herdr.stub.settings, wsl: s.wsl } });
  view.on = s.on; // the tools are asked for on this machine (the panel's folder there is the same)
  herdr.clear();
  return { view, cx };
}

test("FIL-142: no diff tool, the chosen one missing, no git client: each toast says how to get it on this system", async () => {
  for (const system of Object.keys(SYSTEMS)) {
    reset();
    const { view, cx } = await panel(system, []);
    assert.equal(await view.diffTool(), null);
    const none = toasts().at(-1);
    assert.equal(none.title, "No diff tool is available here", system);
    assert.equal(none.body, `hunk, delta, lazygit. hunk: ${HUNK_HOW[system] ?? "npm i -g hunkdiff, or see hunk.dev"}`, system);
    herdr.clear();
    view.diffChoice = () => "delta";
    assert.equal(await view.diffTool(), null);
    assert.deepEqual(toasts().map((n) => [n.title, n.body]), [["delta isn't available here", DELTA_HOW[system]]], system);
    herdr.clear();
    view.openGit(cx);
    await waitFor(() => toasts().length, 4000, `${system}: lazygit's toast`);
    assert.deepEqual(toasts().map((n) => [n.title, n.body]), [["lazygit isn't available here", LAZYGIT_HOW[system]]], system);
  }
});

test("FIL-142: another tool standing in for the chosen one says how to get the chosen one on this system", async () => {
  // Said once per machine while Herdr runs: here this computer (as Windows) and another one.
  for (const system of ["windows", "another machine"]) {
    reset();
    const { view } = await panel(system, ["hunk"]);
    view.diffChoice = () => "delta";
    assert.equal(await view.diffTool(), byId("hunk"));
    const n = toasts().find((x) => x.title === "delta isn't available here");
    assert.equal(n?.body, `Showing the diff in hunk. ${DELTA_HOW[system]}`, system);
  }
});
