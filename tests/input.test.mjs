// node --test 'tests/*.test.mjs' (Node 22.15 or later: it loads the mods' files as ES modules without a package.json).
// roundup-files' clicks and keys: the context menu, the keyboard menu, the cursor's moves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { menuItems, menuHeight, keyMenuAt, menuKey, moveIndex, clickAction, spaceAction, diffKey, scriptRel, ROW } from "../mods/roundup-files/input.js";

const ids = (groups) => groups.map((g) => g.map(([id]) => id));
const file = { dir: false, gone: false, local: true }, remote = { dir: false, gone: false, local: false };
const folder = { dir: true, gone: false, local: true }, gone = { dir: false, gone: true, local: true };

test("menuItems per local file, remote file, folder and deleted file", () => {
  assert.deepEqual(ids(menuItems(file, true)), [["float", "tab", "preview", "open", "reveal"], ["copy-rel", "copy-abs"], ["send"]]);
  assert.deepEqual(ids(menuItems(remote, true)), [["float", "tab", "preview"], ["copy-rel", "copy-abs"], ["send"]]);
  assert.deepEqual(ids(menuItems(folder, true)), [["reveal"], ["copy-rel", "copy-abs"], ["send"]]);
  assert.deepEqual(ids(menuItems(gone, true)), [["copy-rel", "copy-abs"], ["send"]]);
  assert.deepEqual(ids(menuItems({ ...folder, local: false }, true)), [["copy-rel", "copy-abs"], ["send"]]);
});

test("menuItems in a repo: a changed file's diff entries and lazygit; a folder and an unchanged file get lazygit only", () => {
  const changed = { ...file, repo: true, changed: true };
  assert.deepEqual(ids(menuItems(changed, true)), [["float", "tab", "preview", "open", "reveal"], ["diff", "diff-tab", "lazygit"], ["copy-rel", "copy-abs"], ["send"]]);
  assert.deepEqual(ids(menuItems({ ...gone, repo: true, changed: true }, true)), [["diff", "diff-tab", "lazygit"], ["copy-rel", "copy-abs"], ["send"]], "a deleted file has a diff");
  assert.deepEqual(ids(menuItems({ ...file, repo: true, changed: false }, true))[1], ["lazygit"]);
  assert.deepEqual(ids(menuItems({ ...folder, repo: true, changed: true }, true))[1], ["lazygit"]);
  assert.deepEqual(ids(menuItems({ ...file, repo: false, changed: true }, true)), ids(menuItems(file, true)), "outside a repo nothing is added");
});

