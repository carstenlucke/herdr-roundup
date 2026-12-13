// node --test 'tests/*.test.mjs' (Node 22.15 or later: it loads the mods' files as ES modules without a package.json).
// roundup-files' diff pane and lazygit: the tools (diff/registry.js) and which one is chosen, which
// tool a machine has, which pane is reused or replaced, what opens, and how a live hunk session
// is steered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { howTo, RESTART } from "../mods/roundup-files/diff/registry.js";
import {
  TOOLS, AUTO, byId, withRole, choose, FRESH_WAIT, SHOWN_WAIT, PROBE_TRUST, installed, probe, unasked, repoFile, machineOf, shows, argvs, inRepo, logicalTop, toolPanes, diffPlan, gitPlan,
  sessionIds, navigateArgs, steer, sessionsNow, listed, sessionsBefore, program, launched, unwrap, foreground, replaceable, foregroundIn, bounded, pinned,
} from "../mods/roundup-files/diff.js";

// A pane whose terminal is named after it ("p2" → "t-p2"), so argv can be given per pane.
const pane = (id, tab, cwd, program, shell = false) => ({ pane: id, tab, cwd, terminal: `t-${id}`, program: { key: program, name: program, shell } });
const TOP = "/code/atlas";
const NONE = new Map();
const HUNK = byId("hunk"), DELTA = byId("delta"), LAZYGIT = byId("lazygit");
const deltaArgv = (file, untracked) => DELTA.argv({ top: TOP, file, untracked });
// As Herdr's shell launcher wraps a tab's program.
const inShell = (argv) => ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...argv];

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

test("registry: every tool answers the whole interface", () => {
  for (const t of TOOLS) {
    for (const k of ["id", "name", "bin", "missing"]) assert.ok(typeof t[k] === "string" && t[k], `${t.id}.${k}`);
    assert.deepEqual(Object.keys(t.how).sort(), ["macos", "other", "windows"], `${t.id}.how`);
    for (const k of ["macos", "windows", "other"]) assert.ok(typeof t.how[k] === "string" && t.how[k], `${t.id}.how.${k}`);
    assert.ok(t.roles.length && t.roles.every((r) => r === "diff" || r === "git"), `${t.id}.roles`);
    assert.ok(Array.isArray(t.programs) && t.programs.every((x) => x === x.toLowerCase()), `${t.id}.programs`);
    assert.ok(["steer", "argv", null].includes(t.file), `${t.id}.file`);
    assert.equal(typeof t.live, "boolean");
    const run = t.argv({ top: TOP, file: null, untracked: false });
    assert.ok(Array.isArray(run) && run.length && run.every((a) => typeof a === "string"), `${t.id}.argv`);
    assert.equal(t.mine(run), true, `${t.id} knows the run it starts`);
    assert.equal(t.mine(inShell(run)), true, `${t.id} knows it in a tab's shell`);
    assert.equal(t.mine(["zsh", "-li"]), false);
    assert.equal(typeof t.steer === "function", t.file === "steer", `${t.id}: steer goes with file "steer"`);
  }
  assert.equal(new Set(TOOLS.map((t) => t.id)).size, TOOLS.length);
  assert.deepEqual(TOOLS.filter((t) => TOOLS.some((o) => o !== t && o.mine(t.argv({ top: TOP })))).map((t) => t.id), [], "no tool takes another's run for its own");
  assert.deepEqual(withRole("git").map((t) => t.id), ["lazygit"]);
});

