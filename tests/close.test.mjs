// close.js (both copies: roundup-tabs and roundup-pane), with herdr stubbed: when closing a tab or a
// pane asks first, what the dialog says, and the command it runs. Plus the tab bar's close commands
// and the pane header's rename, which use it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { herdr, reset, mount, find, texts, clock, space, tab, pane, agent, terminal, program, agentProgram } from "./support/harness.mjs";

beforeEach(reset);

const codex = agentProgram("codex", "Codex");
const claude = agentProgram("claude", "Claude Code");
const dialogs = () => herdr.calls("openOverlay").map(([spec]) => spec);
const runs = () => herdr.calls("run").map(([name, args]) => ({ name, args }));
const mode = (kind, m) => herdr.set({ shared: { [`roundup-${kind === "tab" ? "tabs" : "pane"}.confirm-close`]: m } });

// Space s1: tab tb1 (unnamed, an agent pane and a shell pane), tab t2 named "Notes" (one shell pane).
function twoTabs() {
  herdr.set({
    // An unnamed tab is named like its id here, as the catalog (TAB-05) and tabName expect.
    spaces: [space("s1", [tab("tb1", { name: "tb1", active: true }), tab("t2", { name: "Notes", named: true })], { active: true })],
    panes: [
      pane("p1", "tb1", { terminal: "t1", program: claude, title: "claude" }),
      pane("p2", "tb1", { terminal: "t3", program: program("shell"), title: "~" }),
      pane("p3", "t2", { terminal: "t4", program: program("shell") }),
    ],
    terminals: [terminal("t1"), terminal("t3"), terminal("t4")],
  });
}

