// node --test 'tests/*.test.mjs'
// roundup-agents (the clone of Herdr's agents): a Codex thread id as a title item, which
// roundup-pane's context meter integration adds to Codex's title, is no row's name.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { herdr, reset, mount, pane, agent, agentProgram, space, tab, findAll, texts } from "./support/harness.mjs";

const Agents = (await import("../mods/roundup-agents/main.js")).default;
const { clean, noThreadId } = await import("../mods/roundup-agents/main.js");

beforeEach(reset);
const CUT = "01a1d750-0653-7190-914d-7c804...";
const WHOLE = "01a1d750-0653-7190-914d-7c804d23545c";
const codex = agentProgram("codex", "Codex");

// The rows' words, by agent address.
function rows(list, { tabs = [tab("tb1")], paneList } = {}) {
  herdr.set({
    layout: { id: "root", children: [{ id: "sidebar", size: { px: 268 } }] },
    spaces: [space("sp1", tabs, { name: "demo" })],
    panes: paneList ?? list.map((a) => pane(a.pane, a.tab, { terminal: a.address, title: a.title, program: a.program })),
    agents: list,
    terminals: [],
    props: {},
  });
  const { render } = mount(Agents, { props: {} });
  const root = render();
  return Object.fromEntries(list.map((a) => [a.address, texts(findAll(root, (e) => e.elementId === `ag-${a.address}`)[0]).join(" ")]));
}
const row = (address, title, extra = {}) => agent(address, { pane: `p-${address}`, space: "sp1", space_name: "demo", tab: "tb1", tab_name: "1", program: codex, title, ...extra });

test("clean and noThreadId drop a title item that is only a thread id, whole or cut, with a spinner in front or not", () => {
  assert.equal(clean(`⠦ Fix tests | herdr-roundup | ${CUT}`), "Fix tests | herdr-roundup");
  assert.equal(clean(`Fix tests | ${WHOLE}`), "Fix tests");
  assert.equal(clean(`⠦ ${CUT}`), "", "only the id: nothing is left");
  assert.equal(clean(`Fix ${WHOLE} now | ok`), `Fix ${WHOLE} now | ok`, "an id inside other words stays");
  assert.equal(clean(`Review | /${WHOLE}`), `Review | /${WHOLE}`, "a path item stays");
  assert.equal(clean(`Review | #${WHOLE}`), `Review | #${WHOLE}`);
  assert.equal(clean(`Review | -> ${CUT}`), `Review | -> ${CUT}`);
  assert.equal(noThreadId(`⠦ Fix tests | ${CUT}`), "⠦ Fix tests", "the spinner is kept for the shipped cleanup");
  assert.equal(clean("✳ Claude Code"), "Claude Code", "the shipped cleanup as before");
  assert.equal(noThreadId(`zsh | ${CUT}`), "zsh");
  assert.equal(noThreadId(undefined), "");
});

test("a Codex row in an unnamed tab reads the title without the thread id; in a named tab the tab's name", () => {
  let r = rows([row("t1", `⠦ Fix tests | herdr-roundup | ${CUT}`)]);
  assert.match(r.t1, /demo/);
  assert.match(r.t1, /Fix tests \| herdr-roundup/);
  assert.doesNotMatch(r.t1, /01a1d750/);
  r = rows([row("t1", `Fix tests | ${CUT}`)], { tabs: [tab("tb1", { name: "review", named: true })] });
  assert.match(r.t1, /review/);
  assert.doesNotMatch(r.t1, /01a1d750/);
});

test("two agents in one tab each read their own title without the id; a title that is only the id falls back", () => {
  const r = rows([row("t1", `Fix tests | ${WHOLE}`), row("t2", `⠦ ${CUT}`, { pane: "p-t2" })]);
  assert.match(r.t1, /Fix tests/);
  assert.doesNotMatch(r.t1, /01a1d750/);
  assert.doesNotMatch(r.t2, /01a1d750/, "only the id: the row shows no id");
});

test("an agent whose tab isn't known reads its raw title without the id, else the program's name", () => {
  const r = rows([row("t1", `Fix tests | ${CUT}`, { tab: "tb-gone" }), row("t2", CUT, { tab: "tb-gone2", pane: "p-t2" })], { paneList: [] });
  assert.match(r.t1, /Fix tests/);
  assert.doesNotMatch(r.t1, /01a1d750/);
  assert.match(r.t2, /Codex/, "only the id: the program's name");
});

test("AGT-02: clean keeps a title's own bracket, quote or emoji in front and drops status marks, Codex's blinking one too", () => {
  assert.equal(clean("[web] login"), "[web] login");
  assert.equal(clean("“Quoted” title"), "“Quoted” title");
  assert.equal(clean("🔴 login"), "🔴 login");
  assert.equal(clean("❤️ deploy"), "❤️ deploy");
  assert.equal(clean("[ ! ] Fix tests"), "Fix tests", "Codex's mark while it waits");
  assert.equal(clean("[ . ] Fix tests"), "Fix tests");
  assert.equal(clean(`[ ! ] Fix tests | ${CUT}`), "Fix tests", "and the thread id after it");
  assert.equal(clean("✋ Waiting"), "Waiting");
  assert.equal(clean("⏳ Thinking"), "Thinking");
  assert.equal(clean("⠋ - Thinking"), "Thinking", "a spinner and its separator");
  assert.equal(clean("✦  Working"), "Working");
});

