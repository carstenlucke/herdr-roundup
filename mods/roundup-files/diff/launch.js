// What a terminal's argv runs: the program at its first position, also behind Herdr's shell
// launcher, which starts a tab's program (live, Herdr 0.1.21):
//   ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...argv]
// Only that exact form is unwrapped: `bash -c '…' x hunk` runs no hunk. No Herdr imports, and
// none of the tools' (registry.js imports the tools, which import this).

export const LAUNCHER = '"$@"; exec "$0" -li';

// Whether argv is Herdr's shell launcher around a program.
export const launched = (argv) => Array.isArray(argv) && argv.length > 4 && argv[2] === LAUNCHER && argv[3] === argv[0];

// The program's own argv: behind the launcher, or argv itself.
export const unwrap = (argv) => (launched(argv) ? argv.slice(4) : Array.isArray(argv) ? argv : []);

// A path's last part without ".exe" (any case): "/opt/homebrew/bin/hunk" → "hunk".
const base = (p) => String(p ?? "").split(/[\\/]/).pop().replace(/\.exe$/i, "");

// The program argv runs: "" for none.
export const program = (argv) => { const a = unwrap(argv); return a.length ? base(a[0]) : ""; };

// Whether a terminal started with `argv` runs `run`: the same program (argv[0] may be a path),
// the rest the same, alone or behind Herdr's shell launcher.
export function sameRun(argv, run) {
  const a = unwrap(argv);
  return Array.isArray(run) && a.length === run.length && program(a) === program(run) && a.slice(1).every((x, i) => x === run[i + 1]);
}

// `hc get <terminal> --json`'s foreground process as argv, null where it doesn't say.
export function foreground(stdout) {
  try { const a = JSON.parse(stdout)?.foreground?.argv; return Array.isArray(a) && a.length && a.every((x) => typeof x === "string") ? a : null; }
  catch { return null; }
}
