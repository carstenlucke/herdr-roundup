// hunk (hunk.dev): one pane per repo, which follows the working tree (--watch, new files
// included) and is told which file to show through hunk's session daemon. No Herdr imports.

import { program } from "./launch.js";

const trim = (p) => String(p ?? "").replace(/[\\/]+$/, "");

// The ids of the sessions `hunk session list --json` names for the repo. Anything else it
// printed (no daemon, an older hunk's form) is no session.
export function sessionIds(stdout, tops) {
  let list;
  try { list = JSON.parse(stdout)?.sessions; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const want = tops.map(trim).filter(Boolean);
  return list.filter((s) => s && typeof s.sessionId === "string" && want.includes(trim(s.repoRoot))).map((s) => s.sessionId);
}

export const navigateArgs = (id, file) => ["session", "navigate", id, "--file", file, "--hunk", "1", "--json"];

// Steers the repo's sessions to `file`: "shown" when one went there, "missing" when none of
// them lists the file, "none" without a session. `before`: the ids known before a pane was
// opened; then only a new one counts. `wait` ms: for a session to register, or a watching one
// to take the file in. Every session of the repo is steered: which pane each one is in isn't
// known here. Without a file it only waits for a session: "shown" once one is there.
// `stop()`: the request was overtaken by a newer one (diff/flow.js): "stopped", asked before
// each round, before navigating and before trying again; a navigate under way is awaited, not
// repeated. A session that registered is left to the newer request, which finds the pane.
export async function steer({ exec, sleep, on, tops, file, before = null, wait = 0, now = Date.now, stop = () => false }) {
  const until = now() + wait;
  for (;;) {
    if (stop()) return "stopped";
    const r = await exec("hunk", ["session", "list", "--json"], { on, timeout: 5000 }).catch(() => null);
    let ids = r?.code === 0 ? sessionIds(r.stdout, tops) : [];
    if (before) ids = ids.filter((id) => !before.has(id));
    let state = "none";
    if (ids.length) {
      if (file == null) return "shown";
      if (stop()) return "stopped";
      const went = await Promise.all(ids.map((id) => exec("hunk", navigateArgs(id, file), { on, timeout: 5000 }).then((x) => x?.code === 0, () => false)));
      if (went.some(Boolean)) return "shown";
      state = "missing";
    }
    if (stop()) return "stopped";
    if (now() >= until) return state;
    await sleep(300);
  }
}

// The session ids the repo has now (for `before`).
export async function sessionsNow({ exec, on, tops }) {
  const r = await exec("hunk", ["session", "list", "--json"], { on, timeout: 5000 }).catch(() => null);
  return new Set(r?.code === 0 ? sessionIds(r.stdout, tops) : []);
}

export default {
  id: "hunk", name: "hunk", bin: "hunk",
  missing: "hunk isn't installed here", how: "npm i -g hunkdiff, brew install hunk, or see hunk.dev",
  roles: ["diff"], programs: ["hunk"], runs: ["hunk"],
  // hunk at the program's place: `nvim hunk` is no hunk.
  mine: (argv) => program(argv) === "hunk",
  argv: () => ["hunk", "diff", "--watch"],
  file: "steer", live: true,
  // The sessions there are before a pane opens: the new pane's is the one to steer.
  mark: (io) => sessionsNow(io),
  steer: (io, { file, mark, wait }) => steer({ ...io, file, before: mark, wait }),
};
