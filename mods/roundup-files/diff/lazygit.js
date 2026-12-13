// lazygit (jesseduffield/lazygit): a git client whose Files view shows the selected file's
// diff and refreshes by itself. It takes no file to start on and nothing from outside while
// it runs (keys sent blind would land in whatever it has open: a commit message, a menu), so
// its pane only opens or comes to the front. No Herdr imports.

export default {
  id: "lazygit", name: "lazygit", bin: "lazygit",
  missing: "lazygit isn't installed here", how: "brew install lazygit, or see github.com/jesseduffield/lazygit",
  roles: ["diff", "git"], programs: ["lazygit"],
  mine: (argv) => argv.includes("lazygit"),
  // No --path: it takes <path>/.git for the git folder, which a linked worktree doesn't have.
  argv: () => ["lazygit"],
  file: null, live: true,
};