test("howTo: how to get a tool, by this computer's system; Linux, WSL and another machine (null) are told where to look", () => {
  const says = (system) => Object.fromEntries(TOOLS.map((t) => [t.id, howTo(t, system)]));
  assert.deepEqual(says("macos"), {
    hunk: "npm i -g hunkdiff, brew install hunk, or see hunk.dev",
    delta: "brew install git-delta, or see dandavison.github.io/delta",
    lazygit: "brew install lazygit, or see github.com/jesseduffield/lazygit",
  });
  assert.deepEqual(says("windows"), {
    hunk: `npm i -g hunkdiff, or see hunk.dev. ${RESTART}`,
    delta: `winget install --id dandavison.delta -e, or see dandavison.github.io/delta. ${RESTART}`,
    lazygit: `winget install --id JesseDuffield.lazygit -e, or see github.com/jesseduffield/lazygit. ${RESTART}`,
  });
  const other = { hunk: "npm i -g hunkdiff, or see hunk.dev", delta: "See dandavison.github.io/delta", lazygit: "See github.com/jesseduffield/lazygit" };
  for (const system of ["wsl", "linux", null, undefined]) assert.deepEqual(says(system), other, String(system));
  assert.ok(TOOLS.every((t) => !/brew/.test(howTo(t, "windows")) && !/brew/.test(howTo(t, "linux"))), "brew only on macOS");
  assert.ok(TOOLS.every((t) => t.missing === `${t.name} isn't available here`), "not \"installed\": hunk on Windows ARM64 is, and doesn't start");
});

test("registry: the layout's Diff tool offers Automatic and every diff tool, in Automatic's order", () => {
  const opt = JSON.parse(readFileSync(new URL("../layouts/Herdr-Roundup.json", import.meta.url), "utf8")).options.diff_tool;
  assert.equal(opt.kind, "choice");
  assert.equal(opt.default, AUTO);
  assert.deepEqual(opt.choices.map((c) => c.value), [AUTO, ...withRole("diff").map((t) => t.id)]);
  assert.deepEqual(opt.choices.slice(1).map((c) => c.label), withRole("diff").map((t) => t.name));
  assert.ok(opt.choices.length <= 6, "Herdr takes six choices at most");
  for (const t of withRole("diff")) assert.ok(opt.description.includes(t.name));
});

test("choose: the chosen tool where the machine has it, else the first it has, and Automatic the first", () => {
  const has = (...ids) => (t) => ids.includes(t.id);
  assert.equal(choose(AUTO, has("hunk", "delta", "lazygit")).tool, HUNK);
  assert.equal(choose(AUTO, has("delta", "lazygit")).tool, DELTA);
  assert.equal(choose(undefined, has("lazygit")).tool, LAZYGIT, "no option (Herdr before 0.1.19) is Automatic");
  assert.deepEqual(choose("delta", has("hunk", "delta")), { tool: DELTA, want: DELTA, instead: null });
  assert.deepEqual(choose("delta", has("hunk", "lazygit")), { tool: HUNK, want: DELTA, instead: DELTA }, "another stands in, and the caller can say so");
  assert.deepEqual(choose("delta", has()), { tool: null, want: DELTA, instead: null });
  assert.deepEqual(choose("nope", has("lazygit")), { tool: LAZYGIT, want: null, instead: null }, "an outdated value is Automatic");
  assert.equal(choose(AUTO, () => undefined).tool, null, "not asked yet: none is known to be there");
});

test("delta: one git call per file, delta as pager.diff and the diff as an alias of this run, paths from the repo's top", () => {
  const head = ["git", "--literal-pathspecs", "-C", TOP, "-c", "pager.diff=delta --paging=always --pager=less\\ -R\\ -+F\\ -+X", "-c"];
  const all = deltaArgv(null), one = deltaArgv("src/a*.ts", false), fresh = deltaArgv("new.txt", true);
  assert.deepEqual(all.slice(0, 7), head);
  assert.deepEqual(all.slice(8), ["roundup-diff"]);
  assert.deepEqual(one.slice(8), ["roundup-diff", "src/a*.ts"]);
  assert.equal(one[7], all[7], "a file and all of them: the same diff");
  assert.match(all[7], /^alias\.roundup-diff=!unset GIT_PAGER; /, "GIT_PAGER would beat pager.diff");
  assert.match(all[7], /rev-parse -q --verify HEAD\) \|\| \{ test \$\? = 1 \|\| exit 1; /, "without a commit the empty tree; a fatal error stays one");
  assert.match(all[7], /exec git diff \$b --$/);
  assert.match(fresh[7], /^alias\.roundup-diff=!unset GIT_PAGER; exec git diff --no-index -- \/dev\/null$/);
  assert.ok(!all.some((a) => a.startsWith("core.pager")), "core.pager loses to the person's pager.diff");
  assert.equal(DELTA.mine(["git", "diff", "HEAD"]), false, "a git diff of someone's own");
  assert.equal(DELTA.mine([...all.slice(0, 7), "alias.roundup-diff=!sh", "roundup-diff"]), false, "another alias of that name");
});

