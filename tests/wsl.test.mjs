// node --test 'tests/*.test.mjs'
// Herdr on Windows with a WSL distribution as this computer (Herdr 0.1.19, `settings().wsl`): exec
// runs in Linux and files have Linux paths, so roundup-files and roundup-preview take Linux's
// ways there; only opening and revealing go to Windows, through Explorer. No Windows here: the
// Explorer script runs in this sh, with stand-ins for wslpath and explorer.exe on its PATH.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { herdr, reset } from "./support/harness.mjs";

const { hostSystem } = await import("../mods/roundup-files/paths.js");
const { listDir, diskSearch } = await import("../mods/roundup-files/disk.js");
const git = await import("../mods/roundup-files/git.js");
const { openExternal, revealExternal, WSL_EXPLORER } = await import("../mods/roundup-files/actions.js");
const { gitReason, listNote, GIT_FAILED } = await import("../mods/roundup-files/panel-text.js");
const { commands, revealLabel, systemOf } = await import("../mods/roundup-preview/platform.js");
const { programs } = await import("../mods/roundup-preview/programs.js");
const { cacheDir, systemHere } = await import("../mods/roundup-preview/host.js");
const { localPath, native } = await import("../mods/roundup-preview/paths.js");

beforeEach(reset);
const WINDOWS = () => ({ ...herdr.stub.window, platform: "windows" });
const withWsl = () => herdr.set({ window: WINDOWS(), settings: { ...herdr.stub.settings, wsl: "Ubuntu" } });

test("FIL-117: hostSystem is \"wsl\" only on Windows with a distribution; the preview's systemOf follows it, a file on another machine stays remote", () => {
  assert.equal(hostSystem("windows", "Ubuntu"), "wsl");
  for (const [platform, wsl] of [["windows", undefined], ["windows", ""], ["macos", "Ubuntu"], ["linux", null]]) assert.equal(hostSystem(platform, wsl), platform);
  assert.equal(systemOf("windows", null, "Ubuntu"), "wsl");
  assert.equal(systemOf("windows", "vps", "Ubuntu"), "remote");
  assert.equal(systemOf("macos", null), "macos");
  herdr.set({ window: WINDOWS() });
  assert.equal(systemHere(null), "windows");
  withWsl();
  assert.equal(systemHere(null), "wsl");
  // Linux paths, as Linux writes them, and Linux's programs for previews.
  assert.equal(localPath("//home/me/x", "wsl"), "/home/me/x");
  assert.equal(native("/home/me/x", "wsl"), "/home/me/x");
  assert.equal(programs("wsl"), programs("linux"));
  assert.equal(revealLabel("wsl"), "Show in Explorer");
});

test("FIL-117: with WSL the folder is listed with sh and searched from disk; on Windows itself through PowerShell", async () => {
  const dir = mkdtempSync(join(tmpdir(), "roundup-wsl-"));
  writeFileSync(join(dir, "a.txt"), "");
  mkdirSync(join(dir, "sub"));
  withWsl();
  const { entries } = await listDir(dir, null);
  assert.deepEqual(entries.map((e) => [e.name, e.dir]).sort(), [["a.txt", false], ["sub", true]]);
  assert.ok(herdr.calls("exec").every(([cmd]) => cmd === "sh"), "no PowerShell in the distribution");
  assert.equal(diskSearch(null), true);
  herdr.clear();
  herdr.set({ settings: { ...herdr.stub.settings, wsl: undefined } });
  herdr.onExec((c) => (c.command === "powershell" ? { stdout: "[]" } : undefined));
  await listDir("C:\\w", null).catch(() => null);
  assert.equal(herdr.calls("exec")[0][0], "powershell");
  assert.equal(diskSearch(null), false);
});

test("FIL-118: with WSL runGit runs the distribution's git only, never Git for Windows' places", async () => {
  const fresh = await import("../mods/roundup-files/git.js?wsl");
  withWsl();
  herdr.set({ home: "/home/me" });
  herdr.failExec(() => true);
  await assert.rejects(fresh.runGit(["status"], "/home/me/repo", null));
  assert.deepEqual(herdr.calls("exec").map(([cmd]) => cmd), ["git"]);
});

test("FIL-119: readGit tells git's own \"no repo\" (128) from a git that didn't start (127) and a folder it couldn't enter (any other code); search's reason and Changed's note say which", async () => {
  const dir = mkdtempSync(join(tmpdir(), "roundup-wsl-git-"));
  const answer = (code, stderr) => herdr.onExec((c) => (c.args.includes("rev-parse") ? { code, stderr } : undefined), { times: 1 });
  const says = (g) => [g.repo, g.missing, g.failed, gitReason(g), listNote({ root: dir, view: "changed", git: g, query: "" }, [])];
  answer(128, "fatal: not a git repository (or any of the parent directories): .git\n");
  let g = await git.readGit(dir, null);
  assert.deepEqual(says(g), [false, false, false, "Not a git repository", "Not a git repository"]);
  answer(127, "env: 'git': No such file or directory\n");
  g = await git.readGit(dir, null);
  assert.deepEqual(says(g), [false, true, false, "Git not found", "Git not found"]);
  // Herdr 0.1.20: with WSL a program runs behind a cd into its folder, which fails on its own.
  answer(2, "sh: 1: cd: can't cd to /home/me/gone\n");
  g = await git.readGit(dir, null);
  assert.deepEqual(says(g), [false, false, true, GIT_FAILED, GIT_FAILED]);
});