test("menuItems: an entry whose tool the machine lacks says why, as its third part", () => {
  const why = (m) => Object.fromEntries(menuItems(m, true)[1].map(([id, , off]) => [id, off]));
  const changed = { ...file, repo: true, changed: true };
  assert.deepEqual(why(changed), { diff: undefined, "diff-tab": undefined, lazygit: undefined }, "not asked yet: nothing is dimmed");
  assert.deepEqual(why({ ...changed, diff: true, git: true }), { diff: undefined, "diff-tab": undefined, lazygit: undefined });
  const off = why({ ...changed, diff: false, git: false });
  assert.match(off.diff, /No diff tool is available here/, "not \"installed\": the question can't tell");
  assert.equal(off["diff-tab"], off.diff);
  assert.match(off.lazygit, /lazygit isn't available here/);
  assert.equal(menuHeight(menuItems(changed, true)), 28 * 11 + 9 * 3 + 10);
});

test("Space: in Changed a file's diff (with Shift in a tab), elsewhere the floating window; a folder opens", () => {
  const f = { rel: "a.ts", dir: false }, no = () => false, yes = () => true;
  assert.equal(spaceAction(f, "changed", false, no), "diff");
  assert.equal(spaceAction(f, "changed", true, no), "diffTab");
  assert.equal(spaceAction({ ...f, gone: true }, "changed", false, no), "diff", "a deleted file's diff");
  assert.equal(spaceAction(f, "changed", false, yes), "diff", "never the floating window in Changed");
  assert.equal(spaceAction(f, "all", false, no), "openFloat");
  assert.equal(spaceAction(f, "all", true, no), "openFloat");
  assert.equal(spaceAction(f, "all", false, yes), "closeFloat");
  assert.equal(spaceAction({ ...f, gone: true }, "all", false, no), "activate");
  assert.equal(spaceAction({ rel: "src", dir: true }, "changed", false, no), "activate");
  assert.equal(spaceAction({ rel: "src", dir: true }, "all", false, no), "activate");
});

test("d: a changed file's diff in both views (with Shift in a tab); in Changed without a file all changes; without a change nothing opens; a folder or no row in All isn't the panel's", () => {
  const f = { rel: "a.ts", dir: false }, dir = { rel: "src", dir: true };
  for (const view of ["changed", "all"]) {
    assert.equal(diffKey(f, view, true, 3, false), "diff", view);
    assert.equal(diffKey(f, view, true, 3, true), "diffTab", view);
    assert.equal(diffKey({ ...f, gone: true }, view, true, 3, false), "diff", `${view}: a deleted file's diff`);
  }
  // Changed, no file under the cursor: the pane for them all, if there are any.
  assert.equal(diffKey(null, "changed", false, 3, false), "diffAll");
  assert.equal(diffKey(null, "changed", false, 3, true), "diffAllTab");
  assert.equal(diffKey(dir, "changed", true, 3, false), "diffAll", "a folder has no diff of its own");
  assert.equal(diffKey(null, "changed", false, 0, false), "none");
  assert.equal(diffKey(null, "changed", false, 0, true), "none");
  // All: only a file with a change.
  assert.equal(diffKey(f, "all", false, 3, false), "none", "an unchanged file while others changed");
  assert.equal(diffKey(f, "all", false, 0, true), "none");
  assert.equal(diffKey(dir, "all", true, 3, false), null);
  assert.equal(diffKey(null, "all", false, 3, false), null);
});

test("Reveal is \"Reveal in Finder\" on macOS, else \"Show in folder\"", () => {
  const reveal = (mac) => menuItems(file, mac)[0].find(([id]) => id === "reveal")[1];
  assert.equal(reveal(true), "Reveal in Finder");
  assert.equal(reveal(false), "Show in folder");
});

test("menuHeight is 28 per entry, 9 per divider and 10 of padding", () => {
  assert.equal(menuHeight(menuItems(file, true)), 28 * 8 + 9 * 2 + 10);
  assert.equal(menuHeight(menuItems(gone, true)), 28 * 3 + 9 + 10);
});

test("The keyboard menu hangs below its row, and above it where it doesn't fit", () => {
  const k = (row, m = file) => ({ m, row, depth: 1 });
  const tall = menuHeight(menuItems(file)) + 4;
  // Not measured yet.
  assert.equal(keyMenuAt(k(0), 5, null, 1), null);
  // A long list, the row centred: below it.
  const h = 1000;
  const below = keyMenuAt(k(50), 200, h + 4, 1);
  assert.equal(below.up, undefined);
  assert.equal(below.left, 4 + 8 + 14 + 18);
  assert.equal(below.top, Math.round(h / 2 - ROW / 2) + ROW);
  // The last row of a long list sits at the bottom: above it.
  const last = keyMenuAt(k(199), 200, h + 4, 1);
  assert.equal(last.up, true);
  assert.equal(last.top, h - ROW);
  // A short list can't scroll: the row stays where it is.
  assert.deepEqual(keyMenuAt(k(0), 3, h + 4, 1), { top: ROW, left: 44 });
  assert.ok(ROW + ROW + tall <= h);
  // Herdr's zoom makes the measured height larger than the mod's.
  assert.deepEqual(keyMenuAt(k(0), 3, 2 * (h + 4), 2), { top: ROW, left: 44 });
  assert.equal(keyMenuAt(k(0), 3, 2 * (ROW + tall), 2).up, true);
});

test("Keyboard menu keys: ↑↓/Tab wrap; Home/End/PgUp/PgDn go to the ends; Enter/Space run; Esc/←/Menu/Shift-F10 close", () => {
  assert.deepEqual(menuKey(0, 5, "down"), { at: 1 });
  assert.deepEqual(menuKey(4, 5, "down"), { at: 0 });
  assert.deepEqual(menuKey(4, 5, "tab"), { at: 0 });
  assert.deepEqual(menuKey(0, 5, "up"), { at: 4 });
  assert.deepEqual(menuKey(3, 5, "home"), { at: 0 });
  assert.deepEqual(menuKey(3, 5, "pageup"), { at: 0 });
  assert.deepEqual(menuKey(1, 5, "end"), { at: 4 });
  assert.deepEqual(menuKey(1, 5, "pagedown"), { at: 4 });
  assert.deepEqual(menuKey(2, 5, "enter"), { run: 2 });
  assert.deepEqual(menuKey(2, 5, "space"), { run: 2 });
  for (const key of ["escape", "left", "menu"]) assert.deepEqual(menuKey(2, 5, key), { close: true }, key);
  assert.deepEqual(menuKey(2, 5, "f10", true), { close: true });
  assert.deepEqual(menuKey(2, 5, "f10", false), {});
  assert.deepEqual(menuKey(2, 5, "x"), {});
});

test("move: ↑↓ ±1, PgUp/PgDn ±10, Home/End to the ends, clamped", () => {
  assert.equal(moveIndex(20, 5, 1), 6);
  assert.equal(moveIndex(20, 5, -1), 4);
  assert.equal(moveIndex(20, 5, 10), 15);
  assert.equal(moveIndex(20, 15, 10), 19);
  assert.equal(moveIndex(20, 5, -10), 0);
  assert.equal(moveIndex(20, 5, -20), 0); // Home
  assert.equal(moveIndex(20, 5, 20), 19); // End
});

test("move with nothing selected: down and Home start at the top, up and End at the bottom", () => {
  assert.equal(moveIndex(20, -1, 1), 0);
  assert.equal(moveIndex(20, -1, -20), 0);
  assert.equal(moveIndex(20, -1, -1), 19);
  assert.equal(moveIndex(20, -1, 20), 19);
  assert.equal(moveIndex(20, -1, 10), 9);
  assert.equal(moveIndex(1, -1, -1), 0);
});

test("A single click on a file only moves the cursor and lets an open window follow", () => {
  const never = () => { throw new Error("floats isn't asked on a single click"); };
  assert.deepEqual(clickAction({ rel: "a.md", dir: false }, 1, false, never), ["follow"]);
  assert.deepEqual(clickAction({ rel: "a.md", dir: false }, 1, true, never), ["stopFollow"]);
});

test("A double-click floats the file, unless the window shows it; with Cmd it opens a tab and closes such a window", () => {
  const r = { rel: "a.md", dir: false };
  assert.deepEqual(clickAction(r, 2, false, () => false), ["openFloat"]);
  assert.deepEqual(clickAction(r, 2, false, () => true), []);
  assert.deepEqual(clickAction(r, 2, true, () => false), ["openPreview"]);
  assert.deepEqual(clickAction(r, 2, true, () => true), ["closeFloat", "openPreview"]);
  assert.deepEqual(clickAction(r, 3, false, () => false), []);
});

test("A folder or a deleted file acts on the first press only", () => {
  assert.deepEqual(clickAction({ rel: "src", dir: true }, 1, false), ["activate"]);
  assert.deepEqual(clickAction({ rel: "src", dir: true }, 2, false), []);
  assert.deepEqual(clickAction({ rel: "x", dir: false, gone: true }, 1, true), ["activate"]);
  assert.deepEqual(clickAction({ rel: "x", dir: false, gone: true }, 2, true), []);
});

test("scriptRel takes a path below the shown folder and refuses the rest", () => {
  for (const rel of ["notes.md", "sub/a.md", "sub\\a.md", ".x", "..x", "a..b", "name with space "]) assert.equal(scriptRel(rel), rel, rel);
  for (const rel of ["", "/etc/passwd", "\\x", "\\\\server\\share\\x", "C:x", "c:\\x", "..", "../x", "a/../b", "a\\..\\b", "a/..", null, undefined])
    assert.equal(scriptRel(rel), null, String(rel));
});
