// What a terminal's argv runs: the program at its first position, also behind Herdr's shell
// launcher, which starts a tab's program in the person's shell and keeps that shell when the
// program ends. Herdr builds it as (`unix_agent_argv`, window.rs, Herdr 0.1.21; the zsh one on
// macOS live):
//   [<sh>, "-lic", '"$@"; exec "$0" -li', <sh>, ...argv]                 sh bash zsh dash ksh
//   [<fish>, "-lic", "command $argv[2..]; exec $argv[1] -li", <fish>, ...argv]       fish
// with -lic/-li on macOS and under WSL, -ic/-i on Linux. Only those exact forms are unwrapped:
// `bash -c '…' x hunk` runs no hunk, nor does a pair taken across (-lic with the -i script),
// fish's script in a POSIX shell or the other way round, or a shell that names another after
// its script. Left out on purpose (Windows without WSL gets no mechanism of its own, decided
// 2026-12-13): PowerShell's `-NoExit -Command "& '…'"` on Windows, the `sh -c <script>` Herdr
// starts on another machine (remote_shell.rs), and the `/bin/sh -c 'PATH=… "$@"; exec "$0"
// -i' <shell>` for a shell it doesn't know (Nushell). A run behind one of those isn't
// recognized: not reused, not replaced, not ended (with delta each diff opens a tab of its
// own there). No Herdr imports, and none of the tools' (registry.js imports the tools, which
// import this).

const POSIX = ["sh", "bash", "zsh", "dash", "ksh"];
const SCRIPTS = {
  posix: { "-lic": '"$@"; exec "$0" -li', "-ic": '"$@"; exec "$0" -i' },
  fish: { "-lic": "command $argv[2..]; exec $argv[1] -li", "-ic": "command $argv[2..]; exec $argv[1] -i" },
};
const shellName = (p) => String(p ?? "").split(/[\\/]/).pop();

// Whether argv is Herdr's shell launcher around a program.
export function launched(argv) {
  if (!Array.isArray(argv) || argv.length <= 4 || argv[3] !== argv[0]) return false;
  const name = shellName(argv[0]);
  const family = name === "fish" ? SCRIPTS.fish : POSIX.includes(name) ? SCRIPTS.posix : null;
  return Boolean(family) && Object.hasOwn(family, argv[1]) && argv[2] === family[argv[1]];
}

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