// A folder with stand-ins: wslpath -w writes a guest path as Windows does, explorer.exe logs its
// arguments one per line and ends with 1, as Explorer does.
function standIns({ explorer = true } = {}) {
  const bin = mkdtempSync(join(tmpdir(), "roundup-wsl-bin-")), log = join(bin, "explorer.log");
  const put = (name, body) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  put("wslpath", `[ "$1" = -w ] || exit 2; printf '%s\\n' "\\\\\\\\wsl.localhost\\\\Ubuntu$(printf %s "$2" | tr / '\\\\')"`);
  if (explorer) put("explorer.exe", `for a do printf '%s\\n' "$a"; done >> '${log}'; exit 1`);
  const run = ([program, args]) => spawnSync(program, args, { env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
  return { bin, run, args: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(0, -1) : []) };
}

test("FIL-120, MNU-07: with WSL, Open and Reveal hand Explorer the path in Windows' form, Reveal with /select, as its own argument; in both copies", () => {
  const file = join(mkdtempSync(join(tmpdir(), "roundup-wsl-open-")), "my file.md");
  writeFileSync(file, "");
  const win = `\\\\wsl.localhost\\Ubuntu${file.replaceAll("/", "\\")}`;
  const preview = commands("wsl", new Set());
  for (const [label, open, reveal] of [
    ["roundup-files", ["sh", ["-c", WSL_EXPLORER, "open", file]], ["sh", ["-c", WSL_EXPLORER, "reveal", file, "/select,"]]],
    ["roundup-preview", preview.open(file), preview.reveal(file)],
  ]) {
    const s = standIns();
    const o = s.run(open);
    assert.equal(o.status, 0, `${label}: Explorer's 1 is no failure`);
    const r = s.run(reveal);
    assert.equal(r.status, 0, `${label}: ${r.stderr}`);
    assert.deepEqual(s.args(), [win, "/select,", win], label);
  }
});

test("FIL-120, MNU-07: with WSL a gone file and Windows out of reach (interop off) are said, and Explorer isn't started", () => {
  const gone = "/nowhere/x.md";
  const s = standIns();
  const r = s.run(["sh", ["-c", WSL_EXPLORER, "open", gone]]);
  assert.deepEqual([r.status, r.stderr.trim(), s.args()], [1, "This file is gone", []]);
  const p = s.run(commands("wsl", new Set()).reveal(gone));
  assert.deepEqual([p.status, p.stderr.trim()], [1, "This file is gone"]);
  const off = standIns({ explorer: false });
  const o = off.run(["sh", ["-c", WSL_EXPLORER, "open", "/"]]);
  assert.deepEqual([o.status, o.stderr.trim()], [1, "Windows can't be reached from WSL: is its interop off?"]);
});

test("MNU-07: with WSL Open in editor takes the distribution's $VISUAL or $EDITOR, else Windows' default app through Explorer", () => {
  const file = join(mkdtempSync(join(tmpdir(), "roundup-wsl-edit-")), "x.md");
  writeFileSync(file, "");
  const editor = commands("wsl", new Set()).editor(file);
  assert.deepEqual(editor[1].slice(-2), [file, "explorer.exe"]);
  const s = standIns();
  // A login shell that knows no editor: its -lc prints nothing.
  writeFileSync(join(s.bin, "noeditor"), "#!/bin/sh\nexit 0\n"); chmodSync(join(s.bin, "noeditor"), 0o755);
  const r = spawnSync(editor[0], editor[1], { env: { PATH: `${s.bin}:/usr/bin:/bin`, SHELL: join(s.bin, "noeditor") }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(s.args(), [`\\\\wsl.localhost\\Ubuntu${file.replaceAll("/", "\\")}`]);
});

test("VW-30: with WSL the cache is the Herdr home in Linux's form, asked of wslpath once; on Windows itself the home with /", async () => {
  herdr.set({ window: WINDOWS(), appHome: "C:\\Users\\me\\.config\\herdr-app" });
  assert.equal(await cacheDir(), "C:/Users/me/.config/herdr-app/data/roundup-preview");
  assert.deepEqual(herdr.calls("exec"), []);
  withWsl();
  herdr.onExec((c) => (c.command === "wslpath" ? { stdout: "/mnt/c/Users/me/.config/herdr-app\n" } : undefined));
  assert.equal(await cacheDir(), "/mnt/c/Users/me/.config/herdr-app/data/roundup-preview");
  assert.equal(await cacheDir(), "/mnt/c/Users/me/.config/herdr-app/data/roundup-preview");
  assert.deepEqual(herdr.calls("exec"), [["wslpath", ["-u", "C:\\Users\\me\\.config\\herdr-app"], {}]]);
});

test("VW-30: with WSL a home wslpath can't turn into a Linux path is an error, not a cache in the wrong place", async () => {
  withWsl();
  herdr.set({ appHome: "D:\\other-home" });
  herdr.onExec((c) => (c.command === "wslpath" ? { code: 1, stderr: "wslpath: D:\\other-home: Invalid argument\n" } : undefined));
  await assert.rejects(cacheDir(), /Invalid argument/);
});

test("FIL-120: openExternal and revealExternal with WSL run the Explorer script and say its error", async () => {
  withWsl();
  herdr.onExec(() => ({ code: 0 }));
  await openExternal("/home/me/a.md");
  await revealExternal("/home/me/a.md");
  assert.deepEqual(herdr.calls("exec").map(([cmd, args]) => [cmd, args.slice(2)]), [["sh", ["open", "/home/me/a.md"]], ["sh", ["reveal", "/home/me/a.md", "/select,"]]]);
  herdr.onExec(() => ({ code: 1, stderr: "This file is gone\n" }));
  await assert.rejects(openExternal("/home/me/a.md"), /This file is gone/);
  await assert.rejects(revealExternal("/home/me/a.md"), /This file is gone/);
});

