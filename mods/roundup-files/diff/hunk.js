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

// The repo's session ids in an answer of `session list --json`: a Set, or null when the answer
// says nothing (none, an error, output that isn't the list). A list without sessions is known
// to be empty: hunk 0.25.0 prints `{"sessions": []}` also when no daemon runs (live), an older
// one "No session daemon is running.". A first hunk must be able to start.
export function listed(r, tops) {
  if (r?.code !== 0) return null;
  const out = String(r.stdout ?? "");
  if (/^\s*(No session daemon is running|No active Hunk sessions)/.test(out)) return new Set();
  try { if (!Array.isArray(JSON.parse(out)?.sessions)) return null; } catch { return null; }
  return new Set(sessionIds(out, tops));
}

// `session list --json`'s answer: { code: null } when there was none (rejected, or boundedExec's
// time ran out).
const list = ({ exec, on }) => exec("hunk", ["session", "list", "--json"], { on, timeout: 5000 }).catch(() => ({ code: null }));

// The session ids the repo has now (for `before`), null when that isn't known.
export const sessionsNow = async (io) => listed(await list(io), io.tops);

// mark: the sessions before a pane opens; null when not known. Taking an unknown list for an
// empty one would take an old session for the new pane's. Asked again (up to three times in
// all) only after an answer that is an error (a busy daemon): one that never came would only
// hold the pane as long again (5 s and a second each), and a newer request waiting behind it.
export async function sessionsBefore(io) {
  for (let i = 0; ; i++) {
    const r = await list(io);
    const s = listed(r, io.tops);
    if (s || i === 2 || io.stop?.() || typeof r?.code !== "number" || r.code === 0) return s;
    await io.sleep(300);
    if (io.stop?.()) return null;
  }
}

export default {
  id: "hunk", name: "hunk", bin: "hunk",
  missing: "hunk isn't available here",
  how: { macos: "npm i -g hunkdiff, brew install hunk, or see hunk.dev", windows: "npm i -g hunkdiff, or see hunk.dev", other: "npm i -g hunkdiff, or see hunk.dev" },
  roles: ["diff"], programs: ["hunk"], runs: ["hunk"],
  // hunk at the program's place: `nvim hunk` is no hunk.
  mine: (argv) => program(argv) === "hunk",
  argv: () => ["hunk", "diff", "--watch"],
  file: "steer", live: true,
  // The sessions there are before a pane opens: the new pane's is the one to steer.
  mark: (io) => sessionsBefore(io),
  steer: (io, { file, mark, wait }) => steer({ ...io, file, before: mark, wait }),
};