test("no fixed part of a tool's run holds a \": PowerShell (a tab's program on Windows) doesn't guard one; a file's name goes through as it is", () => {
  const tops = [TOP, "/code/my repo", "C:\\code\\atlas"];
  for (const t of TOOLS) for (const top of tops) {
    for (const ask of [{}, { file: "src/a.ts" }, { file: "new.txt", untracked: true }]) {
      const run = t.argv({ top, file: null, untracked: false, ...ask });
      const fixed = run.filter((a) => a !== top && a !== ask.file);
      assert.deepEqual(fixed.filter((a) => a.includes('"')), [], `${t.id} ${JSON.stringify(ask)}`);
    }
  }
  const odd = 'say "hi".txt';
  assert.equal(deltaArgv(odd).at(-1), odd, "a name with \" (allowed on Unix) as it is");
  assert.equal(deltaArgv(odd, true).at(-1), odd);
  assert.equal(DELTA.mine(deltaArgv(odd)), true);
});

test("launch: the program at its place, behind Herdr's shell launcher only in its exact form", () => {
  assert.equal(program(["/opt/homebrew/bin/hunk", "diff", "--watch"]), "hunk");
  assert.equal(program(["C:\\tools\\lazygit.EXE"]), "lazygit");
  assert.equal(program(inShell(["lazygit"])), "lazygit");
  assert.equal(program(["bash", "-c", "exec \"$@\"", "x", "hunk"]), "bash", "another shell's -c is no launcher");
  assert.equal(program([]), "");
  assert.equal(launched(inShell(["hunk"])), true);
  assert.equal(launched(["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/bash", "hunk"]), false, "the shell names itself");
  assert.deepEqual(unwrap(inShell(["git", "log"])), ["git", "log"]);
  assert.deepEqual(foreground(JSON.stringify({ foreground: { argv: ["git", "log"], pid: 7 } })), ["git", "log"]);
  assert.equal(foreground(JSON.stringify({ foreground: { argv: [] } })), null, "pi's foreground had no arguments: no answer");
  assert.equal(foreground("not json"), null);
  assert.deepEqual(foregroundIn({ code: 0, stdout: JSON.stringify({ foreground: { argv: ["vim"] } }) }), ["vim"]);
  assert.equal(foregroundIn({ code: 1, stdout: "" }), null);
});

test("launch: Herdr's launcher in each of its local forms (window.rs, programs.rs), each exactly; PowerShell, another machine's and an unknown shell's left out", () => {
  const POSIX_L = '"$@"; exec "$0" -li', POSIX_I = '"$@"; exec "$0" -i';
  const FISH_L = "command $argv[2..]; exec $argv[1] -li", FISH_I = "command $argv[2..]; exec $argv[1] -i";
  const forms = [
    ["/bin/zsh", "-lic", POSIX_L], // macOS (live)
    ["/usr/bin/bash", "-ic", POSIX_I], // Linux
    ["/opt/homebrew/bin/fish", "-lic", FISH_L], // macOS with fish
    ["/usr/bin/fish", "-ic", FISH_I], // Linux with fish
    ["/bin/sh", "-ic", POSIX_I], ["dash", "-lic", POSIX_L], ["/bin/ksh", "-ic", POSIX_I],
  ];
  for (const [sh, flag, script] of forms) {
    const argv = [sh, flag, script, sh, "vi", "x"];
    assert.equal(launched(argv), true, `${sh} ${flag}`);
    assert.deepEqual(unwrap(argv), ["vi", "x"]);
    assert.equal(program(argv), "vi");
    assert.equal(DELTA.mine([sh, flag, script, sh, ...deltaArgv("a.ts")]), true, `${sh} ${flag}: delta's run`);
    assert.equal(launched([sh, flag, script, sh]), false, "no program after it");
  }
  const no = {
    "-lic with the -i script": ["/bin/zsh", "-lic", POSIX_I, "/bin/zsh", "hunk"],
    "-ic with the -li script": ["/usr/bin/bash", "-ic", POSIX_L, "/usr/bin/bash", "hunk"],
    "fish's script in zsh": ["/bin/zsh", "-lic", FISH_L, "/bin/zsh", "hunk"],
    "the POSIX script in fish": ["/usr/bin/fish", "-ic", POSIX_I, "/usr/bin/fish", "hunk"],
    "the shell names another": ["/usr/bin/fish", "-ic", FISH_I, "/bin/fish", "hunk"],
    "-c alone": ["/bin/bash", "-c", POSIX_I, "/bin/bash", "hunk"],
    "bash -c with a script of its own": ["bash", "-c", "exec \"$@\"", "x", "hunk"],
    "a shell Herdr doesn't wrap so": ["/usr/bin/nu", "-ic", POSIX_I, "/usr/bin/nu", "hunk"],
    "PowerShell (Windows)": ["C:\\Program Files\\PowerShell\\7\\pwsh.exe", "-NoExit", "-Command", "& 'hunk' 'diff' '--watch'"],
    "Windows PowerShell for another machine": ["powershell.exe", "-NoLogo", "-NoExit", "-Command", "& 'hunk'"],
    "another machine's sh -c": ["sh", "-c", 'shell=${SHELL:-/bin/sh}\ncase "${shell##*/}" in …', "sh", "hunk", "diff", "--watch"],
    "an unknown shell's fallback": ["/bin/sh", "-c", "PATH='/usr/bin' \"$@\"; exec \"$0\" -i", "/usr/bin/nu", "hunk"],
  };
  for (const [why, argv] of Object.entries(no)) {
    assert.equal(launched(argv), false, why);
    assert.equal(HUNK.mine(argv), false, `${why}: no hunk`);
  }
});

