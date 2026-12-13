# GitHub Pages

The project page: https://carstenlucke.github.io/herdr-roundup/

## What it is

- `site/` is the whole page: `index.html`, `style.css` and its pictures in `site/img/`. Static, no build step.
- The pictures come from `scripts/preview.py`: each is a scene of the same drawn window, cropped to one feature. `scripts/site.sh` renders them all into `site/img/` (needs `python3`, `rsvg-convert`, `cwebp`, and Herdr App installed for its program icons). So they are made locally and committed, never in CI. It draws everything into a temporary folder first and replaces `site/img/` only when all pictures are done; `og.png` is the picture a shared link shows (PNG, which link previews widely support).
- Without a scene (or with the scene `window`), `preview.py` draws the bare window: `layouts/Herdr-Roundup.svg`, the picture Settings shows, and what `site.sh` uses for `window.webp` and `og.png`. `poster` instead puts the window (Claude Code beside a diff) under the name, the claim and a small grid of features, with two numbered cut-outs beside it (a space's agents, the context and plan limits), only for `preview.png` (README, RECIPE, herdr.dev); it is no scene, so `--scenes` and `site.sh` leave it out. Keep it that way (tests/CATALOG.md LAY-21).

- The diff scenes (`diff-hunk`, `diff-lazygit`) and the poster draw a terminal program's screen from `scripts/preview-hunk.ansi` and `scripts/preview-lazygit.ansi`. `scripts/preview-diff.sh` takes both again (needs `git`, `tmux`, `hunk`, `lazygit`): it builds the made-up repo the pictures are about, checks that its change is the one the side panel shows, and keeps each tool's screen. Run it only when a tool's look or that change should be taken again.

## Publishing

Only by hand. Nothing happens on push, merge or release.

1. If a picture should change: `scripts/site.sh`, then commit `site/`.
2. Merge to `main`.
3. `gh workflow run pages.yml` (or Actions → "Publish site" → Run workflow); `gh run watch` follows it.

`.github/workflows/pages.yml` (`workflow_dispatch` only) uploads `site/` from the branch it runs on and deploys it, in two jobs: on 2026-11-24 a deploy in the same job found no artifact 0.2 s after the upload, three runs in a row (cause unconfirmed); a second job gives the artifact time to become visible, but doesn't guarantee it. This repo's `github-pages` environment takes only `main`.

If the upload succeeded and the deploy reports "No artifacts named github-pages were found": `gh run rerun <run-id> --failed` runs only the deploy job again, with the original commit, while the artifact is kept (one day). Once it has expired, or to publish a newer `main`, start a fresh run.

## Set up once

Pages' source is GitHub Actions (`build_type: workflow`), so GitHub's own branch build doesn't run:

```sh
gh api -X POST repos/carstenlucke/herdr-roundup/pages -f build_type=workflow
```

Done on 2026-11-08.

## A new feature

Give it a scene in `scripts/preview.py`: its name in `SCENES`, an overlay or state, and its crop in `CROPS` (worked out from what the scene draws, not fixed numbers). `scripts/site.sh` draws every scene `preview.py --scenes` lists; only a hero slide is added there by hand. Then a section in `site/index.html`.
