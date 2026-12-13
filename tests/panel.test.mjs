// node --test 'tests/*.test.mjs'
// The side panel's two buttons in the tab bar (roundup-tabs/panel.js and main.js), and
// roundup-files taking over the view they ask for. Herdr's `changes` panel is out of the layout:
// "Changes" is roundup-files in its view Changed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { herdr, reset, mount, find, space, tab, pane } from "./support/harness.mjs";
import { byId, click } from "./support/gpui-tree.mjs";
import { VIEW, panelNow, viewFor } from "../mods/roundup-tabs/panel.js";

const Tabs = (await import("../mods/roundup-tabs/main.js")).default;
const Files = (await import("../mods/roundup-files/main.js")).default;

beforeEach(reset);

const both = ["files", "changes"];
// The layout as roundup-tabs reads it, and the view roundup-files has.
function shows({ hidden = true, view, active = "s1", panels } = {}) {
  const spaces = ["s1", "s2"].map((id) => space(id, [tab(`tb-${id}`, { active: true })], { active: id === active }));
  herdr.set({
    spaces, panes: spaces.map((s) => pane(`p-${s.id}`, `tb-${s.id}`)),
    layout: { id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", type: "stack", active: "files", children: [{ id: "files" }] }] }] },
    shared: { ...(view ? { [VIEW]: view } : {}), ...(panels ? { "workspace.panels": panels } : {}) },
  });
}
const did = () => herdr.log.filter((c) => c.fn === "run" || c.fn === "setShared").map((c) => [c.fn === "run" ? c.args[0] : "setShared", c.args[1]]);
const SHOW = [["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }]];

test("TAB-21: panelNow names the button the panel stands for, viewFor the view a button asks for", () => {
  assert.equal(panelNow(true, "changed", both), null, "hidden: neither");
  assert.equal(panelNow(false, "all", both), "files");
  assert.equal(panelNow(false, "changed", both), "changes");
  assert.equal(panelNow(false, null, both), "files", "no view said yet: All");
  assert.equal(panelNow(false, "changed", ["files"]), "files", "one button stands for the panel in either view");
  assert.equal(panelNow(false, "all", ["changes"]), "changes");
  assert.equal(panelNow(false, "changed", []), "files");
  assert.deepEqual([viewFor("changes", both), viewFor("files", both), viewFor("changes", ["changes"])], ["changed", "all", "changed"]);
  assert.equal(viewFor("files", ["files"]), null, "Files alone leaves the view as it was");
});

test("TAB-21: Changes shows roundup-files in its view Changed, Files in All; the button of what shows hides the panel", () => {
  shows({ hidden: true, view: "all" });
  const { cx, render } = mount(Tabs, { props: {} });
  herdr.clear();
  click(byId(render(), "panel-changes"), cx);
  assert.deepEqual(did(), [["setShared", "changed"], ...SHOW]);

  shows({ hidden: false, view: "changed" });
  herdr.clear();
  click(byId(render(), "panel-files"), cx);
  assert.deepEqual(did(), [["setShared", "all"], ...SHOW], "the other button switches the view, the panel stays");
  shows({ hidden: false, view: "changed" });
  herdr.clear();
  click(byId(render(), "panel-changes"), cx);
  assert.deepEqual(did(), [["layout.hide", { id: "panel" }]]);

  shows({ hidden: true, view: "changed" });
  herdr.clear();
  click(byId(render(), "panel-changes"), cx);
  assert.deepEqual(did(), SHOW, "the view holds already: only shown");
  assert.deepEqual(cx.errors, []);
});

test("TAB-21: with Files as the only button it shows the panel in the view it was left in", () => {
  shows({ hidden: true, view: "changed", panels: ["files"] });
  const { cx, render } = mount(Tabs, { props: {} });
  let root = render();
  assert.equal(find(root, (e) => e.elementId === "panel-changes") ?? null, null);
  herdr.clear();
  click(byId(root, "panel-files"), cx);
  assert.deepEqual(did(), SHOW);
  shows({ hidden: false, view: "changed", panels: ["files"] });
  herdr.clear();
  click(byId(render(), "panel-files"), cx);
  assert.deepEqual(did(), [["layout.hide", { id: "panel" }]], "it stands for the panel in Changed too");
});

test("TAB-12: the panel is kept per space as files, changes or hidden, and a space's comes back with its view", () => {
  localStorage.setItem("panels", JSON.stringify({ s1: "changes", s2: null }));
  shows({ hidden: true, view: "all", active: "s2" });
  const { view, render } = mount(Tabs, { props: {} });
  render();
  herdr.clear();
  shows({ hidden: true, view: "all", active: "s1" });
  render();
  assert.deepEqual(did(), [["setShared", "changed"], ...SHOW], "s1 had Changes: the panel in Changed");
  shows({ hidden: false, view: "changed", active: "s1" }); // the restore landed
  render();
  shows({ hidden: false, view: "all", active: "s1" }); // All picked in the panel itself
  render();
  assert.equal(view.panels.s1, "files", "the panel's own switch counts as the bar's buttons do");
  herdr.clear();
  shows({ hidden: false, view: "all", active: "s2" });
  render();
  assert.deepEqual(did(), [["layout.hide", { id: "panel" }]], "s2 had none");
  assert.deepEqual(JSON.parse(localStorage.getItem("panels")), { s1: "files", s2: null });
});

test("FIL-129: roundup-files starts in the view the bar's buttons hold, takes over one asked for later, and says its own", () => {
  herdr.set({ spaces: [], panes: [], shared: { [VIEW]: "changed" } });
  localStorage.setItem("prefs", JSON.stringify({ view: "all", source: "git" }));
  const { view, cx, render } = mount(Files, { props: {} });
  assert.equal(view.view, "changed", "what is shared wins over the view kept before");
  assert.deepEqual(herdr.calls("setShared"), []);
  herdr.set({ shared: { [VIEW]: "all" } });
  render();
  assert.equal(view.view, "all");
  assert.equal(JSON.parse(localStorage.getItem("prefs")).view, "all");
  herdr.set({ shared: { [VIEW]: "sideways" } });
  render();
  assert.equal(view.view, "all", "anything else is no view");
  herdr.clear();
  view.setView("changed", cx);
  assert.deepEqual(herdr.calls("setShared"), [[VIEW, "changed"]]);
  assert.deepEqual(cx.errors, []);
});

test("FIL-129: without a shared view the panel says the one it kept", () => {
  herdr.set({ spaces: [], panes: [] });
  localStorage.setItem("prefs", JSON.stringify({ view: "changed", source: "git" }));
  const { view } = mount(Files, { props: {} });
  assert.equal(view.view, "changed");
  assert.deepEqual(herdr.calls("setShared"), [[VIEW, "changed"]]);
});