test("AGT-03: a title that is only the terminal's address is no name: the row falls back as without a title", () => {
  const r = rows([row("t1", "t1")]);
  assert.doesNotMatch(r.t1, /\bt1\b/);
  assert.match(r.t1, /demo/);
});

// A parent t1 with one live sub-agent t2, in the priority sort.
function family(kid, { kept = null } = {}) {
  const parent = row("t1", "Parent work", { status: "working" });
  herdr.set({
    layout: { id: "root", children: [{ id: "sidebar", size: { px: 268 } }] },
    spaces: [space("sp1", [tab("tb1")], { name: "demo" })],
    panes: [pane("p-t1", "tb1", { terminal: "t1", program: codex })],
    agents: kept ? [parent, row("t2", "Helper", { status: kept, pane: "p-t2" })] : [parent],
    terminals: [{ address: "t1", parent: null, state: "live", labels: {} }, { address: "t2", parent: "t1", state: "live", labels: {}, status: kid, program: codex }],
    props: {},
  });
  const root = mount(Agents, { props: {} }).render();
  const ids = findAll(root, (e) => /^sec-\d$/.test(e.elementId ?? "")).map((e) => e.elementId);
  const mark = findAll(root, (e) => e.elementId === "sub-t2")[0].kids.at(-1);
  return { ids, mark };
}

test("AGT-04: a kept sub-agent shows its own done and leaves a working parent in Working; one without a pane is never done", () => {
  const kept = family("done", { kept: "done" });
  assert.deepEqual(kept.ids, ["sec-2"], "the parent stays under Working");
  assert.deepEqual(kept.mark.style("bg"), ["done"], "the helper's own row shows the done dot");
  const hidden = family("done");
  assert.deepEqual(hidden.ids, ["sec-2"]);
  assert.ok(hidden.mark.has("border"), "no pane: its done is the parent's news, the row shows idle's ring");
  const blocked = family("error");
  assert.deepEqual(blocked.ids, ["sec-4"], "a helper that needs the person still takes its parent to Needs you");
});

test("AGT-05: the rail marks the focused agent's row", () => {
  herdr.set({
    layout: { id: "root", children: [{ id: "sidebar", size: { px: 44 } }] },
    spaces: [space("sp1", [tab("tb1")], { name: "demo" })],
    panes: [], terminals: [], props: {},
    agents: [row("t1", "One", { focused: true }), row("t2", "Two", { pane: "p-t2" })],
  });
  const root = mount(Agents, { props: {} }).render();
  const [on, off] = ["t1", "t2"].map((a) => findAll(root, (e) => e.elementId === `ag-${a}`)[0]);
  assert.deepEqual([on.style("bg"), on.style("mx"), on.style("rounded")], [["selected"], [6], [6]]);
  assert.deepEqual(on.kids[0].style("text_color"), ["foreground"]);
  assert.equal(off.has("bg"), false);
  assert.deepEqual(off.kids[0].style("text_color"), ["muted"]);
});

test("AGT-06: what localStorage holds is read with care: broken JSON or another type starts empty", () => {
  herdr.set({ props: {} });
  localStorage.setItem("changed", "{broken");
  localStorage.setItem("pins", JSON.stringify("t1"));
  let view = mount(Agents, { props: {} }).view;
  assert.deepEqual([view.changed, view.pendingPins], [{}, []]);
  localStorage.setItem("changed", JSON.stringify(["t1"]));
  localStorage.setItem("pins", "[oops");
  view = mount(Agents, { props: {} }).view;
  assert.deepEqual([view.changed, view.pendingPins], [{}, []]);
});

test("AGT-07: by priority, agents of one rank go by Herdr's `since` where it has one, else by the mod's own stamp", () => {
  // The mod's stamps say t1 changed last; Herdr 0.1.19 says t2 did.
  localStorage.setItem("changed", JSON.stringify({ t1: { s: "working", at: 2000 }, t2: { s: "working", at: 1000 } }));
  const order = (since1, since2) => {
    herdr.set({
      layout: { id: "root", children: [{ id: "sidebar", size: { px: 268 } }] },
      spaces: [space("sp1", [tab("tb1")], { name: "demo" })],
      panes: [], terminals: [], props: {},
      shared: { "agents.sort": "priority" },
      agents: [row("t1", "One", { status: "working", since: since1 }), row("t2", "Two", { status: "working", since: since2 })],
    });
    const root = mount(Agents, { props: {} }).render();
    return findAll(root, (e) => /^ag-t\d$/.test(e.elementId ?? "")).map((e) => e.elementId);
  };
  assert.deepEqual(order(5000, 9000), ["ag-t2", "ag-t1"], "Herdr's since decides");
  assert.deepEqual(order(null, null), ["ag-t1", "ag-t2"], "null (an older core, a remote agent): the mod's own stamp");
  assert.deepEqual(order(undefined, undefined), ["ag-t1", "ag-t2"], "no field (Herdr 0.1.17, 0.1.18): the mod's own stamp");
});
