// node --test 'tests/*.test.mjs' (Node 22.15 or later).
// roundup-files' delta run (diff/delta.js) against real git repos in temp folders: what the git call
// it starts prints. Without a terminal git starts no pager, so delta isn't needed here; that the
// pager beats GIT_PAGER and the person's pager.diff needs a terminal (FIL-132, live check).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tempDir, cleanup, git, write, repo, commit } from "./support/git-repo.mjs";
import { byId } from "../mods/roundup-files/diff.js";

after(cleanup);

const DELTA = byId("delta");
// The run as Herdr would start it, its output without a terminal, and its exit code. GIT_PAGER is
// set as a person may have it: the run doesn't need it unset.
function show(top, file = null, untracked = false) {
  const [cmd, ...args] = DELTA.argv({ top, file, untracked });
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, GIT_PAGER: "cat" } });
  return { out: r.stdout, err: r.stderr, code: r.status };
}
// The files a diff names.
const named = (out) => [...out.matchAll(/^diff --git a\/(.*) b\//gm)].map((m) => m[1]).sort();

test("delta's run before the first commit: against the empty tree, a file and all of them", () => {
  for (const format of ["sha1", "sha256"]) {
    const dir = tempDir(`roundup-delta-${format}-`);
    git(dir, "init", "-q", `--object-format=${format}`);
    write(dir, { "a.txt": "a\n", "b.txt": "b\n" });
    git(dir, "add", "a.txt", "b.txt");
    const one = show(dir, "a.txt");
    assert.equal(one.code, 0, `${format}: ${one.err}`);
    assert.deepEqual(named(one.out), ["a.txt"], format);
    assert.match(one.out, /^\+a$/m);
    assert.deepEqual(named(show(dir).out), ["a.txt", "b.txt"], `${format}: all changes`);
  }
});

// Windows allows no "*" in a file's name: there the name with * is left out, the rest runs.
const STAR = process.platform !== "win32";

test("delta's run against HEAD: staged and unstaged together, a name with * or named HEAD as written", () => {
  const star = (files) => (STAR ? files : Object.fromEntries(Object.entries(files).filter(([k]) => !k.includes("*"))));
  const dir = repo(star({ "kept.txt": "k\n", "a*.txt": "1\n", "ab.txt": "1\n", "HEAD": "h\n" }));
  write(dir, { "new.txt": "n\n" });
  git(dir, "add", "new.txt");
  write(dir, star({ "new.txt": "n\nmore\n", "a*.txt": "2\n", "ab.txt": "2\n", "HEAD": "h2\n" }));
  const am = show(dir, "new.txt");
  assert.equal(am.code, 0, am.err);
  assert.match(am.out, /^\+n$/m, "AM: what was staged");
  assert.match(am.out, /^\+more$/m, "AM: and what changed after");
  if (STAR) assert.deepEqual(named(show(dir, "a*.txt").out), ["a*.txt"], "* is no pattern");
  assert.deepEqual(named(show(dir, "HEAD").out), ["HEAD"], "a file named HEAD is no revision");
  assert.deepEqual(named(show(dir).out), STAR ? ["HEAD", "a*.txt", "ab.txt", "new.txt"] : ["HEAD", "ab.txt", "new.txt"]);
});

test("delta's run on a name with a leading -: the file, not an option or stdin", () => {
  const dir = repo({ "--help": "h\n", "kept.txt": "k\n" });
  write(dir, { "--help": "h2\n", "-": "dash\n", "-new": "n\n" });
  const tracked = show(dir, "--help");
  assert.equal(tracked.code, 0, tracked.err);
  assert.deepEqual(named(tracked.out), ["--help"], "not `git help roundup-diff`");
  assert.match(tracked.out, /^\+h2$/m);
  const dash = show(dir, "-", true);
  assert.equal(dash.code, 1, dash.err);
  assert.match(dash.out, /^\+dash$/m, "the file named -, not stdin");
  assert.match(show(dir, "-new", true).out, /^\+n$/m);
  const fresh = repo({ "kept.txt": "k\n" });
  write(fresh, { "--help": "u\n" });
  const untracked = show(fresh, "--help", true);
  assert.equal(untracked.code, 1, untracked.err);
  assert.match(untracked.out, /^\+u$/m, "untracked --help: the file");
  assert.deepEqual(DELTA.argv({ top: dir, file: "--help" }).at(-1), "./--help");
  assert.equal(DELTA.mine(DELTA.argv({ top: dir, file: "--help" })), true);
});

test("delta's run on a file git doesn't know: compared with nothing; outside a repo: an error, no diff", () => {
  const dir = repo({ "kept.txt": "k\n" });
  write(dir, { "sub/new.txt": "fresh\n" });
  const r = show(dir, "sub/new.txt", true);
  assert.equal(r.code, 1, "--no-index ends with 1 when the two differ");
  assert.match(r.out, /^\+fresh$/m);
  assert.deepEqual(show(dir).out, "", "nothing changed that git knows");
  const plain = tempDir("roundup-delta-plain-");
  const out = show(plain, "a.txt");
  assert.notEqual(out.code, 0, "rev-parse's fatal 128 isn't taken for a repo without a commit");
  assert.equal(out.out, "");
});