test("mine: a tool's name as an argument is not the tool (nvim hunk, less lazygit, a delta file named lazygit)", () => {
  assert.equal(HUNK.mine(["nvim", "hunk"]), false);
  assert.equal(HUNK.mine(inShell(["nvim", "hunk"])), false);
  assert.equal(LAZYGIT.mine(["less", "lazygit"]), false);
  assert.equal(LAZYGIT.mine(deltaArgv("lazygit")), false);
  assert.equal(HUNK.mine(deltaArgv("hunk")), false);
  assert.equal(HUNK.mine(["/opt/homebrew/bin/hunk", "diff", "--watch"]), true);
  assert.equal(DELTA.mine(["git", "-c", DELTA.argv({ top: TOP })[5], "log"]), false, "delta's pager in another place");
  assert.equal(DELTA.mine(["vim", ...deltaArgv("a.ts")]), false);
});

test("shows: a tab whose shell runs something else after the tool ended is not the tool's", () => {
  assert.equal(shows(pane("p1", "t", TOP, "vim"), inShell(deltaArgv("a.ts")), DELTA), false, "vim typed in delta's tab after q");
  assert.equal(shows(pane("p1", "t", TOP, "less"), inShell(deltaArgv("a.ts")), DELTA), false);
  assert.equal(shows(pane("p1", "t", TOP, "git"), inShell(deltaArgv("a.ts")), DELTA), true, "git runs there: kept, but not ended without a proof");
  assert.equal(shows(pane("p1", "t", TOP, "vim"), inShell(["lazygit"]), LAZYGIT), false);
  assert.equal(shows(pane("p1", "t", TOP, "vim"), inShell(["nvim", "hunk"]), HUNK), false);
  assert.equal(shows(pane("p1", "t", TOP, "git"), deltaArgv("a.ts"), DELTA), true, "a split ends with its program: its argv says enough");
});

