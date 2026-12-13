// node --test 'tests/*.test.mjs' (Node 22.15 or later: it loads the mods' files as ES modules without a package.json).
// roundup-files' diff pane and lazygit: which tool a machine has, which pane is reused, what opens,
// and how a live hunk session is steered.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOLS, FRESH_WAIT, SHOWN_WAIT, PROBE_TRUST, installed, probe, unasked, repoFile, machineOf, runs, inRepo, logicalTop, toolPanes, diffPlan, gitPlan, sessionIds, navigateArgs, steer, sessionsNow,
} from "../mods/roundup-files/diff.js";

const pane = (id, tab, cwd, program, terminal = "t1") => ({ pane: id, tab, cwd, terminal, program: { key: program, name: program } });
const TOP = "/code/atlas";

test("probe: a tool is installed when its --version ends with 0, and not when it can't start", async () => {
  const cache = new Map(), calls = [];
  const exec = (cmd, args, opts) => { calls.push([cmd, args, opts.on]); return cmd === "hunk" ? Promise.resolve({ code: 0 }) : Promise.reject(new Error("not found")); };
  assert.equal(installed(cache, null, "hunk"), undefined, "not asked yet");
  assert.equal(await probe(exec, cache, null, "hunk"), true);
  assert.equal(await probe(exec, cache, null, "lazygit"), false);
  assert.equal(installed(cache, null, "hunk"), true);
  assert.equal(installed(cache, null, "lazygit"), false);
  assert.equal(installed(cache, "vps", "hunk"), undefined, "each machine is asked for itself");
  assert.deepEqual(calls[0], ["hunk", ["--version"], null]);
});

test("probe: a nonzero --version is a miss, two calls at once ask once, a later call asks again", async () => {
  const cache = new Map();
  let n = 0, code = 1;
  const exec = () => { n++; return Promise.resolve({ code }); };
  const [a, b] = await Promise.all([probe(exec, cache, null, "hunk"), probe(exec, cache, null, "hunk")]);
  assert.deepEqual([a, b, n], [false, false, 1]);
  code = 0; // installed meanwhile
  assert.equal(await probe(exec, cache, null, "hunk"), true);
  assert.equal(n, 2);
});

test("probe: a question left without an answer doesn't hold a click, and is asked again after its time", async () => {
  const cache = new Map();
  let n = 0, answer = false;
  const exec = () => { n++; return answer ? Promise.resolve({ code: 0 }) : new Promise(() => {}); }; // stranded: settles never
  assert.equal(unasked(cache, null, "hunk", 1000), true, "never asked");
  const lost = probe(exec, cache, null, "hunk", { now: 1000 });
  assert.equal(unasked(cache, null, "hunk", 1500), false, "asked a moment ago: wait for it");
  assert.equal(probe(exec, cache, null, "hunk", { now: 1500 }), lost, "the same question while it is believed");
  assert.equal(unasked(cache, null, "hunk", 1000 + PROBE_TRUST), true, "no answer in time: ask again");
  answer = true;
  assert.equal(await probe(exec, cache, null, "hunk", { again: true, now: 1600 }), true, "a click asks for itself");
  assert.deepEqual([n, installed(cache, null, "hunk"), unasked(cache, null, "hunk", 1700)], [2, true, false]);
  const c2 = new Map(); answer = false;
  probe(exec, c2, null, "hunk", { now: 0 });
  answer = true;
  assert.equal(await probe(exec, c2, null, "hunk", { now: PROBE_TRUST }), true, "without a click: after its time");
});

test("every tool says what is missing and how to get it", () => {
  for (const t of Object.values(TOOLS)) assert.ok(t.missing && t.how && t.name);
});

test("repoFile: git's prefix and the panel's path, with /", () => {
  assert.equal(repoFile("", "src/a.ts"), "src/a.ts");
  assert.equal(repoFile("packages/web/", "src/a.ts"), "packages/web/src/a.ts");
  assert.equal(repoFile("", "src\\a.ts"), "src/a.ts");
  assert.equal(repoFile(undefined, "a.ts"), "a.ts");
});

