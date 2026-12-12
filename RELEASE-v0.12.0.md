# Herdr Roundup 0.12.0

This release takes over what Herdr 0.1.19, 0.1.20 and 0.1.21 changed in the mods the layout is built from: the git branch in each pane's header, key hints you can read, WSL on Windows, and the update dot for Herdr's new update modes. This letter describes what changed since 0.11.0.

**Needs Herdr 0.1.17 or later.** Some of it needs a newer Herdr; each item says which.

![Herdr Roundup](https://raw.githubusercontent.com/carstenlucke/herdr-roundup/v0.12.0/preview.png)

## New

- **The git branch in the pane header:** `folder · branch` beside the pane's id. When the header gets narrow, the folder is cut first and the branch keeps up to 160 px, so a worktree's long path no longer hides it. Hover it for both in full.
- **WSL as this computer** (Windows, Herdr 0.1.19 or later, a distribution chosen in Settings → Machines): the files panel and the previews work in the distribution. Folders, git and paths are Linux's; Open, Show in folder and the editor fallback go to Windows Explorer.
- **The Settings dot shows an available update** (Herdr 0.1.21 or later): with "Notify" or "Off" for updates in Herdr's Settings, the dot also appears when an update can be downloaded, not only once it is ready.

## Changed

- **Key hints in menus** read as you type them: `⇧⌘W` on macOS, `Ctrl ⇧ T` on Windows and Linux, instead of `cmd-shift-w`. In the menus of tabs, panes, spaces and terminals.
- **Agents list:** in the priority order, agents with the same status are ordered by when their status last changed as Herdr knows it (Herdr 0.1.19 or later), also for changes while the list wasn't shown or Herdr wasn't running. Older versions keep the list's own record.
- **Files panel:** a folder git can't read now says "Git can't read this folder", and a machine without git says "Git not found", instead of showing the folder as no repository.
- **Logo menu:** "Based on" names Herdr 0.1.21.

## Before you update

- Update Herdr first if it is older than 0.1.17. WSL, the agents' order and the update dot each need the version named above; with an older one they leave things as they were.
- `scripts/sync.sh` replaces the layout, every `roundup-*` mod, the repo's themes and the `layout:Herdr-Roundup` section of `keys.json`. Global keys, other layouts and Herdr's own mods stay untouched.
- Changed mods: `roundup-agents`, `roundup-files`, `roundup-menu`, `roundup-pane`, `roundup-preview`, `roundup-tabs`, `roundup-workspace-chrome`. No new mod, no key changes, no new shared state.
- What the mods run under WSL: `roundup-files` and `roundup-preview` run `sh`, `git` and `wslpath` in the distribution, and `explorer.exe` through WSL's interop for Open and Show in folder.
- Known on Windows, not changed by this release:
  - The agents list stays empty with Claude Code: `claude.exe` sends Herdr no status there. Herdr shows an agent as soon as one does.
  - The layout's keys to close a tab or a pane are `cmd-w` and `cmd-shift-w`, which is the Windows key there (#58). Herdr's own `Ctrl ⇧ W` and `Ctrl ⇧ X` still close, but without the layout's "Ask before closing".