test("replaceable: a pane started directly is; one behind a tab's shell only while its own call is in front", async () => {
  const old = pane("p2", "a", TOP, "git");
  let asked = 0;
  const fg = (argv) => async () => { asked++; return argv; };
  assert.equal(await replaceable(old, deltaArgv("a.ts"), DELTA, fg(null)), true);
  assert.equal(asked, 0, "not asked: the split ended with its program");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(deltaArgv("a.ts"))), true, "its own git call in front");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(["git", "log"])), false, "git log typed there after q");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(deltaArgv("b.ts"))), false, "another Roundup call typed there: not the start");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(DELTA.argv({ top: "/code/other", file: "a.ts" }))), false, "another -C");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(["/usr/bin/git", ...deltaArgv("a.ts").slice(1)])), true, "git by its path");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(["vim", "hunk"])), false);
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(null)), false, "no answer (hc's time ran out, no field): not ended");
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, () => Promise.reject(new Error("gone"))), false);
  assert.equal(await replaceable(old, inShell(deltaArgv("a.ts")), DELTA, fg(inShell(deltaArgv("a.ts")))), false, "the shell itself in front");
  assert.equal(await replaceable(old, ["git", "diff"], DELTA, fg(null)), false, "someone's own git diff");
  assert.equal(await replaceable({ ...old, terminal: null }, deltaArgv("a.ts"), DELTA, fg(null)), false);
});

test("bounded: an answer in time, else the fallback once the timer fires; the timer is cancelled", async () => {
  const timers = [];
  const after = (ms, fn) => { const t = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } }; timers.push(t); return t; };
  assert.equal(await bounded(Promise.resolve(5), 100, after), 5);
  assert.equal(timers[0].cancelled, true);
  const never = new Promise(() => {});
  const p = bounded(never, 100, after, "late");
  timers[1].fn();
  assert.equal(await p, "late");
  assert.equal(await bounded(Promise.reject(new Error("x")), 100, after), null);
  assert.equal(await bounded(Promise.resolve(1), 100, () => { throw new Error("cx closed"); }), null, "no timer: no answer");
});

test("repoFile: git's prefix and the panel's path, with /", () => {
  assert.equal(repoFile("", "src/a.ts"), "src/a.ts");
  assert.equal(repoFile("packages/web/", "src/a.ts"), "packages/web/src/a.ts");
  assert.equal(repoFile("", "src\\a.ts"), "src/a.ts");
  assert.equal(repoFile(undefined, "a.ts"), "a.ts");
});

