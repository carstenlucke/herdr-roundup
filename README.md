<p align="center"><img src="assets/logo.png" width="160" alt="Herdr Roundup logo: three sheep"></p>

# Herdr Roundup

<p align="center"><a href="https://carstenlucke.github.io/herdr-roundup/"><b>→ See every feature, with pictures, on the project page</b></a></p>

A layout for [Herdr App](https://herdr.dev), built on Herdr's default layout (`main`, Herdr 0.1.18) and kept up with Herdr 0.1.21. It needs Herdr 0.1.17 or later.

The layout is called `Herdr-Roundup`: Herdr's Settings show a layout by its file name, and a name with a space can't be switched to. Its mods keep the short `roundup-` prefix.

[![Herdr-Roundup: name, claim and main features above the window, with Claude Code working beside a diff in hunk; beside it a space's agents by tab and pane, and Claude Code's and Codex's context and plan limits](preview.png)](https://carstenlucke.github.io/herdr-roundup/)

## Contents

| Path | What |
| --- | --- |
| `layouts/Herdr-Roundup.json` | The window: its tree of rows, columns, stacks and blocks, and its look |
| `mods/roundup-*/` | The layout's own mods. Until a mod is cloned here, the layout uses Herdr's shipped one (`workspace-status`). The side panel's file list is `roundup-files`, in place of Herdr's `files`; a double-click on a file shows it in `roundup-preview`'s floating window, a Cmd-double-click in a tab of its own (Markdown, PDF, images, CSV/TSV, JSON, code); in its Changed view, Space shows a file's diff in a pane of [`hunk`](https://hunk.dev) that follows the working tree, and `lazygit` opens in a tab (both optional: without them the entries are dimmed) |
| `themes/` | Themes. One named `Herdr-Roundup.json` is the layout's own: Settings offers it only there |
| `keys.json` | The `layout:Herdr-Roundup` section: keys that apply only while this layout shows |
| `assets/` | Files for this README, such as the logo |
| `docs/ARCHITECTURE_DECISIONS.md` | The few decisions whose reasons need keeping, and when to write one: an index, details in `docs/adr/` |
| `docs/GITHUB_PAGES.md` | How the project page is made and published |
| `scripts/sync.sh` | Installs all of the above into `~/.config/herdr-app` |
| `scripts/agent-integrations.sh` | Switches the agents' integrations for the context meter and the plan limits on and off without the window; runs the script in `mods/roundup-pane/integrations/` (see [Agent integrations](#agent-integrations)) |
| `site/` | The project's web page (GitHub Pages): `index.html`, `style.css` and its pictures in `site/img/` |
| `scripts/preview.py` | Draws the layout's preview picture for Settings, with `poster` README's `preview.png`, and with a scene name the site's pictures |
| `scripts/site.sh` | Redraws `site/img/` (needs `python3`, `rsvg-convert`, `cwebp` and Herdr App installed) |
| `scripts/preview-diff.sh` | Takes hunk's and lazygit's screens again for the pictures' diff pane (`scripts/preview-*.ansi`; needs `git`, `tmux`, `hunk`, `lazygit`) |
| `.github/workflows/pages.yml` | Publishes `site/` to GitHub Pages, only when run by hand |
| `scripts/build-icons.mjs` | Regenerates `roundup-files`' icons from a pinned release of Symbols (needs `curl`, `unzip`, Node) |
| `THIRD_PARTY_NOTICES.md` | Other people's work in this repo (icons, adapted code) and their licences |

## Install

Tell your agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/carstenlucke/herdr-roundup/tree/main
```

Or, from a clone of this repo:

```sh
scripts/sync.sh
herdr-app do layout.switch '{"name":"Herdr-Roundup"}'
```

`sync.sh` copies the layout, the `roundup-*` mods and the themes (copies, not symlinks: Herdr App doesn't load a mod's own SVGs through a symlink), and replaces only the `layout:Herdr-Roundup` section of your `keys.json`. Sizes, hidden columns and theme picks you change by clicking stay in `layouts/.state/`.

## Where it runs

- **macOS:** where Roundup is built and tested; CI runs on macOS.
- **Linux, and Windows with WSL:** the same ways as on macOS (Herdr starts programs there through the same kind of shell), but not checked live there yet.
- **Windows without WSL:** runs, with limits, and new features come without a promise for it. Known limits: no search from the disk (#10); no agent integrations (#53); with delta, every diff shown in a tab opens another tab, as Roundup doesn't recognize runs Herdr starts through PowerShell (it never reuses, replaces or ends them); hunk doesn't run on Windows ARM64 (its bundled Bun).

## Agent integrations

The pane header shows how full each agent's context window is and, for Claude Code and Codex on a subscription, where the 5-hour and the weekly limit stand. Installing the layout switches on none of the integrations behind the exact numbers: each one changes your agent's own setup, so each one is yours to switch on, per agent.

Click the logo or the name at the top left: under **Agent integrations** the menu lists your installed agents, checked when their integration is on. Switching one on asks first and names the file that changes; switching off doesn't ask. After the first start with this layout a notification says which installed agents have theirs off, once per agent. A pane's hover card tells when its own agent lacks the integration, or when the session started before it was on.

Without the window, the same script runs from a clone of this repo (or as `~/.config/herdr-app/mods/roundup-pane/integrations/agent-integrations.sh`):

```sh
scripts/agent-integrations.sh status
scripts/agent-integrations.sh install claude     # or codex, pi, opencode
scripts/agent-integrations.sh uninstall claude
scripts/agent-integrations.sh where              # the file install changes, per agent
```

| Agent | What `install` changes | Without it |
| --- | --- | --- |
| Claude Code | `statusLine` in `~/.claude/settings.json`; your own status line keeps running | The context window only after a `/context`, no plan limits |
| Codex | `"thread-id"` joins `tui.terminal_title` in `~/.codex/config.toml` | The context only in direct mode (`codex --no-daemon`); the plan limits show either way |
| Pi Agent | A link in `~/.pi/agent/extensions/` | The rounded percent of its footer |
| OpenCode | A link in `~/.config/opencode/plugins/` | No context meter |

Claude Code and Codex need `jq`; their switch keeps a backup of the file it changes and can be run again; switching off restores exactly what switching on changed. Sessions already running may need a restart. Not on Windows yet: the script is POSIX `sh` (#53).

## Updates

The version you have is under the name at the top left. Once a day the layout asks GitHub whether there is a newer release: a plain `GET` to `api.github.com` with a generic User-Agent, so GitHub sees nothing but your IP. A new version shows as a point on the logo, `0.8.0 available` under the name and one notification.

Click the logo or the name for the menu: check now, update, read the release notes, skip a version, or choose "Only when I ask" to stop the daily check. Only stable releases are offered unless you tick "Include pre-releases": then alpha, beta and rc releases (`0.10.0-beta.1`) count as updates too. Updating opens a tab with your agent and a brief: it reads the release, tells you what would change (keys or mods you edited yourself included) and asks before it installs anything.

## Working on it

- Herdr reloads a mod or layout on every save. After editing, run `scripts/sync.sh`.
- Tests: `node --test 'tests/*.test.mjs'` (Node 22.15 or later). CI runs the same on macOS for every pull request and push to `main`, and by hand with `gh workflow run tests.yml`. What the suite covers: `tests/CATALOG.md`.
- To change one of Herdr's mods, clone it into this repo and point the layout at the clone:
  `herdr-app do mod.clone '{"name":"tabs","as":"roundup-tabs"}'`, move `~/.config/herdr-app/mods/roundup-tabs` into `mods/`, then set `"mod": "roundup-tabs"` in `layouts/Herdr-Roundup.json`.
- Mod folders carry the `roundup-` prefix: a folder's name is the mod's identity (layout blocks, `roundup-x.command` keys, `openOverlay`), and an install renames a mod whose name is taken.
- `scripts/smoke.sh` runs the L3 rows of `tests/CATALOG.md` in a second, isolated Herdr window (own home and core session; yours stays untouched): it comes to the front for about two minutes, prints ok/FAIL/SHOT per row and keeps the shots (`--offline` skips the GitHub check, `--help` for more).
- Reference: `~/.config/herdr-app/AGENTS.md` (layouts, mods, keys, settings) and `~/.config/herdr-app/herdr.d.ts` (the mod API). `herdr-app commands` lists every app command.

## License

Apache-2.0, see [LICENSE](LICENSE). Icons and code adapted from others are listed, with their licences, in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
