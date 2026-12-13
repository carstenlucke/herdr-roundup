# Herdr Roundup

A Herdr App layout, cloned from Herdr's `main` (0.1.18; since 0.1.19 Herdr's `main` is a new layout on `sheet-*` mods) and kept up with Herdr 0.1.21, which "Based on" shows; it needs Herdr 0.1.17 or later. See README.md for the layout of the repo.

## Before changing anything

- Read `~/.config/herdr-app/AGENTS.md` (layouts, mods, keys, settings, limits) and `~/.config/herdr-app/herdr.d.ts` (the mod API). Don't answer Herdr questions from memory.
- The repo is the source; `~/.config/herdr-app` is the install. Edit here, then run `scripts/sync.sh`. Never edit Herdr's shipped layouts or mods, nor `~/.config/herdr-app/frame/`: Herdr rewrites them on every start.

## Rules

- The layout is `layouts/Herdr-Roundup.json`: Settings show the file name, and a name with a space can't be switched to. Mods keep the `roundup-` prefix.
- Every mod of this layout is `mods/roundup-<name>/`. Changing a shipped mod means cloning it (`mod.clone`) into this repo first, keeping its `cloned_from` in `mod.json`.
- Layout block ids must stay unique: a duplicate crashes Herdr App.
- Colors in the layout and in mods are theme names (`chrome`, `canvas`, `border`, `accent`, ...), not hex, so the layout works light and dark. The one exception: the vendored file icons in `mods/roundup-files/icons/` keep their own colors (`docs/adr/0002-file-icon-set.md`).
- Keys go in the `layout:Herdr-Roundup` section of `keys.json`, never in `global`.
- Shared state keys: a mod's own state goes under its name (`roundup-<name>.<key>`); keys that mods share with Herdr's shipped mods (`sidebar.width`, `space.colors`, `workspace.panels`, ...) keep Herdr's names.
- ADRs are rare: read the bar in `docs/ARCHITECTURE_DECISIONS.md` before writing one. When in doubt, none; behaviour goes in `RECIPE.md`.
- After a change: `node --test 'tests/*.test.mjs'` must pass (Node 22.15 or later), then `herdr-app check ~/.config/herdr-app/mods/<mod>` for each changed mod, then `herdr-app status` must show no errors.
- A fixed bug or a new behaviour gets its row in `tests/CATALOG.md` and a test whose name goes into **Covered**. `scripts/smoke.sh` runs only when an L3 row is touched: it brings a second window to the front for about two minutes.

## Before a release

- Raise `"version"` on the root of `layouts/Herdr-Roundup.json`. It is the layout's only version: `roundup-workspace-chrome` reads it from the file (`layout()` leaves out fields Herdr doesn't know) and shows it under the name at the top left and in its details.
- Every release gets a tag `v<version>` matching that root `"version"`, plus a GitHub release with notes written for the person who updates (`gh release create v<version> --notes-file …`). Only a release, not a tag, reaches the update check (the release list), and the updating agent reads its notes before changing anything.
- A pre-release is `<major>.<minor>.<patch>-alpha|beta|rc[.N]` (`0.10.0-beta.1`, no leading zeros), tagged the same way and created with `gh release create … --prerelease`, so GitHub shows it as one too. The check goes by the tag: a suffix makes it a pre-release, offered only to who ticked "Include pre-releases" in the logo menu; a release flagged `--prerelease` whose tag has no suffix is offered to no one.

- The site (`site/`, GitHub Pages) is published only by hand: after changing it or a feature it shows, run `scripts/site.sh`, commit `site/img/`, and once on `main` run `gh workflow run pages.yml`. A new feature gets a scene in `scripts/preview.py` and a section in `site/index.html`. Details: `docs/GITHUB_PAGES.md`.
- Decide whether the layout needs a new preview picture: does it look different from what Settings shows (a plain frame, or the last `layouts/Herdr-Roundup.svg`)? If so, draw `layouts/Herdr-Roundup.svg` and set `"preview": "layouts/Herdr-Roundup.svg"` on the layout root. `scripts/sync.sh` already copies it.