test("machineOf, shows and inRepo", () => {
  assert.equal(machineOf("p3"), null);
  assert.equal(machineOf("vps/p3"), "vps");
  assert.equal(shows(pane("p1", "t", TOP, "hunk"), undefined, HUNK), true);
  assert.equal(shows({ pane: "p1", terminal: "t1", program: { key: "program", name: "Hunk" } }, undefined, HUNK), true, "an unlisted program goes by its process name");
  assert.equal(shows(pane("p1", "t", TOP, "shell", true), ["zsh"], HUNK), false);
  assert.equal(shows({ pane: "p1", terminal: null, mod: "roundup-preview", program: { key: "hunk" } }, undefined, HUNK), false, "a mod pane runs nothing");
  assert.equal(shows(pane("p1", "t", TOP, "git"), deltaArgv("a.ts"), DELTA), true, "delta runs as git: its pane goes by how it was started");
  assert.equal(shows(pane("p1", "t", TOP, "git"), inShell(deltaArgv(null)), DELTA), true, "in a tab, behind Herdr's shell");
  assert.equal(shows(pane("p1", "t", TOP, "zsh", true), inShell(deltaArgv(null)), DELTA), false, "the tab's shell, left after delta ended");
  assert.equal(shows(pane("p1", "t", TOP, "git"), ["git", "log"], DELTA), false);
  assert.deepEqual([...argvs([{ address: "t1", argv: ["hunk"] }, { address: "vps/t2", argv: ["zsh"] }])], [["t1", ["hunk"]], ["vps/t2", ["zsh"]]]);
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

test("toolPanes with delta: a run for a worktree inside the repo is another repo's, kept and not replaced", () => {
  const WT = `${TOP}/.claude/worktrees/task`;
  const agent = pane("p1", "a", TOP, "claude"), theirs = pane("p2", "a", WT, "git"), ours = pane("p3", "a", TOP, "git");
  const argv = new Map([["t-p2", DELTA.argv({ top: WT, file: "a.ts" })], ["t-p3", deltaArgv("a.ts")]]);
  const base = { tool: DELTA, argv, place: "right", tab: "a", on: null, tops: [TOP], top: TOP, root: TOP, file: "b.ts" };
  assert.deepEqual(diffPlan({ ...base, panes: [agent, theirs] }).open, ["terminal.open", { argv: deltaArgv("b.ts"), folder: TOP, place: "right" }], "the worktree's diff stays; one of the repo's own opens");
  assert.equal(diffPlan({ ...base, panes: [agent, theirs, ours] }).replace, ours, "the repo's own, exactly its top");
  assert.equal(diffPlan({ ...base, tops: [WT], top: WT, panes: [agent, theirs, ours] }).replace, theirs, "and from the worktree, the other way round");
  assert.equal(diffPlan({ ...base, tops: [`${TOP}/`], panes: [agent, ours] }).replace, ours, "a top written with / is the same");
  assert.equal(DELTA.topOf(inShell(deltaArgv(null))), TOP);
  assert.equal(DELTA.topOf(["git", "log"]), null);
});

test("pinned: a delta run of Roundup's own for exactly this top, started directly, holds the panel; nothing else does", () => {
  const WT = `${TOP}/.claude/worktrees/task`;
  assert.equal(pinned(deltaArgv("src/a.ts"), [TOP], TOOLS), true);
  assert.equal(pinned(deltaArgv(null), ["/elsewhere", `${TOP}/`], TOOLS), true, "the top as the panel reached it, with /");
  assert.equal(pinned(inShell(deltaArgv("a.ts")), [TOP], TOOLS), false, "a tab's run: anything may run there later");
  assert.equal(pinned(DELTA.argv({ top: WT, file: "a.ts" }), [TOP], TOOLS), false, "a worktree's run seen from the repo");
  assert.equal(pinned(deltaArgv("a.ts"), [WT], TOOLS), false, "the repo's run seen from a worktree");
  assert.equal(pinned(["hunk", "diff", "--watch"], [TOP], TOOLS), false, "hunk stays in its folder");
  assert.equal(pinned(["git", "-C", TOP, "log"], [TOP], TOOLS), false, "someone's own git -C");
  assert.equal(pinned(undefined, [TOP], TOOLS), false);
});

test("toolPanes: the repo's pane in the shown tab and one in another, on this machine only", () => {
  const panes = [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "hunk"), pane("p3", "b", `${TOP}/src`, "hunk"), pane("p4", "b", "/code/other", "hunk"), pane("vps/p5", "c", TOP, "hunk")];
  assert.deepEqual(toolPanes(panes, NONE, { tool: HUNK, tab: "a", on: null, tops: [TOP] }), { here: panes[1], other: panes[2] });
  assert.deepEqual(toolPanes(panes, NONE, { tool: HUNK, tab: "c", on: "vps", tops: [TOP] }), { here: panes[4], other: null });
  assert.deepEqual(toolPanes(panes, NONE, { tool: LAZYGIT, tab: "a", on: null, tops: [TOP] }), { here: null, other: null });
});

test("diffPlan right: the tab's diff pane is kept and not focused; without one, a pane opens right of the focused one in the panel's folder", () => {
  const base = { tool: HUNK, argv: NONE, place: "right", tab: "a", on: null, tops: [TOP], top: TOP, root: `${TOP}/src` };
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "hunk")] }), { reuse: "p2", focus: false });
  assert.deepEqual(diffPlan({ ...base, file: "src/a.ts", panes: [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "hunk")] }), { reuse: "p2", focus: false }, "the file is told afterwards, not run");
  const opened = diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude"), pane("p3", "b", TOP, "hunk")] });
  assert.deepEqual(opened, { open: ["terminal.open", { argv: ["hunk", "diff", "--watch"], folder: `${TOP}/src`, place: "right" }] }, "a diff pane in another tab doesn't count");
  assert.equal(opened.open[1].folder, base.root, "the panel's folder: from a mod pane a split would start in the space's, and the panel would leave src for the top");
  assert.equal(diffPlan({ ...base, root: undefined, panes: [] }).open[1].folder, TOP, "without the panel's folder: the top");
});

test("diffPlan tab: a diff pane in another tab comes to the front; else a new tab in the repo's top", () => {
  const base = { tool: HUNK, argv: NONE, place: "tab", tab: "a", on: null, tops: [TOP], top: TOP, root: `${TOP}/src` };
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p2", "a", TOP, "hunk"), pane("p3", "b", TOP, "hunk")] }), { reuse: "p3", focus: true });
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p2", "a", TOP, "hunk")] }), { open: ["terminal.open", { argv: ["hunk", "diff", "--watch"], folder: TOP, place: "tab" }] },
    "the pane beside the agent stays; the tab was asked for");
});

