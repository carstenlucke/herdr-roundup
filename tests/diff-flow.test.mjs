// node --test 'tests/*.test.mjs' (Node 22.15 or later).
// roundup-files' diff worker (diff/flow.js) against a stand-in for Herdr with a clock of its own:
// panes that show up late or never, runs that end late, hunk sessions that register late, an exec
// that never answers, and requests that come while another one runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, program, unwrap } from "../mods/roundup-files/diff.js";
import { worker, boundedExec, sameRun, opened, SHOW_MS, PROVE_MAX } from "../mods/roundup-files/diff/flow.js";

const TOP = "/code/atlas";
const HUNK = byId("hunk"), DELTA = byId("delta"), LAZYGIT = byId("lazygit");
const inShell = (argv) => ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...argv];
const deltaArgv = (file) => DELTA.argv({ top: TOP, file, untracked: false });

// Herdr as the worker sees it. `show`: how long a new pane takes to show (null: never), `end`: how
// long an ended run's pane takes to go, `register`: how long a new hunk pane's session takes, `old`:
// hunk sessions there from the start, `hang`: exec never answers, `lists(file)`: whether hunk
// lists the file, `lag`: how long after it shows a new pane takes the focus.
function herdr({ show = 300, end = 200, register = 500, old = [], hang = false, lists = () => true, unknown = 0, lag = 0 } = {}) {
  let t = 0, n = 0;
  const timers = [];
  const w = { panes: [{ pane: "p0", tab: "a", terminal: "t0", cwd: TOP, program: { key: "claude", name: "Claude", shell: false } }], argv: new Map([["t0", ["claude"]]]),
    born: new Map(), runs: [], toasts: [], navigated: [], tab: "a", focus: "p0", reclaimed: 0, hang };
  const at = (ms, fn) => { const e = { at: t + ms, fn, cancel() { const i = timers.indexOf(e); if (i >= 0) timers.splice(i, 1); } }; timers.push(e); return e; };
  const fire = () => { for (;;) { timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0].at > t) return; timers.shift().fn(); } };
  const kind = (argv) => { const p = program(argv); return p === "git" ? { key: "git", name: "Git", shell: false } : p === "lazygit" ? { key: "lazygit", name: "Git Changes", shell: false } : { key: "program", name: p, shell: false }; };
  const add = (tab, argv) => { const id = `p${++n}`, term = `t${n}`; w.panes.push({ pane: id, tab, terminal: term, cwd: TOP, program: kind(argv) }); w.argv.set(term, argv); w.born.set(term, t); if (lag) at(lag, () => { w.focus = id; }); else w.focus = id; return id; };
  const run = (cmd, a) => {
    w.runs.push(cmd);
    if (cmd === "terminal.kill") (w.killed ??= []).push(a.terminal);
    if (cmd === "pane.split" && show != null) { const tab = w.panes.find((p) => p.pane === a.pane)?.tab; at(show, () => add(tab, a.argv)); }
    if (cmd === "terminal.open" && show != null) at(show, () => { if (a.place === "tab") { w.tab = `tab${++n}`; add(w.tab, inShell(a.argv)); } else add(w.tab, a.argv); });
    if (cmd === "terminal.kill") at(end, () => { w.panes = w.panes.filter((p) => p.terminal !== a.terminal); w.argv.delete(a.terminal); });
    if (cmd === "pane.focus") w.focus = a.pane;
  };
  // hunk: one session per hunk pane once it is `register` old, plus the old ones.
  const sessions = () => [...old.map((id) => ({ sessionId: id, repoRoot: TOP })),
    ...w.panes.filter((p) => program(w.argv.get(p.terminal)) === "hunk" && t - w.born.get(p.terminal) >= register).map((p) => ({ sessionId: `s-${p.terminal}`, repoRoot: TOP }))];
  const exec = (cmd, args) => {
    if (w.hang) return new Promise(() => {});
    if (args[1] === "list" && w.onList) { const f = w.onList; w.onList = null; f(); }
    if (args[1] === "list" && unknown > 0) { unknown--; return Promise.resolve({ code: 1, stdout: "", stderr: "daemon busy" }); }
    if (args[1] === "list") return Promise.resolve({ code: 0, stdout: JSON.stringify({ sessions: sessions() }) });
    if (args[1] === "navigate") { const ok = lists(args[4]); if (ok) w.navigated.push([args[2], args[4], t]); return Promise.resolve({ code: ok ? 0 : 1, stdout: "" }); }
    return Promise.resolve({ code: 0, stdout: "" });
  };
  const after = (ms, fn) => at(ms, fn);
  const env = { run, panes: () => w.panes.map((p) => ({ ...p })), terminals: () => [...w.argv].map(([address, argv]) => ({ address, argv })), focused: () => ({ tab: w.tab, pane: w.focus }),
    sleep: (ms) => new Promise((resolve) => at(ms, resolve)), now: () => t, after, exec: boundedExec(exec, after),
    current: () => true, tool: async () => w.tool, sure: async () => true, toast: (x) => w.toasts.push(x), reclaim: () => w.reclaimed++,
    foregroundOf: async (term) => (w.argv.has(term) ? unwrap(w.argv.get(term)) : null) };
  const flow = worker();
  const start = (loop) => { w.done = loop(env); };
  return {
    w, env, now: () => t,
    put: (kind, job) => flow.put(kind, { ctx: 1, on: null, tops: [TOP], top: TOP, file: null, untracked: false, place: "right", keep: false, tab: w.tab, pane: w.focus, tool: LAZYGIT, ...job }, start),
    // Runs the clock until the worker is idle (and `then` has run at its time), 10 ms a step.
    async drive(limit = 30000, then = []) {
      const stop = t + limit;
      while (t < stop) {
        await new Promise((r) => setImmediate(r));
        while (then.length && then[0][0] <= t) then.shift()[1]();
        if (!flow.busy && !then.length) return t;
        t += 10; fire();
      }
      throw new Error(`still busy after ${limit} ms`);
    },
    tools: (tool) => { w.tool = tool; },
    sure: (f) => { env.sure = async () => { f(); return true; }; },
  };
}

