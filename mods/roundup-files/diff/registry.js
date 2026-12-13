// The review tools, one file each (as roundup-pane's context strategies): a new tool is one
// file here, one line in TOOLS, and one choice in the layout's `diff_tool` option
// (tests/diff.test.mjs keeps the two in step).
//
// A tool says:
//   id, name   its value in the layout's option and in commands; its name for people
//   bin        the program a machine must have (`<bin> --version` ends with 0); Roundup
//              installs none: `missing` and `how` are what a toast says where it isn't.
//              `missing` doesn't say "installed": the question can't tell a tool not there
//              from one that doesn't start (hunk on Windows ARM64, its Bun). `how`: per
//              system, { macos, windows, other } (howTo picks one)
//   roles      "diff": shows the working tree's changes; "git": a git client
//   programs   what Herdr calls the running program: a pane someone started by hand counts
//   runs       what Herdr calls the program of a run Roundup started: in a tab, behind Herdr's
//              shell, the pane counts only while one of these runs there (launch.js)
//   mine(argv) whether a terminal started with argv is one Roundup opened for this tool: the
//              tool at the program's place (launch.js's program), alone or behind the shell
//   topOf(argv) optional: the repo's top a run started with argv is for, where the run names it
//              (delta's -C): then a pane counts for a repo only with exactly that top
//   argv({ top, file, untracked })  the program to run: for the repo's changes, or (only
//              with file "argv") for one file's, `file` from the repo's top with "/"
//   file       how a file asked for is shown: "steer" (the running pane is told: `steer`),
//              "argv" (a run of its own: the pane showing the last one is replaced), or
//              null (not at all: the pane only opens)
//   live       whether a running pane follows the working tree by itself
//   mark(io)   optional, before a pane opens: what `steer` needs to tell the new pane apart;
//              null when that couldn't be learned (then the new pane is told nothing)
//   steer(io, { file, mark, wait })  with file "steer": "shown", "missing" (the tool doesn't
//              list the file), "none" (no running pane answered) or "stopped" (io.stop() said
//              the request was overtaken). Without a file: waits for the new pane to answer.
//              io: { exec, sleep, now, on, tops, stop }
//
// The order is Automatic's: the first one installed. hunk shows the file and follows it,
// delta shows the file, lazygit follows but leaves picking the file to the person.

import hunk from "./hunk.js";
import delta from "./delta.js";
import lazygit from "./lazygit.js";

export const TOOLS = [hunk, delta, lazygit];
export const AUTO = "auto";

// How to get `tool` on `system` (paths.js's hostSystem; null: another machine, whose system
// isn't known here): macOS's and Windows' own ways, else (Linux, WSL, another machine) where
// to look. On Windows Herdr finds a program installed after it started only once it starts
// again: exec runs with the PATH it started with (Windows test 2026-12-13).
export const RESTART = "Restart Herdr if it doesn't find it once installed.";
export function howTo(tool, system) {
  const s = system === "macos" || system === "windows" ? system : "other";
  return s === "windows" ? `${tool.how[s]}. ${RESTART}` : tool.how[s];
}

export const byId = (id, list = TOOLS) => list.find((t) => t.id === id) ?? null;
export const withRole = (role, list = TOOLS) => list.filter((t) => t.roles.includes(role));

// Which tool shows a diff: the one chosen (a tool's id; anything else is Automatic) when the
// machine has it, else the first it has. `has(tool)`: true, false or undefined (not known).
// `instead`: the chosen tool the machine lacks, when another stands in for it.
export function choose(choice, has, list = TOOLS) {
  const all = withRole("diff", list), want = all.find((t) => t.id === choice) ?? null;
  const tool = (want && has(want) === true ? want : null) ?? all.find((t) => has(t) === true) ?? null;
  return { tool, want, instead: want && tool && tool !== want ? want : null };
}