test("diffPlan with a tool that runs per file (delta): the pane showing the last file is replaced where it is", () => {
  const agent = pane("p1", "a", TOP, "claude"), old = pane("p2", "a", TOP, "git"), far = pane("p3", "b", TOP, "git");
  const argv = new Map([["t-p2", deltaArgv("a.ts")], ["t-p3", inShell(deltaArgv(null))]]);
  const base = { tool: DELTA, argv, place: "right", tab: "a", on: null, tops: [TOP], top: TOP, root: TOP, file: "src/b.ts" };
  assert.deepEqual(diffPlan({ ...base, panes: [agent, old] }), { replace: old, focus: false, open: ["pane.split", { direction: "right", pane: "p2", argv: deltaArgv("src/b.ts") }] });
  assert.deepEqual(diffPlan({ ...base, panes: [agent] }).open, ["terminal.open", { argv: deltaArgv("src/b.ts"), folder: TOP, place: "right" }], "the first one opens beside the focused pane");
  assert.deepEqual(diffPlan({ ...base, untracked: true, panes: [agent] }).open[1].argv, deltaArgv("src/b.ts", true));
  assert.deepEqual(diffPlan({ ...base, file: null, panes: [agent, old] }).open[1].argv, deltaArgv(null), "the whole repo replaces a file's run too");
  assert.deepEqual(diffPlan({ ...base, place: "tab", panes: [agent, old, far] }), { replace: far, focus: true, open: ["pane.split", { direction: "right", pane: "p3", argv: deltaArgv("src/b.ts") }] });
  assert.deepEqual(diffPlan({ ...base, place: "tab", panes: [agent, old] }), { open: ["terminal.open", { argv: deltaArgv("src/b.ts"), folder: TOP, place: "tab" }] });
});

test("diffPlan with a tool that takes no file (lazygit): its pane opens or stays, whatever file was asked for", () => {
  const base = { tool: LAZYGIT, argv: NONE, place: "right", tab: "a", on: null, tops: [TOP], top: TOP, root: TOP, file: "src/b.ts" };
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude")] }), { open: ["terminal.open", { argv: ["lazygit"], folder: TOP, place: "right" }] });
  assert.deepEqual(diffPlan({ ...base, panes: [pane("p1", "a", TOP, "claude"), pane("p2", "a", TOP, "lazygit")] }), { reuse: "p2", focus: false });
});

test("diffPlan skip: a pane that may not be replaced is planned as if it weren't there", () => {
  const agent = pane("p1", "a", TOP, "claude"), old = pane("p2", "a", TOP, "git"), far = pane("p3", "b", TOP, "git");
  const argv = new Map([["t-p2", deltaArgv("a.ts")], ["t-p3", inShell(deltaArgv(null))]]);
  const base = { tool: DELTA, argv, place: "right", tab: "a", on: null, tops: [TOP], top: TOP, root: TOP, file: "src/b.ts" };
  assert.deepEqual(diffPlan({ ...base, place: "tab", panes: [agent, old, far], skip: new Set(["p3"]) }), { open: ["terminal.open", { argv: deltaArgv("src/b.ts"), folder: TOP, place: "tab" }] });
  assert.deepEqual(diffPlan({ ...base, panes: [agent, old], skip: new Set(["p2"]) }).open, ["terminal.open", { argv: deltaArgv("src/b.ts"), folder: TOP, place: "right" }]);
});