test("machineOf, runs and inRepo", () => {
  assert.equal(machineOf("p3"), null);
  assert.equal(machineOf("vps/p3"), "vps");
  assert.equal(runs(pane("p1", "t", TOP, "hunk"), "hunk"), true);
  assert.equal(runs({ pane: "p1", terminal: "t1", program: { key: "program", name: "Hunk" } }, "hunk"), true, "an unlisted program goes by its process name");
  assert.equal(runs(pane("p1", "t", TOP, "shell"), "hunk"), false);
  assert.equal(runs({ pane: "p1", terminal: null, mod: "roundup-preview", program: { key: "hunk" } }, "hunk"), false, "a mod pane runs nothing");
  assert.equal(inRepo(TOP, [TOP]), true);
  assert.equal(inRepo(`${TOP}/`, [TOP]), true, "a pane's folder may end with /");
  assert.equal(inRepo(`${TOP}/src`, [TOP]), true);
  assert.equal(inRepo("/code/atlas-2", [TOP]), false, "a name that only starts the same");
  assert.equal(inRepo(null, [TOP]), false);
  assert.equal(inRepo("/tmp/r", ["/private/tmp/r", "/tmp/r"]), true, "the top as the panel reached it");
});

test("logicalTop: the panel's folder without git's prefix", () => {
  assert.equal(logicalTop("/tmp/r", ""), "/tmp/r");
  assert.equal(logicalTop("/tmp/r/packages/web", "packages/web/"), "/tmp/r");
  assert.equal(logicalTop("/tmp/r/packages/web/", "packages/web/"), "/tmp/r");
  assert.equal(logicalTop("/tmp/r/other", "packages/web/"), null);
});

test("toolPanes: the repo's pane in the shown tab and one in another, on this machine only", () => {
  const panes = [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "hunk"), pane("p3", "b", `${TOP}/src`, "hunk"), pane("p4", "b", "/code/other", "hunk"), pane("vps/p5", "c", TOP, "hunk")];
  assert.deepEqual(toolPanes(panes, { tool: "hunk", tab: "a", on: null, tops: [TOP] }), { here: panes[1], other: panes[2] });
  assert.deepEqual(toolPanes(panes, { tool: "hunk", tab: "c", on: "vps", tops: [TOP] }), { here: panes[4], other: null });
  assert.deepEqual(toolPanes(panes, { tool: "lazygit", tab: "a", on: null, tops: [TOP] }), { here: null, other: null });
});

test("diffPlan right: the tab's diff pane is kept and not focused; without one, a pane opens right of the focused one", () => {
  const base = { place: "right", tab: "a", pane: "p1", on: null, tops: [TOP], top: TOP };
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "hunk")] }), { reuse: "p2", focus: false });
  const opened = diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude"), pane("p3", "b", TOP, "hunk")] });
  assert.deepEqual(opened, { open: ["pane.split", { direction: "right", pane: "p1", argv: ["hunk", "diff", "--watch"] }] }, "a diff pane in another tab doesn't count");
  assert.deepEqual(diffPlan({ ...base, pane: null, panes: [] }).open, ["terminal.open", { argv: ["hunk", "diff", "--watch"], folder: TOP, place: "right" }]);
});

test("diffPlan tab: a diff pane in another tab comes to the front; else a new tab in the repo's top", () => {
  const base = { place: "tab", tab: "a", pane: "p1", on: null, tops: [TOP], top: TOP };
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p2", "a", TOP, "hunk"), pane("p3", "b", TOP, "hunk")] }), { reuse: "p3", focus: true });
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p2", "a", TOP, "hunk")] }), { open: ["terminal.open", { argv: ["hunk", "diff", "--watch"], folder: TOP, place: "tab" }] },
    "the pane beside the agent stays; the tab was asked for");
});

test("gitPlan: lazygit's pane comes to the front wherever it is; else a tab", () => {
  const base = { tab: "a", on: null, tops: [TOP], top: TOP };
  assert.deepEqual(gitPlan({ ...base, panes: [pane("p3", "b", TOP, "lazygit")] }), { reuse: "p3", focus: true });
  assert.deepEqual(gitPlan({ ...base, panes: [pane("p3", "b", "/code/other", "lazygit")] }), { open: ["terminal.open", { argv: ["lazygit"], folder: TOP, place: "tab" }] });
});

