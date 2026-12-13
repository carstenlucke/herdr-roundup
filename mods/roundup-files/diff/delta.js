// delta (dandavison/delta): git's diff through delta as its pager. It reads one diff and ends
// with its pager, so it follows nothing and can't be told anything: each file asked for is a
// run of its own, and the pane showing the last one is replaced. No Herdr imports.

import { program, unwrap } from "./launch.js";

// Git starts the pager through a shell, which takes the quotes. Git gives less -F (leave at
// once when the diff fits the screen) where LESS isn't set: the pane would close before it
// was read, so -F and -X are switched back off. The user's own delta settings (side by side,
// line numbers, theme) come from their git config as always.
const PAGER = 'core.pager=delta --paging=always --pager="less -R -+F -+X"';

export default {
  id: "delta", name: "delta", bin: "delta",
  missing: "delta isn't installed here", how: "brew install git-delta, or see dandavison.github.io/delta",
  // Herdr names it after git (key "git", live): a pane counts by how it was started, and in a
  // tab's shell while git runs there (that git may be another one: replacing it asks first).
  roles: ["diff"], programs: [], runs: ["git"],
  // Its own git call, the pager at its place: not a marker anywhere in argv (a file may be
  // named so).
  mine: (argv) => { const a = unwrap(argv); return program(a) === "git" && a[4] === "-c" && a[5] === PAGER && a[6] === "diff"; },
  // Against HEAD: staged and unstaged together, as the panel's Changed lists them. A file git
  // doesn't know yet has no diff there: it is compared with nothing. Paths are from the repo's
  // top (-C) and taken as written (a name may hold a "*").
  argv: ({ top, file, untracked }) => ["git", "--literal-pathspecs", "-C", top, "-c", PAGER, "diff",
    ...(!file ? ["HEAD"] : untracked ? ["--no-index", "--", "/dev/null", file] : ["HEAD", "--", file])],
  file: "argv", live: false,
};