for (const mod of ["roundup-tabs", "roundup-pane"]) {
  const close = await import(`../mods/${mod}/close.js`);
  const { confirmMode, setConfirmMode, closeTab, closePane, tabProgram, tabName, paneName } = close;

  test(`${mod} close.js: confirmMode reads never/agents/always per kind, else agents`, () => {
    assert.equal(confirmMode("tab"), "agents");
    for (const m of ["never", "agents", "always"]) { mode("tab", m); assert.equal(confirmMode("tab"), m); }
    mode("tab", "sometimes");
    assert.equal(confirmMode("tab"), "agents");
    mode("tab", "never");
    assert.equal(confirmMode("pane"), "agents", "panes have their own key");
    setConfirmMode("pane", "always");
    assert.deepEqual(herdr.calls("setShared").at(-1), ["roundup-pane.confirm-close", "always"]);
    assert.equal(confirmMode("tab"), "never");
  });

  test(`${mod} close.js: never closes at once, agents asks only while one works or waits, always asks`, () => {
    twoTabs();
    mode("tab", "never");
    herdr.set({ agents: [agent("t1", { tab: "tb1", pane: "p1", status: "working" })] });
    closeTab("tb1");
    assert.deepEqual(runs(), [{ name: "tab.close", args: { id: "tb1", confirmed: true } }]);

    herdr.clear();
    mode("tab", "agents");
    for (const status of ["done", "idle"]) {
      herdr.set({ agents: [agent("t1", { tab: "tb1", pane: "p1", status })] });
      closeTab("tb1");
    }
    assert.deepEqual(runs(), [{ name: "tab.close", args: { id: "tb1" } }, { name: "tab.close", args: { id: "tb1" } }], "Herdr's own close, without confirmed");
    assert.deepEqual(dialogs(), []);
    for (const status of ["working", "blocked"]) {
      herdr.set({ agents: [agent("t1", { tab: "tb1", pane: "p1", status })] });
      closeTab("tb1");
    }
    assert.equal(dialogs().length, 2);

    herdr.clear();
    mode("tab", "always");
    herdr.set({ agents: [] });
    closeTab("t2");
    assert.equal(dialogs().length, 1);
    assert.deepEqual(runs(), []);
  });

  test(`${mod} close.js: the dialog is roundup-confirm, 400×170, and says which agents end`, () => {
    twoTabs();
    herdr.set({ agents: [agent("t1", { tab: "tb1", pane: "p1", status: "working", program: claude })] });
    closeTab("tb1");
    assert.deepEqual(dialogs()[0], {
      mod: "roundup-confirm", kind: "dialog", width: 400, height: 170,
      props: { title: "Close tab Claude Code?", detail: "Claude Code is still running in it. Closing ends it.", command: { name: "tab.close", args: { id: "tb1", confirmed: true } } },
    });
    herdr.set({ agents: [
      agent("t1", { tab: "tb1", status: "working", program: claude }), agent("t5", { tab: "tb1", status: "blocked", program: codex }),
      agent("t6", { tab: "tb1", status: "working", program: claude }), agent("t7", { tab: "t2", status: "working", program: codex }),
    ] });
    closeTab("tb1");
    assert.equal(dialogs()[1].props.detail, "3 agents are still running in it (Claude Code, Codex). Closing ends them.");

    mode("tab", "always");
    herdr.set({ agents: [] });
    closeTab("t2");
    assert.equal(dialogs()[2].props.detail, "Its terminals end.");
    herdr.set({ panes: [pane("m1", "t2", { mod: "roundup-preview", title: "roundup-preview" })] });
    closeTab("t2");
    assert.equal(dialogs()[3].props.detail, "Nothing runs in it.");
  });

  test(`${mod} close.js: one dialog at a time: the open one closes first`, () => {
    twoTabs();
    mode("tab", "always");
    herdr.set({ shared: { "roundup-confirm.open": "overlay-old" } });
    closeTab("t2");
    assert.deepEqual(herdr.calls("closeOverlay"), [["overlay-old"]]);
    const opened = herdr.calls("openOverlay")[0][1];
    assert.equal(herdr.shared("roundup-confirm.open"), opened);
    const order = herdr.log.map((e) => e.fn).filter((fn) => ["closeOverlay", "openOverlay"].includes(fn));
    assert.deepEqual(order, ["closeOverlay", "openOverlay"]);
  });

  test(`${mod} close.js: the title names the tab, cut to 26 columns, and the last tab takes its space`, () => {
    twoTabs();
    mode("tab", "always");
    closeTab("t2");
    assert.equal(dialogs()[0].props.title, 'Close tab "Notes"?');
    assert.equal(dialogs()[0].props.detail, "Its terminals end.");
    herdr.set({ spaces: [space("s1", [tab("t2", { name: "A name that is far too long to fit", named: true }), tab("tb9", { name: "tb9" })])] });
    closeTab("t2");
    assert.equal(dialogs()[1].props.title, 'Close tab "A name that is far too lon…"?', "26 characters, then …");
    herdr.set({ spaces: [space("s1", [tab("t2", { name: "漢字漢字漢字漢字漢字漢字漢字", named: true }), tab("tb9", { name: "tb9" })])] });
    closeTab("t2");
    assert.equal(dialogs()[2].props.title, 'Close tab "漢字漢字漢字漢字漢字漢字漢…"?', "a wide character counts 2");
    closeTab("tb9");
    assert.equal(dialogs()[3].props.title, "Close tab Terminal?", "an unnamed tab without panes");
    herdr.set({ spaces: [space("s1", [tab("t2", { name: "Notes", named: true })])] });
    closeTab("t2");
    assert.equal(dialogs()[4].props.detail, "Its terminals end. It's the space's last tab, so the space closes too.");
  });

  test(`${mod} close.js: tabProgram takes an agent pane's program first, else the first pane's`, () => {
    twoTabs();
    assert.equal(tabProgram({ id: "tb1" }).name, "Claude Code");
    herdr.set({ panes: [pane("p2", "tb1", { program: program("shell") }), pane("p1", "tb1", { program: claude })] });
    assert.equal(tabProgram({ id: "tb1" }).name, "Claude Code", "the agent though it comes second");
    herdr.set({ panes: [pane("p2", "tb1", { program: program("nvim", { name: "Neovim" }) }), pane("p1", "tb1")] });
    assert.equal(tabProgram({ id: "tb1" }).name, "Neovim");
    assert.equal(tabName({ id: "tb1", name: "tb1" }), "Neovim");
    assert.equal(tabName({ id: "x", name: "My tab", named: true }), "My tab");
    assert.equal(tabName({ id: "x", name: "tb7", named: true }), "tb7", "TAB-15: a name that looks like an id is a name when the person gave it");
    assert.equal(tabName({ id: "x", name: "1" }), "Terminal", "TAB-15: unnamed goes by `named`, not by how the name looks");
  });

  test(`${mod} close.js: TAB-16: a tab Herdr named follows its agent's live title; a name the person gave stays`, () => {
    const lead = (title, extra = {}) => herdr.set({ panes: [pane("p1", "tb1", { terminal: "t1", program: claude, title, ...extra })] });
    const unnamed = { id: "tb1", name: "1", named: false };
    lead("✳ Fix the tests");
    assert.equal(tabName(unnamed), "Fix the tests");
    assert.equal(tabName({ id: "tb1", name: "Claude Code", named: true }), "Fix the tests", "named after its program: Herdr's name");
    assert.equal(tabName({ id: "tb1", name: "Review", named: true }), "Review");
    for (const title of ["", "Claude Code", "claude", "t1", "~/src/app", "/tmp", "C:\\work", "sam@host: ~"]) {
      lead(title);
      assert.equal(tabName(unnamed), "Claude Code", `no telling title: ${JSON.stringify(title)}`);
    }
    lead("Fix tests | 01a1d750-0653-7190-914d-7c804...", { program: codex });
    assert.equal(tabName(unnamed), "Fix tests", "without Codex's thread id");
    lead("vim main.js", { program: program("nvim", { name: "Neovim" }) });
    assert.equal(tabName(unnamed), "Neovim", "only an agent's title counts");
    assert.equal(close.liveTitle("[ ! ] [web] login"), "[web] login");
    assert.equal(close.liveTitle("🔴 login"), "🔴 login");
    assert.equal(close.liveTitle(undefined), "");
  });

  test(`${mod} close.js: closePane closes a pane with siblings, a lone pane's tab, and says what goes with it`, () => {
    twoTabs();
    mode("pane", "always");
    mode("tab", "always");
    closePane("p2");
    assert.deepEqual(dialogs()[0].props, { title: 'Close pane "zsh"?', detail: "Its terminal ends.", command: { name: "pane.close", args: { pane: "p2" } } });
    closePane("p3");
    assert.deepEqual(dialogs()[1].props.command, { name: "tab.close", args: { id: "t2", confirmed: true } });
    assert.equal(dialogs()[1].props.detail, "Its terminal ends. It's the tab's only pane, so the tab closes too.");
    herdr.set({ spaces: [space("s1", [tab("t2")])], panes: [pane("m1", "t2", { mod: "roundup-preview", title: "Preview" })] });
    closePane("m1");
    assert.equal(dialogs()[2].props.detail, "It's the space's last pane, so the space closes too.", "a mod pane: no terminal ends");
    closePane("gone");
    assert.equal(dialogs().length, 3, "an unknown pane: nothing");

    herdr.clear();
    mode("pane", "never");
    twoTabs();
    closePane("p2");
    mode("tab", "never");
    closePane("p3");
    assert.deepEqual(runs(), [{ name: "pane.close", args: { pane: "p2" } }, { name: "tab.close", args: { id: "t2", confirmed: true } }], "the pane's choice for a pane, the tab's for a lone pane");
  });

  test(`${mod} close.js: a pane's busy agents are its own and its sub-agents' down the parent chain; a lone pane counts the tab's`, () => {
    twoTabs();
    herdr.set({
      terminals: [terminal("t1"), terminal("t3"), terminal("t5", { parent: "t1" }), terminal("t6", { parent: "t5" }), terminal("t8", { parent: "t9" }), terminal("t9", { parent: "t8" })],
      agents: [
        agent("t1", { tab: "tb1", pane: "p1", status: "idle" }),
        agent("t5", { tab: "tb1", status: "working", program: codex }),
        agent("t6", { tab: "tb1", status: "blocked", program: claude }),
        agent("t8", { tab: "tb1", status: "working" }),
      ],
    });
    closePane("p1");
    assert.equal(dialogs()[0].props.detail, "2 agents are still running in it (Codex, Claude Code). Closing ends them.", "a cycle ends, t8 isn't below p1");
    closePane("p2");
    assert.equal(runs().at(-1).name, "pane.close", "none below the shell pane: closes without asking");
    herdr.set({ panes: [pane("p1", "tb1", { terminal: "t1", program: claude })], spaces: [space("s1", [tab("tb1", { name: "tb1" }), tab("t2")])] });
    closePane("p1");
    assert.match(dialogs()[1].props.detail, /^3 agents are still running in it/, "a lone pane: every busy agent in its tab");
  });

  test(`${mod} close.js: paneName: the given name, else the agent's or shell's name, the title, the program, "shell"`, () => {
    herdr.set({ terminals: [terminal("t1", { labels: { "roundup-pane.name": "Old" } }), terminal("t2")], shared: { "roundup-pane.names": { m1: "Old" } } });
    assert.equal(paneName(pane("p1", "x", { terminal: "t1", program: claude, name: "Build" })), "Build");
    assert.equal(paneName(pane("m1", "x", { mod: "roundup-preview", title: "Preview", name: "Docs" })), "Docs");
    assert.equal(paneName(pane("p1", "x", { terminal: "t1", program: claude })), "Claude Code", "the old label is no name any more");
    assert.equal(paneName(pane("m1", "x", { mod: "roundup-preview", program: undefined, title: "Preview" })), "Preview");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: claude, title: "✳ Working" })), "Claude Code");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: program("shell"), title: "~/src" })), "zsh");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: program("nvim", { name: "Neovim" }), title: "main.js" })), "main.js");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: program("nvim", { name: "Neovim" }), title: "" })), "Neovim");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: program("program", { name: "hunk" }), title: "t2" })), "hunk", "a title that is only the terminal's address");
    assert.equal(paneName(pane("p2", "x", { terminal: "vps/t2", program: program("program", { name: "hunk" }), title: "t2" })), "hunk", "on another machine");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: program("program", { name: "hunk" }), title: "t22" })), "t22");
    assert.equal(paneName(pane("p2", "x", { terminal: "t2", program: undefined, title: "" })), "shell");
  });
}