test("sameRun and opened: the run asked for, new, the tool's, in its tab or a new one", () => {
  const run = ["hunk", "diff", "--watch"];
  assert.equal(sameRun(["/opt/homebrew/bin/hunk", "diff", "--watch"], run), true);
  assert.equal(sameRun(inShell(run), run), true);
  assert.equal(sameRun(["hunk", "diff"], run), false);
  assert.equal(sameRun(deltaArgv("a.ts"), deltaArgv("b.ts")), false, "delta's run for another file");
  const p = (pane, tab, term) => ({ pane, tab, terminal: term, cwd: TOP, program: { key: "program", name: "hunk", shell: false } });
  const argv = new Map([["t1", run], ["t2", run], ["t3", inShell(run)]]);
  const base = { tool: HUNK, run, on: null, tops: [TOP], before: new Set(["p1"]), tabs: new Set(["a"]) };
  assert.equal(opened([p("p1", "a", "t1"), p("p2", "a", "t2")], argv, { ...base, tab: "a" })?.pane, "p2");
  assert.equal(opened([p("p1", "a", "t1")], argv, { ...base, tab: "a" }), null, "the pane there before");
  assert.equal(opened([p("p3", "b", "t3")], argv, { ...base, tab: null })?.pane, "p3", "a new tab");
  assert.equal(opened([p("p3", "a", "t3")], argv, { ...base, tab: null }), null, "not in a new tab");
  assert.equal(opened([{ ...p("p2", "a", "t2"), cwd: "/elsewhere" }], argv, { ...base, tab: "a" }), null, "outside the repo: toolPanes wouldn't find it");
});

