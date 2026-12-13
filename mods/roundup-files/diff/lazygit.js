// lazygit (jesseduffield/lazygit): a git client whose Files view shows the selected file's
// diff and refreshes by itself. It takes no file to start on and nothing from outside while
// it runs (keys sent blind would land in whatever it has open: a commit message, a menu), so
// its pane only opens or comes to the front. No Herdr imports.

import { program } from "./launch.js";

export default {
  id: "lazygit", name: "lazygit", bin: "lazygit",
  missing: "lazygit isn't available here",
  how: { macos: "brew install lazygit, or see github.com/jesseduffield/lazygit", windows: "winget install --id JesseDuffield.lazygit -e, or see github.com/jesseduffield/lazygit", other: "See github.com/jesseduffield/lazygit" },
  roles: ["diff", "git"], programs: ["lazygit"], runs: ["lazygit"],
  // lazygit at the program's place: `less lazygit` is no lazygit.
  mine: (argv) => program(argv) === "lazygit",
  // No --path: it takes <path>/.git for the git folder, which a linked worktree doesn't have.
  argv: () => ["lazygit"],
  file: null, live: true,
};