test("roundup-tabs' close commands: the focused tab, else the shown one; close:<id>; close-pane only with a focused pane", async () => {
  const Tabs = (await import("../mods/roundup-tabs/main.js")).default;
  twoTabs();
  mode("tab", "never");
  mode("pane", "never");
  const { cx } = mount(Tabs, { props: {} });
  herdr.set({ focused: { space: "s1", tab: "t2", pane: "p3", terminal: "t4", shown: null, agent: null, cwd: null } });
  await herdr.command("close");
  herdr.set({ focused: null });
  await herdr.command("close");
  await herdr.command("close:t2");
  await herdr.command("close:nope");
  await herdr.command("close-pane");
  herdr.set({ focused: { space: "s1", tab: "tb1", pane: "p2", terminal: "t3", shown: null, agent: null, cwd: null } });
  await herdr.command("close-pane");
  assert.deepEqual(runs(), [
    { name: "tab.close", args: { id: "t2", confirmed: true } },
    { name: "tab.close", args: { id: "tb1", confirmed: true } },
    { name: "tab.close", args: { id: "t2", confirmed: true } },
    { name: "pane.close", args: { pane: "p2" } },
  ]);
  assert.deepEqual(cx.errors, []);
});

// The header's parts by id, in a header copy for pane p1.
async function header(paneFields = {}, extra = {}) {
  const Pane = (await import("../mods/roundup-pane/main.js")).default;
  herdr.set({ panes: [pane("p1", "tb1", { terminal: "t1", ...paneFields })], terminals: [terminal("t1")], focused: { tab: "tb1" }, ...extra });
  const m = mount(Pane, { props: { pane: "p1", terminal: "t1" } });
  const part = (id) => find(m.render(), (e) => e.elementId === id);
  return { ...m, part };
}

