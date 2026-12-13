// The side panel as the tab bar's two buttons see it (no Herdr imports: node tests it).
// Herdr's `changes` panel is no longer in the layout: "Changes" is roundup-files in its view
// Changed, "Files" the same panel in All. The names "files" and "changes" stay, as Herdr's
// `workspace.panels` (the buttons the welcome lets one pick) and the panel kept per space use them.

// Shared, roundup-files' view: "all" | "changed". roundup-files owns it and takes over what
// the bar writes there.
export const VIEW = "roundup-files.view";

// Which button stands for the panel as it shows now; null when it is hidden. With one button
// only, that one stands for the panel in either view.
export const panelNow = (hidden, view, enabled) => hidden ? null
  : view === "changed" && enabled.includes("changes") ? "changes"
  : enabled.includes("files") || !enabled.includes("changes") ? "files" : "changes";

// The view a button asks for: Changes always Changed; Files asks for All only where Changes is
// a button too (alone it shows the panel as it was left). null: leave the view.
export const viewFor = (id, enabled) => id === "changes" ? "changed" : enabled.includes("changes") ? "all" : null;
