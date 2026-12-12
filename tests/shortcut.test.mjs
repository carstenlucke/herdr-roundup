// node --test 'tests/*.test.mjs'
// The key hints in the menus as the person reads them (Herdr's `formatShortcut`, menu 0.1.19):
// the function itself (L1, each of its three copies) and the menus that show it (L2).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { herdr, reset, mount, findAll, texts, pane, terminal } from "./support/harness.mjs";

const COPIES = ["roundup-menu", "roundup-tabs", "roundup-pane"];
const formats = await Promise.all(COPIES.map(async (m) => [m, (await import(`../mods/${m}/shortcut.js`)).formatShortcut]));
const Menu = (await import("../mods/roundup-menu/main.js")).default;
const Tabs = (await import("../mods/roundup-tabs/main.js")).default;
const Pane = (await import("../mods/roundup-pane/main.js")).default;

beforeEach(reset);

// [keys.json's text, macOS, elsewhere]
const CASES = [
  ["cmd-shift-d", "⇧⌘D", "⇧ Super D"],
  ["ctrl-alt-x", "⌃⌥X", "Ctrl Alt X"],
  ["secondary-k", "⌘K", "Ctrl K"],
  ["cmd-D", "⇧⌘D", "⇧ Super D"],
  ["cmd--", "⌘-", "Super -"],
  ["cmd-k cmd-s", "⌘K, ⌘S", "Super K, Super S"],
  ["shift", "⇧", "⇧"],
  ["cmd-escape", "⌘Esc", "Super Esc"],
  ["alt-pageup", "⌥Page Up", "Alt Page Up"],
  ["f5", "F5", "F5"],
  ["ctrl-->", "ctrl-->", "ctrl-->"],
  ["", "", ""],
  [undefined, "", ""],
];

test("MEN-03: formatShortcut writes a binding as the person reads it, in every copy: modifiers in order, chords, secondary, a trailing -, an upper-case letter as Shift", () => {
  for (const [mod, format] of formats)
    for (const [keys, mac, other] of CASES) {
      assert.equal(format(keys, true), mac, `${mod}: ${JSON.stringify(keys)} on macOS`);
      assert.equal(format(keys, false), other, `${mod}: ${JSON.stringify(keys)} elsewhere`);
    }
});

// A menu's rows (mi-0, mi-1, …) as [label, hint].
function hints(root) {
  return findAll(root, (e) => /^mi-\d+$/.test(e.elementId ?? "")).map((r) => {
    const t = texts(r).filter((s) => s.length > 1 || /[⌘⌃⌥⇧]/.test(s));
    return [t[0], t.length > 1 ? t.at(-1) : ""];
  });
}

const KEYS = [
  { section: "global", action: "pane.rename", keys: "cmd-shift-r" },
  { section: "global", action: "pane.split:right", keys: "cmd-d" },
  { section: "global", action: "tab.new", keys: "cmd-t" },
  { section: "global", action: "tab.close", keys: "cmd-alt-w" },
  { section: "global", action: "pane.close", keys: "cmd-alt-w" },
  { section: "layout:Herdr-Roundup", action: "roundup-tabs.close", keys: "cmd-w" },
  { section: "layout:Herdr-Roundup", action: "roundup-tabs.close-pane", keys: "cmd-shift-w" },
];

test("MEN-03: roundup-menu's hints are formatted: ⇧⌘R on macOS, ⇧ Super R elsewhere, none without a binding", () => {
  herdr.set({ keys: KEYS, panes: [pane("p1", "tb1", { terminal: "t1" })], terminals: [terminal("t1")] });
  const menu = () => Object.fromEntries(hints(mount(Menu, { props: { tab: "pane", target: { pane: "p1", terminal: "t1" }, overlay: "o1" } }).render()));
  let rows = menu();
  assert.deepEqual([rows.Rename, rows["Split right"], rows.Zoom], ["⇧⌘R", "⌘D", ""]);
  herdr.set({ window: { platform: "linux", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true } });
  rows = menu();
  assert.deepEqual([rows.Rename, rows["Split right"]], ["⇧ Super R", "Super D"]);
});

test("TAB-20, PAN-132: the tab and pane menus show formatted hints, this layout's binding before the global one", () => {
  herdr.set({
    keys: KEYS,
    shared: { layout: "Herdr-Roundup" },
    panes: [pane("p1", "tb1", { terminal: "t1" })],
    terminals: [terminal("t1")],
  });
  const tabs = Object.fromEntries(hints(mount(Tabs, { props: { menu: { id: "tb1", space: "sp1" }, overlay: "o1" } }).render()));
  assert.deepEqual([tabs.Rename, tabs["New tab"], tabs.Close], ["", "⌘T", "⌘W"]);
  const panes = Object.fromEntries(hints(mount(Pane, { props: { tab: "pane", target: { pane: "p1", terminal: "t1" }, overlay: "o1" } }).render()));
  assert.deepEqual([panes.Rename, panes["Split right"], panes["Close pane"]], ["⇧⌘R", "⌘D", "⇧⌘W"]);
});