test("PAN-06, PAN-09: a double-click on the name and the pencil run Herdr's pane.rename for this pane; a single click doesn't", async () => {
  const { view, cx, part } = await header({ name: "Build" });
  assert.deepEqual(texts(part("ph-name-p1")), ["Build"], "the name Herdr keeps");
  part("ph-name-p1").handlers.click({ click_count: 1 }, cx);
  assert.deepEqual(runs(), []);
  part("ph-name-p1").handlers.click({ click_count: 2 }, cx);
  assert.deepEqual(runs(), [{ name: "pane.rename", args: { pane: "p1" } }], "no name: Herdr asks in its own prompt");
  assert.equal(cx.stopped, 1, "the double-click doesn't also focus the pane");
  view.hovered = true;
  part("ph-n-p1").handlers.click({}, cx);
  assert.deepEqual(runs().at(-1), { name: "pane.rename", args: { pane: "p1" } });
  assert.deepEqual(herdr.calls("openOverlay"), [], "no dialog of its own");
  assert.deepEqual(herdr.calls("hc"), []);
  view.close();
});

test("PAN-122: a name from before pane.rename is given to its pane, then removed, each once", async () => {
  const { view, cx } = await header({}, { terminals: [terminal("t1", { labels: { "roundup-pane.name": " Build " } })] });
  await clock.advance(2000);
  assert.deepEqual(runs(), [{ name: "pane.rename", args: { pane: "p1", name: "Build" } }]);
  assert.deepEqual(herdr.calls("hc"), [], "the label stays until the pane shows a name");
  await clock.advance(4000);
  assert.equal(runs().length, 1, "asked once, not at every look");
  herdr.set({ panes: [pane("p1", "tb1", { terminal: "t1", name: "Build" })] });
  await clock.advance(4000);
  assert.deepEqual(herdr.calls("hc"), [[["label", "t1", "roundup-pane.name="]]], "removed once");
  assert.equal(runs().length, 1);
  assert.deepEqual(cx.errors, []);
  view.close();
});