const list = (...s) => JSON.stringify({ sessions: s.map(([sessionId, repoRoot]) => ({ sessionId, repoRoot })) });

test("sessionIds: the repo's sessions, and none from anything else hunk prints", () => {
  assert.deepEqual(sessionIds(list(["a", TOP], ["b", "/code/other"], ["c", `${TOP}/`]), [TOP]), ["a", "c"]);
  assert.deepEqual(sessionIds("No session daemon is running.", [TOP]), []);
  assert.deepEqual(sessionIds("{}", [TOP]), []);
  assert.deepEqual(sessionIds(JSON.stringify({ sessions: [null, { repoRoot: TOP }] }), [TOP]), []);
});

test("navigateArgs: the file's first hunk", () => {
  assert.deepEqual(navigateArgs("a", "src/a.ts"), ["session", "navigate", "a", "--file", "src/a.ts", "--hunk", "1", "--json"]);
});

// A fake hunk: `sessions()` is what `session list` answers now, `has(id, file)` whether navigate goes there.
function hunk(sessions, has) {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(args.slice(0, 3).join(" "));
    if (args[1] === "list") return { code: 0, stdout: list(...sessions()) };
    return { code: has(args[2], args[4]) ? 0 : 1, stdout: "" };
  };
  return { exec, calls };
}
const clock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };

test("steer: every session of the repo goes to the file", async () => {
  const h = hunk(() => [["a", TOP], ["b", TOP], ["c", "/code/other"]], () => true);
  assert.equal(await steer({ exec: h.exec, ...clock(), on: null, tops: [TOP], file: "a.ts" }), "shown");
  assert.deepEqual(h.calls, ["session list --json", "session navigate a", "session navigate b"]);
});

test("steer: without a session \"none\", with one that doesn't list the file \"missing\"", async () => {
  assert.equal(await steer({ exec: hunk(() => [], () => true).exec, ...clock(), on: null, tops: [TOP], file: "a.ts" }), "none");
  assert.equal(await steer({ exec: hunk(() => [["a", TOP]], () => false).exec, ...clock(), on: null, tops: [TOP], file: "a.ts" }), "missing");
  const failing = () => Promise.reject(new Error("hunk is gone"));
  assert.equal(await steer({ exec: failing, ...clock(), on: null, tops: [TOP], file: "a.ts" }), "none");
});

test("steer: a pane just opened is waited for, and only its new session is steered", async () => {
  const c = clock();
  const h = hunk(() => (c.now() < 900 ? [["old", TOP]] : [["old", TOP], ["new", TOP]]), () => true);
  assert.equal(await steer({ exec: h.exec, ...c, on: null, tops: [TOP], file: "a.ts", before: new Set(["old"]), wait: FRESH_WAIT }), "shown");
  assert.ok(!h.calls.includes("session navigate old"));
  assert.ok(h.calls.includes("session navigate new"));
});

test("steer: a file the watching session takes in a moment later is shown, one it never lists gives up after the wait", async () => {
  const c = clock();
  const late = hunk(() => [["a", TOP]], () => c.now() >= 600);
  assert.equal(await steer({ exec: late.exec, ...c, on: null, tops: [TOP], file: "new.ts", wait: SHOWN_WAIT }), "shown");
  const c2 = clock();
  assert.equal(await steer({ exec: hunk(() => [["a", TOP]], () => false).exec, ...c2, on: null, tops: [TOP], file: "x.ts", wait: SHOWN_WAIT }), "missing");
  assert.ok(c2.now() >= SHOWN_WAIT && c2.now() < SHOWN_WAIT + 1000);
});

test("sessionsNow: the repo's ids, empty when hunk fails", async () => {
  assert.deepEqual([...await sessionsNow({ exec: hunk(() => [["a", TOP], ["b", "/x"]], () => true).exec, on: null, tops: [TOP] })], ["a"]);
  assert.deepEqual([...await sessionsNow({ exec: () => Promise.reject(new Error("no")), on: null, tops: [TOP] })], []);
});