test("flow: a replacing run that shows up late is still swapped in, and the old one ended once", async () => {
  const h = herdr({ show: 2500 });
  h.tools(DELTA);
  h.w.panes.push({ pane: "pd", tab: "a", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  h.w.argv.set("td", deltaArgv("a.ts"));
  h.put("diff", { file: "b.ts" });
  await h.drive();
  assert.deepEqual(h.w.runs.filter((r) => r !== "pane.focus"), ["pane.split", "pane.swap", "terminal.kill"], "before, 1 s and the old one was ended with nothing in its place");
  assert.equal(h.w.panes.some((p) => p.terminal === "td"), false);
  assert.equal(h.w.panes.filter((p) => p.program.key === "git").length, 1);
});

test("flow: the new pane goes while the old one's run is asked for: nothing swapped, ended or focused", async () => {
  const h = herdr();
  h.tools(DELTA);
  h.w.panes.push({ pane: "pd", tab: "b", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  h.w.argv.set("td", inShell(deltaArgv("a.ts")));
  let asked = 0;
  h.env.foregroundOf = async (term) => {
    if (++asked === 2) {
      // The second question, just before the swap: the new run ends meanwhile (an error, q).
      await h.env.sleep(1000);
      const fresh = h.w.panes.find((p) => p.tab === "b" && p.terminal !== "td");
      h.w.panes = h.w.panes.filter((p) => p !== fresh); h.w.argv.delete(fresh.terminal);
    }
    return unwrap(h.w.argv.get(term));
  };
  h.put("diff", { file: "b.ts", place: "tab" });
  await h.drive();
  assert.equal(asked, 2);
  assert.deepEqual(h.w.runs, ["pane.split"], "no swap, no kill, no focus: the old diff stays");
  assert.ok(h.w.panes.some((p) => p.terminal === "td"));
});

test("flow: the old pane not proven again, the new one is: two panes, nothing swapped or ended, the new one used as asked", async () => {
  const h = herdr();
  h.tools(DELTA);
  h.w.panes.push({ pane: "pd", tab: "b", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  h.w.argv.set("td", inShell(deltaArgv("a.ts")));
  let asked = 0;
  // The second question, just before the swap: `git log` typed in the old tab meanwhile.
  h.env.foregroundOf = async (term) => (++asked === 2 ? ["git", "log"] : unwrap(h.w.argv.get(term)));
  h.put("diff", { file: "b.ts", place: "tab" });
  await h.drive();
  assert.equal(asked, 2);
  const fresh = h.w.panes.find((p) => p.tab === "b" && p.terminal !== "td");
  assert.deepEqual(h.w.runs, ["pane.split", "pane.focus"], "no swap, no kill: the tab's new pane comes to the front");
  assert.equal(h.w.focus, fresh.pane);
});

test("flow: the new pane no longer shows its run after the old one's proof: neither swap nor kill nor focus nor keyboard", async () => {
  for (const place of ["tab", "right"]) {
    const h = herdr();
    h.tools(DELTA);
    const tab = place === "tab" ? "b" : "a";
    h.w.panes.push({ pane: "pd", tab, terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
    h.w.argv.set("td", inShell(deltaArgv("a.ts")));
    let asked = 0;
    h.env.foregroundOf = async (term) => {
      // The new run ended at once (an error), and its pane went on with something else.
      if (++asked === 2) { const fresh = h.w.panes.find((p) => !["t0", "td"].includes(p.terminal)); h.w.argv.set(fresh.terminal, ["less", "err.log"]); }
      return unwrap(h.w.argv.get(term));
    };
    h.put("diff", { file: "b.ts", place, keep: place === "right" });
    await h.drive();
    assert.equal(asked, 2, place);
    assert.deepEqual(h.w.runs, ["pane.split"], `${place}: no swap, no kill, no focus`);
    assert.equal(h.w.reclaimed, 0, `${place}: no keyboard taken back`);
  }
});

// delta tabs behind Herdr's launcher (`wrap`), in each of `typed` `git log` runs now: not to be ended.
const LINUX = (argv) => ["/usr/bin/bash", "-ic", '"$@"; exec "$0" -i', "/usr/bin/bash", ...argv];
const FISH = (argv) => ["/opt/homebrew/bin/fish", "-lic", "command $argv[2..]; exec $argv[1] -li", "/opt/homebrew/bin/fish", ...argv];
function deltaTabs(h, wrap, tabs, typed = new Set(tabs)) {
  for (const tab of tabs) {
    h.w.panes.push({ pane: `p-${tab}`, tab, terminal: `t-${tab}`, cwd: TOP, program: { key: "git", name: "Git", shell: false } });
    h.w.argv.set(`t-${tab}`, wrap(deltaArgv(`${tab}.ts`)));
  }
  const asked = [];
  h.env.foregroundOf = async (term) => { asked.push(term); return typed.has(term.slice(2)) ? ["git", "log"] : unwrap(h.w.argv.get(term)); };
  return asked;
}

test("flow: two delta tabs, neither proven (Linux's launcher): a tab of its own, no split beside either, nothing swapped or ended", async () => {
  const h = herdr();
  h.tools(DELTA);
  const asked = deltaTabs(h, LINUX, ["b", "c"]);
  h.put("diff", { file: "x.ts", place: "tab" });
  await h.drive();
  assert.deepEqual(asked, ["t-b", "t-c"], "each asked about once, before a split opens");
  assert.deepEqual(h.w.runs.filter((r) => r !== "pane.focus"), ["terminal.open"], "before, the second was split before it was asked about");
  assert.deepEqual(h.w.killed ?? [], []);
});

test("flow: a tab not proven, then Roundup's own split: the split is replaced as before", async () => {
  const h = herdr();
  h.tools(DELTA);
  const asked = deltaTabs(h, LINUX, ["b"]);
  h.w.panes.push({ pane: "ps", tab: "c", terminal: "ts", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  h.w.argv.set("ts", deltaArgv("s.ts"));
  h.put("diff", { file: "x.ts", place: "tab" });
  await h.drive();
  assert.deepEqual(asked, ["t-b"], "the split costs no question");
  assert.deepEqual(h.w.runs.filter((r) => r !== "pane.focus"), ["pane.split", "pane.swap", "terminal.kill"]);
  assert.deepEqual(h.w.killed, ["ts"]);
  assert.ok(h.w.panes.some((p) => p.terminal === "t-b"), "the tab's git log stays");
});

test("flow: four delta tabs not proven (fish's launcher): three questions, then a tab of its own", async () => {
  const h = herdr();
  h.tools(DELTA);
  const asked = deltaTabs(h, FISH, ["b", "c", "d", "e"]);
  h.put("diff", { file: "x.ts", place: "tab" });
  await h.drive();
  assert.equal(asked.length, PROVE_MAX);
  assert.deepEqual(h.w.runs.filter((r) => r !== "pane.focus"), ["terminal.open"]);
  assert.deepEqual(h.w.killed ?? [], []);
});

test("flow: no new pane within its time: nothing swapped, nothing ended, a toast", async () => {
  const h = herdr({ show: null });
  h.tools(DELTA);
  h.w.panes.push({ pane: "pd", tab: "a", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  h.w.argv.set("td", deltaArgv("a.ts"));
  h.put("diff", { file: "b.ts" });
  const took = await h.drive();
  assert.deepEqual(h.w.runs, ["pane.split"], "the split failed: the old pane stays");
  assert.ok(took >= SHOW_MS && took < SHOW_MS + 1000, `${took} ms`);
  assert.match(h.w.toasts[0].title, /didn't show up/);
});

test("flow: an old run that goes late is waited for, and the next request doesn't end it again", async () => {
  for (const end of [3000, 7000]) {
    const h = herdr({ end });
    h.tools(DELTA);
    h.w.panes.push({ pane: "pd", tab: "a", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
    h.w.argv.set("td", deltaArgv("a.ts"));
    h.put("diff", { file: "b.ts" });
    // B comes once A ended td: it waits for A, which waits for td to go (at most GONE_MS).
    await h.drive(30000, [[400, () => h.put("diff", { file: "c.ts" })]]);
    await h.drive(10000, [[h.now() + 8000, () => {}]]);
    assert.equal(h.w.killed.filter((x) => x === "td").length, 1, `${end} ms: td ended once, not again by B`);
    assert.equal(h.w.killed.length, 2, `${end} ms: then b.ts's run, replaced by c.ts's`);
    const left = h.w.panes.filter((p) => p.program.key === "git");
    assert.equal(left.length, 1, `${end} ms: one delta pane left`);
    assert.ok(sameRun(h.w.argv.get(left[0].terminal), deltaArgv("c.ts")), "the last file shows");
  }
});

test("flow: A then B at once with hunk (B before A's run): one pane, and B is the file shown last", async () => {
  const h = herdr({ register: 800 });
  h.tools(HUNK);
  h.put("diff", { file: "a.ts" });
  h.put("diff", { file: "b.ts" });
  await h.drive();
  assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1, "before, two hunk panes");
  assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
  assert.ok(!h.w.navigated.some(([, f]) => f === "a.ts"), "A was overtaken before it was told");
});

test("flow: B while A waits for hunk's new session: B is shown once it registered, not after A's whole wait", async () => {
  const h = herdr({ register: 3000, old: ["old"], lists: (f) => f !== "a.ts" });
  h.tools(HUNK);
  h.put("diff", { file: "a.ts" });
  await h.drive(30000, [[500, () => h.put("diff", { file: "b.ts" })]]);
  const b = h.w.navigated.find(([id, f]) => f === "b.ts" && id.startsWith("s-"));
  assert.ok(b, "B told to the new session");
  assert.ok(b[2] >= 3000 && b[2] < 4500, `B at ${b[2]} ms (A alone would hold it to 6 s)`);
  assert.equal(h.w.toasts.length, 0, "A is overtaken: no toast that hunk doesn't list a.ts");
});

test("flow: all changes, then a file at once: one hunk pane, told the file", async () => {
  const h = herdr();
  h.tools(HUNK);
  h.put("diff", { file: null });
  h.put("diff", { file: "a.ts" });
  await h.drive();
  assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1);
  assert.equal(h.w.navigated.at(-1)?.[1], "a.ts");
});

test("flow: an exec that never answers ends its request in time, and the next one runs", async () => {
  const h = herdr({ hang: true });
  h.tools(HUNK);
  h.w.panes.push({ pane: "ph", tab: "a", terminal: "th", cwd: TOP, program: { key: "program", name: "hunk", shell: false } });
  h.w.argv.set("th", ["hunk", "diff", "--watch"]);
  h.put("diff", { file: "a.ts" });
  const took = await h.drive();
  assert.ok(took < 10000, `${took} ms`);
  h.w.hang = false;
  h.w.born.set("th", -10000);
  h.put("diff", { file: "b.ts" });
  await h.drive();
  assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
});

test("flow: a request that throws doesn't hold the next", async () => {
  const h = herdr();
  let n = 0;
  h.env.tool = async () => { if (n++ === 0) throw new Error("boom"); return HUNK; };
  h.put("diff", { file: "a.ts" });
  await h.drive();
  h.put("diff", { file: "b.ts" });
  await h.drive();
  assert.match(h.w.toasts[0].body, /boom/);
  assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
});

test("flow: lazygit asked twice at once opens one tab; Shift-Space twice opens one tab", async () => {
  const h = herdr({ show: 700 });
  h.put("git", {});
  h.put("git", {});
  await h.drive();
  assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1);
  const d = herdr({ show: 700 });
  d.tools(HUNK);
  d.put("diff", { file: "a.ts", place: "tab" });
  d.put("diff", { file: "b.ts", place: "tab" });
  await d.drive();
  assert.equal(d.w.runs.filter((r) => r === "terminal.open").length, 1, "the second plans from the tab it was asked in");
  assert.equal(d.w.navigated.at(-1)?.[1], "b.ts");
});

test("flow: a pane to open right of the focused one opens nowhere once another tab was chosen meanwhile", async () => {
  const h = herdr();
  h.tools(HUNK);
  h.env.tool = async () => { h.w.tab = "elsewhere"; return HUNK; };
  h.put("diff", { file: "a.ts", tab: "a" });
  await h.drive();
  assert.deepEqual(h.w.runs, [], "terminal.open would split the pane focused there");
});

test("flow: another tab chosen by hand while the request is asked about: nothing opens, is replaced or told there", async () => {
  // hunk: during mark.
  const a = herdr();
  a.tools(HUNK);
  a.w.onList = () => { a.w.tab = "b"; };
  a.put("diff", { file: "a.ts" });
  await a.drive();
  assert.deepEqual(a.w.runs, [], "terminal.open would split the pane focused in tab b");
  // delta in a tab's shell: during the proof before replacing.
  const d = herdr();
  d.tools(DELTA);
  d.w.panes.push({ pane: "pd", tab: "a", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } });
  d.w.argv.set("td", inShell(deltaArgv("a.ts")));
  d.env.foregroundOf = async (term) => { d.w.tab = "b"; return unwrap(d.w.argv.get(term)); };
  d.put("diff", { file: "b.ts" });
  await d.drive();
  assert.deepEqual(d.w.runs, [], "tab a's delta isn't replaced from tab b");
  // A hunk pane there: not told after the switch.
  const r = herdr();
  r.tools(HUNK);
  r.w.panes.push({ pane: "ph", tab: "a", terminal: "th", cwd: TOP, program: { key: "program", name: "hunk", shell: false } });
  r.w.argv.set("th", ["hunk", "diff", "--watch"]); r.w.born.set("th", -10000);
  r.env.tool = async () => { r.w.tab = "b"; return HUNK; };
  r.put("diff", { file: "a.ts" });
  await r.drive();
  assert.deepEqual(r.w.navigated, []);
  // lazygit: during the question whether it is installed.
  const g = herdr();
  g.sure(() => { g.w.tab = "b"; });
  g.put("git", {});
  await g.drive();
  assert.deepEqual(g.w.runs, []);
});

test("flow: Shift-Space twice, B after A's run: one tab, B shown (A's own tab in front doesn't stop B)", async () => {
  const h = herdr({ show: 700 });
  h.tools(HUNK);
  h.put("diff", { file: "a.ts", place: "tab" });
  await h.drive(30000, afterRun(h, { file: "b.ts", place: "tab" }));
  assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1);
  assert.notEqual(h.w.tab, "a", "A's tab is in front");
  assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
  const g = herdr({ show: 700 });
  g.put("git", {});
  await g.drive(30000, [[100, () => g.put("git", {})]]);
  assert.equal(g.w.runs.filter((r) => r === "terminal.open").length, 1, "lazygit: one tab, the second click brings it to the front");
});

test("flow: a tab the worker opened carries only a request that was asked from the same tab and waited then", async () => {
  // A opens tab U from a; while A waits for its session, B is asked in tab v, then U is chosen by hand.
  const h = herdr({ show: 300, register: 2000 });
  h.tools(HUNK);
  h.put("diff", { file: "a.ts", place: "tab", tab: "a" });
  let u = null;
  await h.drive(30000, [[500, () => { u = h.w.tab; h.w.tab = "v"; h.put("diff", { file: "b.ts", place: "tab", tab: "v" }); }], [600, () => { h.w.tab = u; }]]);
  assert.notEqual(u, "a", "A's tab was in front");
  assert.equal(h.w.runs.filter((r) => r === "pane.focus").length, 0, "B, asked in v, isn't carried into U by A's move");
  assert.ok(!h.w.navigated.some(([, f]) => f === "b.ts"));
  // Once the worker was idle, a tab it opened and chosen by hand later is the person's.
  const g = herdr({ show: 300 });
  g.tools(HUNK);
  g.put("diff", { file: "a.ts", place: "tab", tab: "a" });
  await g.drive();
  const opened = g.w.tab;
  g.w.tab = "a";
  g.env.tool = async () => { g.w.tab = opened; return HUNK; };
  g.put("diff", { file: "b.ts", place: "tab", tab: "a" });
  await g.drive();
  assert.equal(g.w.runs.filter((r) => r === "pane.focus").length, 0);
  assert.ok(!g.w.navigated.some(([, f]) => f === "b.ts"));
});

test("flow: asked from the panel's keys, the panel takes the keyboard back once the new pane took it", async () => {
  const h = herdr();
  h.tools(HUNK);
  h.put("diff", { file: "a.ts", keep: true });
  await h.drive();
  assert.equal(h.w.reclaimed, 1);
});

// B comes after A's run, before A's pane shows (A opens at 0, its pane shows at 300 ms).
const afterRun = (h, job, at = 100) => [[at, () => { assert.ok(h.w.runs.length, "A ran already"); assert.equal(h.w.panes.length, 1, "A's pane doesn't show yet"); h.put("diff", job); }]];

test("flow: no new pane, asked from the keys: the step ends, no keyboard taken back, no session told", async () => {
  for (const tool of [HUNK, DELTA]) {
    const h = herdr({ show: null, old: ["other"] });
    h.tools(tool);
    if (tool === DELTA) { h.w.panes.push({ pane: "pd", tab: "a", terminal: "td", cwd: TOP, program: { key: "git", name: "Git", shell: false } }); h.w.argv.set("td", deltaArgv("a.ts")); }
    h.put("diff", { file: "b.ts", keep: true });
    const took = await h.drive();
    assert.equal(h.w.reclaimed, 0, `${tool.id}: someone may have clicked into another pane meanwhile`);
    assert.deepEqual(h.w.navigated, [], `${tool.id}: a session that came up by itself isn't told`);
    assert.ok(took < SHOW_MS + 1000, `${tool.id}: ${took} ms, not on through the keyboard's wait`);
  }
});

test("flow: B after A's run, before its pane shows: one pane, B shown, and one keyboard taken back only when B asks from the keys", async () => {
  for (const keep of [true, false]) {
    const h = herdr({ register: 800 });
    h.tools(HUNK);
    h.put("diff", { file: "a.ts", keep: true });
    await h.drive(30000, afterRun(h, { file: "b.ts", keep }));
    assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1, "B waited for A's pane");
    assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
    assert.ok(!h.w.navigated.some(([, f]) => f === "a.ts"));
    assert.equal(h.w.reclaimed, keep ? 1 : 0, keep ? "B takes it back from the pane A opened" : "A was overtaken, B was asked from a button");
  }
});

test("flow: B comes while the pane A opened takes the keyboard: B takes it back once, also when C overtakes B, and not after a click elsewhere", async () => {
  // A's pane shows at 300 ms and takes the focus at 400; B, from the keys, comes at 350.
  const h = herdr({ lag: 100, register: 800 });
  h.tools(HUNK);
  h.put("diff", { file: "a.ts", keep: true });
  await h.drive(30000, [[350, () => h.put("diff", { file: "b.ts", keep: true })]]);
  assert.equal(h.w.reclaimed, 1, "A was overtaken once its pane had the keyboard: B takes it back");
  assert.equal(h.w.navigated.at(-1)?.[1], "b.ts");
  // C comes while B asks for the tool: B leaves A's pane to C.
  const c = herdr({ register: 800 });
  let asked = 0;
  c.env.tool = async () => { if (++asked === 2) c.put("diff", { file: "c.ts", keep: true }); await c.env.sleep(200); return HUNK; };
  c.put("diff", { file: "a.ts", keep: true });
  await c.drive(30000, [[300, () => c.put("diff", { file: "b.ts", keep: true })]]);
  assert.equal(asked, 3);
  assert.equal(c.w.reclaimed, 1, "C takes the keyboard back from the pane A opened");
  assert.equal(c.w.navigated.at(-1)?.[1], "c.ts");
  // Someone clicks into another pane before B: the keyboard stays there.
  const k = herdr({ lag: 100, register: 800 });
  k.tools(HUNK);
  k.put("diff", { file: "a.ts", keep: true });
  await k.drive(30000, [[350, () => k.put("diff", { file: "b.ts", keep: true })], [700, () => { k.w.focus = "p0"; }]]);
  assert.equal(k.w.reclaimed, 0);
});

test("flow: the sessions before the pane opened aren't known: no old session is told, also not by B waiting", async () => {
  for (const withB of [false, true]) {
    const h = herdr({ register: 3000, old: ["old"], unknown: 3 });
    h.tools(HUNK);
    h.put("diff", { file: "a.ts" });
    // mark asks three times (300 ms apart): A runs at 600 ms, its pane shows at 900.
    await h.drive(30000, withB ? afterRun(h, { file: "b.ts" }, 700) : []);
    assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1, "the pane opens");
    assert.ok(!h.w.navigated.some(([id]) => id === "old"), `${withB ? "B" : "A"}: the old session isn't told (it would look shown)`);
    assert.match(h.w.toasts.at(-1)?.title ?? "", /couldn't be told the file/);
  }
});

test("flow: hunk's session list never answers before the pane opens: asked once, the pane opens after one bound, nothing told", async () => {
  const h = herdr({ hang: true });
  h.tools(HUNK);
  let lists = 0, at = null;
  const exec = h.env.exec;
  h.env.exec = (cmd, args, o) => { if (args[1] === "list") lists++; return exec(cmd, args, o); };
  const run = h.env.run;
  h.env.run = (cmd, a) => { if (cmd === "terminal.open") { at = { lists, t: h.now() }; h.w.hang = false; } run(cmd, a); };
  h.put("diff", { file: "a.ts" });
  await h.drive();
  assert.equal(at?.lists, 1, "one list before the pane opens");
  assert.ok(at.t >= 6000 && at.t < 6500, `opened at ${at.t} ms (three tries: ~18.6 s)`);
  assert.deepEqual(h.w.navigated, [], "the sessions before aren't known: nothing told");
  // Quick errors: asked again, up to three times.
  const q = herdr({ unknown: 2 });
  q.tools(HUNK);
  let n = 0;
  const qexec = q.env.exec;
  q.env.exec = (cmd, args, o) => { if (args[1] === "list" && !q.w.runs.length) n++; return qexec(cmd, args, o); };
  q.put("diff", { file: "a.ts" });
  await q.drive();
  assert.equal(n, 3);
  assert.equal(q.w.navigated.at(-1)?.[1], "a.ts", "the third answer was the list: the new session is told");
});

test("flow: all changes, then a file after the run: B waits for the new session (old one there, new after 3 s)", async () => {
  const h = herdr({ register: 3000, old: ["old"] });
  h.tools(HUNK);
  h.put("diff", { file: null });
  await h.drive(30000, afterRun(h, { file: "a.ts" }));
  assert.equal(h.w.runs.filter((r) => r === "terminal.open").length, 1);
  const told = h.w.navigated.filter(([, f]) => f === "a.ts");
  assert.ok(told.some(([id]) => id.startsWith("s-")), "the new session is told");
  assert.ok(told.every(([, , t]) => t >= 3000), "not before it registered");
});