test("PAN-122: a mod pane's old name moves the same way, other panes' entries stay; a rename that throws is left alone", async () => {
  const Pane = (await import("../mods/roundup-pane/main.js")).default;
  herdr.set({ panes: [pane("m1", "tb1", { mod: "roundup-preview" })], focused: { tab: "tb1" }, shared: { "roundup-pane.names": { m1: "Docs", m2: "Other" } } });
  herdr.onRun(() => { throw new Error("no document"); }, { times: 1 });
  const first = mount(Pane, { props: { pane: "m1", terminal: null } });
  await clock.advance(4000);
  assert.equal(runs().length, 1, "it threw: not again from this copy");
  assert.deepEqual(herdr.shared("roundup-pane.names"), { m1: "Docs", m2: "Other" }, "and the old name is kept");
  assert.deepEqual(first.cx.errors, []);
  first.view.close();
  herdr.set({ panes: [pane("m1", "tb1", { mod: "roundup-preview", name: "Docs" })] });
  const next = mount(Pane, { props: { pane: "m1", terminal: null } });
  await clock.advance(2000);
  assert.deepEqual(herdr.shared("roundup-pane.names"), { m2: "Other" });
  assert.deepEqual(herdr.calls("hc"), []);
  herdr.set({ panes: [pane("m2", "tb1", { mod: "roundup-preview", name: "Mine" })] });
  const last = mount(Pane, { props: { pane: "m2", terminal: null } });
  await clock.advance(2000);
  assert.equal(herdr.shared("roundup-pane.names"), null, "the last entry takes the key with it");
  next.view.close();
  last.view.close();
});