test("gitPlan: lazygit's pane comes to the front wherever it is; else a tab", () => {
  const base = { tool: LAZYGIT, argv: NONE, tab: "a", on: null, tops: [TOP], top: TOP };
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

test("steer: a request overtaken stops before it tells; without a file it waits for a session only", async () => {
  const c = clock();
  const h = hunk(() => [["a", TOP]], () => true);
  assert.equal(await steer({ exec: h.exec, ...c, on: null, tops: [TOP], file: "a.ts", stop: () => true }), "stopped");
  assert.deepEqual(h.calls, [], "nothing asked");
  let n = 0;
  const late = hunk(() => [["a", TOP]], () => true);
  assert.equal(await steer({ exec: async (...x) => { n++; return late.exec(...x); }, ...c, on: null, tops: [TOP], file: "a.ts", stop: () => n >= 1 }), "stopped", "overtaken while it listed: not told");
  assert.ok(!late.calls.some((x) => x.startsWith("session navigate")));
  const c2 = clock();
  const fresh = hunk(() => (c2.now() < 900 ? [["old", TOP]] : [["old", TOP], ["new", TOP]]), () => true);
  assert.equal(await steer({ exec: fresh.exec, ...c2, on: null, tops: [TOP], file: null, before: new Set(["old"]), wait: FRESH_WAIT }), "shown");
  assert.ok(c2.now() >= 900 && !fresh.calls.some((x) => x.startsWith("session navigate")), "waited for the new session, told nothing");
});

test("sessionsNow: the repo's ids; an empty list or no daemon is empty, no answer is not known; sessionsBefore asks again only after an error", async () => {
  assert.deepEqual([...await sessionsNow({ exec: hunk(() => [["a", TOP], ["b", "/x"]], () => true).exec, on: null, tops: [TOP] })], ["a"]);
  assert.equal(await sessionsNow({ exec: () => Promise.reject(new Error("no")), on: null, tops: [TOP] }), null);
  assert.deepEqual([...listed({ code: 0, stdout: '{"sessions": []}' }, [TOP])], [], "hunk 0.25.0 without a daemon (live)");
  assert.deepEqual([...listed({ code: 0, stdout: "No session daemon is running." }, [TOP])], []);
  assert.equal(listed({ code: null, stdout: "" }, [TOP]), null, "an exec that never answered (boundedExec)");
  assert.equal(listed({ code: 1, stdout: "" }, [TOP]), null);
  assert.equal(listed({ code: 0, stdout: "{}" }, [TOP]), null, "not the list");
  let n = 0;
  const flaky = async (...x) => (++n < 3 ? { code: 1, stdout: "" } : hunk(() => [["a", TOP]], () => true).exec(...x));
  assert.deepEqual([...await sessionsBefore({ exec: flaky, ...clock(), on: null, tops: [TOP] })], ["a"], "asked again");
  let tries = 0;
  assert.equal(await sessionsBefore({ exec: async () => { tries++; return { code: 1 }; }, ...clock(), on: null, tops: [TOP] }), null, "three times, then not known");
  assert.equal(tries, 3);
  for (const [why, exec] of [["rejected", async () => { tries++; throw new Error("no"); }], ["no answer in time", async () => { tries++; return { code: null, stdout: "" }; }], ["code 0, not the list", async () => { tries++; return { code: 0, stdout: "{}" }; }]]) {
    tries = 0;
    assert.equal(await sessionsBefore({ exec, ...clock(), on: null, tops: [TOP] }), null, why);
    assert.equal(tries, 1, `${why}: not asked again`);
  }
  tries = 0;
  let stopped = false;
  const c = clock();
  assert.equal(await sessionsBefore({ exec: async () => { tries++; return { code: 1 }; }, now: c.now, sleep: async (ms) => { await c.sleep(ms); stopped = true; }, stop: () => stopped, on: null, tops: [TOP] }), null);
  assert.equal(tries, 1, "overtaken during the pause: not asked again");
});

test("hunk as a tool: its mark is the sessions before the pane opens, and steer tells only the new one", async () => {
  const c = clock();
  const h = hunk(() => (c.now() < 600 ? [["old", TOP]] : [["old", TOP], ["new", TOP]]), () => true);
  const io = { exec: h.exec, sleep: c.sleep, now: c.now, on: null, tops: [TOP] };
  const mark = await HUNK.mark(io);
  assert.deepEqual([...mark], ["old"]);
  assert.equal(await HUNK.steer(io, { file: "a.ts", mark, wait: FRESH_WAIT }), "shown");
  assert.ok(!h.calls.includes("session navigate old"));
  assert.equal(await HUNK.steer(io, { file: "a.ts", mark: null, wait: SHOWN_WAIT }), "shown", "a pane that was there: every session of the repo");
  assert.ok(h.calls.includes("session navigate old"));
});
