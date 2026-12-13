// delta (dandavison/delta): git's diff through delta as its pager. It reads one diff and ends
// with its pager, so it follows nothing and can't be told anything: each file asked for is a
// run of its own, and the pane showing the last one is replaced. No Herdr imports.

import { program, unwrap } from "./launch.js";

// One git call, set up for this run only (-c): delta as the pager of `git diff`, and an alias
// that runs the diff from git's own shell (Git for Windows brings one). pager.diff beats
// core.pager and the person's `[pager] diff` (even `false`), but not GIT_PAGER: the alias
// unsets that. Git starts the pager through a shell, which takes the backslashes (delta gets
// `--pager=less -R -+F -+X` as one argument), and gives less -F (leave at once when the diff
// fits the screen) where LESS isn't set: the pane would close before it was read, so -F and -X
// are switched back off. The person's own delta settings (side by side, line numbers, theme)
// come from their git config as always.
// No fixed part of the call holds a `"`: on Windows a tab's program runs through PowerShell
// (`& 'git' '…'`), and Windows PowerShell 5.1 hands an argument with a space on in `"…"`
// without guarding a `"` inside it: the pager fell apart (`unknown option: -R`, Windows test
// 2026-12-13). Nor a `'`, which would hang on Herdr doubling it for PowerShell. Only a file's
// name may hold either: it is the person's.
// Against HEAD: staged and unstaged together, as the panel's Changed lists them. A repo
// without a commit has no HEAD (rev-parse ends with 1): then against the empty tree, which
// shows the same; a fatal error (128) stays one. A file git doesn't know yet has no diff
// there: it is compared with nothing (--no-index ends with 1 when they differ). git appends
// the arguments ("$@"), so the fixed `--` stands before a file and after the base (unquoted:
// it holds only an object id from rev-parse or hash-object). The -c values and
// --literal-pathspecs reach the inner git through the environment: paths are from the repo's
// top (-C) and taken as written (a name may hold a "*" or be "HEAD").
const PAGER = "pager.diff=delta --paging=always --pager=less\\ -R\\ -+F\\ -+X";
const ALIAS = "roundup-diff";
const DIFF = `alias.${ALIAS}=!unset GIT_PAGER; b=$(git rev-parse -q --verify HEAD) || { test $? = 1 || exit 1; b=$(git hash-object -t tree --stdin </dev/null) || exit 1; }; exec git diff $b --`;
const NEW = `alias.${ALIAS}=!unset GIT_PAGER; exec git diff --no-index -- /dev/null`;
// The outer git reads the file's name before the alias's `--`: "--help" would be `git help
// roundup-diff`, and an untracked "-" stdin for --no-index. A name with a leading "-" goes as
// "./<name>", the same file from the repo's top.
const path = (file) => (file.startsWith("-") ? `./${file}` : file);

export default {
  id: "delta", name: "delta", bin: "delta",
  missing: "delta isn't available here",
  how: { macos: "brew install git-delta, or see dandavison.github.io/delta", windows: "winget install --id dandavison.delta -e, or see dandavison.github.io/delta", other: "See dandavison.github.io/delta" },
  // Herdr names it after git (key "git", live): a pane counts by how it was started, and in a
  // tab's shell while git runs there (that git may be another one: replacing it asks first).
  roles: ["diff"], programs: [], runs: ["git"],
  // Its own git call, each part at its place: not a marker anywhere in argv (a file may be
  // named so). `hc get` shows it whole while it runs in a tab (live).
  mine: (argv) => {
    const a = unwrap(argv);
    return program(a) === "git" && a[1] === "--literal-pathspecs" && a[2] === "-C" && a[4] === "-c" && a[5] === PAGER
      && a[6] === "-c" && (a[7] === DIFF || a[7] === NEW) && a[8] === ALIAS && a.length <= 10;
  },
  // The repo a run of its own is for: its -C, exactly (a worktree inside the repo is another one).
  topOf: (argv) => { const a = unwrap(argv); return a[2] === "-C" && typeof a[3] === "string" ? a[3] : null; },
  argv: ({ top, file, untracked }) => ["git", "--literal-pathspecs", "-C", top, "-c", PAGER, "-c", file && untracked ? NEW : DIFF, ALIAS, ...(file ? [path(file)] : [])],
  file: "argv", live: false,
};