test("PAN-124: a name the person cleared after the move doesn't come back when the label's removal failed, after a restart neither", async () => {
  clock.useFakeNow();
  const Pane = (await import("../mods/roundup-pane/main.js")).default;
  const named = (name) => herdr.set({ panes: [pane("p9", "tb1", { terminal: "t9", name })] });
  named(null);
  herdr.set({ terminals: [terminal("t9", { labels: { "roundup-pane.name": "Build" } })], focused: { tab: "tb1" } });
  // The rename shows at once; the first removal fails (the machine is away).
  herdr.onRun(({ name, args }) => { if (name === "pane.rename" && args.name) named(args.name); return undefined; });
  herdr.onHc(() => ({ code: 1, stderr: "machine away" }), { times: 1 });
  const first = mount(Pane, { props: { pane: "p9", terminal: "t9" } });
  await clock.advance(2000);
  assert.deepEqual(runs(), [{ name: "pane.rename", args: { pane: "p9", name: "Build" } }]);
  assert.deepEqual(herdr.calls("hc"), [[["label", "t9", "roundup-pane.name="]]], "named at once: the label is asked to go in the same look");
  assert.deepEqual(herdr.shared("roundup-pane.moved"), { t9: true });
  named(null); // the person clears the name
  await clock.advance(10000);
  assert.equal(runs().length, 1, "not given again");
  assert.equal(herdr.calls("hc").length, 1, "the next removal waits a minute");
  // Its machine is away for a while: the terminal isn't listed, which says nothing about its label.
  herdr.set({ terminals: [] });
  await clock.advance(4000);
  assert.deepEqual(herdr.shared("roundup-pane.moved"), { t9: true }, "kept while the terminal isn't listed");
  herdr.set({ terminals: [terminal("t9", { labels: { "roundup-pane.name": "Build" } })] });
  assert.deepEqual(first.cx.errors, []);
  first.view.close();
  const next = mount(Pane, { props: { pane: "p9", terminal: "t9" } }); // as after a restart
  await clock.advance(2000);
  assert.equal(runs().length, 1, "a new copy doesn't give it either");
  await clock.advance(50000);
  assert.equal(herdr.calls("hc").length, 2, "a minute after the failed one: tried again");
  herdr.set({ terminals: [terminal("t9")] }); // the label is gone
  await clock.advance(2000);
  assert.equal(herdr.shared("roundup-pane.moved"), null, "the terminal leaves MOVED, the key with its last entry");
  assert.equal(runs().length, 1);
  assert.deepEqual(next.cx.errors, []);
  next.view.close();
});

test("PAN-123: a header the layout puts below its pane draws its divider above itself", async () => {
  const frame = (position) => ({ id: "root", children: [{ id: "body", content: { tab: "active", pane: { header: { position } } } }] });
  const top = await header({}, { layout: frame("top") });
  let head = top.part("pane-head-p1");
  assert.deepEqual([head.style("border_b"), head.has("border_t")], [[1], false]);
  top.view.close();
  const bottom = await header({}, { layout: frame("bottom") });
  head = bottom.part("pane-head-p1");
  assert.deepEqual([head.style("border_t"), head.has("border_b")], [[1], false]);
  bottom.view.close();
});

test("PAN-133: the header shows the folder, which gives way, and the branch, which keeps 160px, before the meter and the status", async () => {
  const { render } = await header();
  const at = (fields) => {
    herdr.set({ panes: [pane("p1", "tb1", { terminal: "t1", ...fields })] });
    const root = render();
    return { root, place: find(root, (e) => e.elementId === "ph-place-p1") };
  };
  const { root, place } = at({ cwd: "/srv/a/very/long/worktree/path", branch: "feat+x", status: "working" });
  assert.ok(place.has("flex_1") && place.has("min_w"), "the place takes the room left");
  assert.deepEqual(place.style("text_color"), ["dim"]);
  assert.deepEqual(place.style("tooltip"), ["/srv/a/very/long/worktree/path · feat+x"]);
  const [dir, branch] = place.kids;
  assert.deepEqual([texts(dir), dir.style("min_w"), dir.has("truncate"), dir.has("flex_none")], [["/srv/a/very/long/worktree/path"], [0], true, false], "the folder shrinks and is cut");
  assert.deepEqual([texts(branch), branch.has("flex_none"), branch.style("max_w"), branch.has("truncate")], [["· feat+x"], true, [160], true], "the branch keeps its width up to 160px");
  assert.ok(root.kids.indexOf(place) < root.kids.findIndex((e) => e.type === "svg" && /spinner/.test(e.arg)), "the status comes after it");
  const none = at({ cwd: "/srv/app", branch: null }).place;
  assert.deepEqual([none.kids.length, texts(none)], [1, ["/srv/app"]], "outside a repo only the folder");
});