## Limits found so far

- `<mod>.<command>` reaches only shown copies of a mod; a mod runs only where a layout places it.
- Mods can't add entries to Settings (cmd-,). A layout can since Herdr 0.1.19: root `options` (a switch, or a choice of two to six fixed values) show in the layout's card under Settings > Look, and mods read them with `layoutOptions()`. Herdr 0.1.17 and 0.1.18 don't export it: read it through `import * as host from "herdr"` (`diffChoice` in `roundup-files/main.js`). The command palette (cmd-shift-p) takes entries from `"palette"` in a mod's `mod.json` since Herdr 0.1.18; no mod here has any yet.
- Mods can't import from another mod's folder: shared code is copied into each mod.
- `watchFolder()` returns a `FolderWatch` (Herdr 0.1.16): keep it and `cancel()` it when the folder is no longer shown, or it waits until that folder's next change. A cancelled or reclaimed watch answers with `[]`. At most 64 folders have a pending watch, and Herdr shares a folder's between mods.
- A popup overlay is a copy of its mod that ends when it closes, timers and tasks included: work that must outlive it runs in the copy that stays.
- In a `window_drag` block a drag still ends in `on_click`; tell them apart by the pointer's moves (RECIPE "Click or drag"), or stop `mouse_down` and lose the drag there.
- A `HoverCard` draws above popups: empty its content while a popup it would cover is open.
- A `HoverCard` wraps its trigger in an element no style reaches, which never shrinks below its content: `truncate` inside it cuts nothing unless given a width (`nameRoom` in `roundup-workspace-chrome/brand.js`).
- Herdr gives mods no signal for an open overlay, and its shipped `menu` sets no shared state: a mod that must know opens a clone that says so (`roundup-menu`, `roundup-menu.open`).
- Herdr's `fs/promises` has only `exists`, `mkdir`, `readFile`, `readdir`, `rmdir`, `unlink`, `writeFile`: no `stat`. Size and mtime come from `exec("stat", …)` (`mods/roundup-pane/context-io.js`).
- `terminals()` has no pid (it is `hc ls --json`'s form): a terminal's foreground process comes from `hc(["get", t, "--json"])`. Nor does it say which children outlive their parent (`--outlive-parent`, kept running since Herdr 0.1.18): the close dialog counts every sub-agent as ending.
- A pane header copy starts only when its pane is first shown: a tab not opened since Herdr started runs none of its headers' timers.
- A mod copy in a tab not shown doesn't render, but its timers run: what it must notice there (its tab coming back, a status change) it learns from a timer, not from `render()` (`roundup-pane/main.js`, `see()`).
- herdr.dev's gallery skips a layout whose `RECIPE.md` is 64 KB or larger, with no notice but a warning in `https://assets.herdr.dev/layouts/index.json`. Keep it well below (LAY-23); new detail goes into the code's comments, not the recipe.
- `herdr-app check` runs `init()` for real: guard `hc`, `exec` and writes there with `checking()` (`roundup-spaces`, `refreshMachines`). Its warning about stranded timers and tasks comes for Herdr's own mods too, and it is true for the installed mod's running copies: an `exec` pending then is never answered, so nothing may wait on one without a limit (`probe` in `roundup-files/diff.js`).
- `run()` returns nothing: a pane a command opened is found by comparing `panes()` before and after. A closed pane gives its room to the pane before it, so a run that replaces another trades places with it first (`replacePane` in `roundup-files/main.js`).
- A name given with `pane.rename` belongs to the pane, not the terminal: a terminal sent back to its parent and kept again starts unnamed.
- Mods don't get the split arrangement (`panes()` has no geometry). It is only in each machine's core document `herdr-app` (`doc.get` over `hc connect`), opaque JSON whose form can change with herdr-core: read it defensively, with a fallback (`mods/roundup-spaces/pane-map.js`).
