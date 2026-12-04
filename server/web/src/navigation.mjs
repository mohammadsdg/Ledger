const taskLayers = new Set(["task", "reminder", "due-date", "delete-confirm"]);

export function readNavigation(entry) {
  return {
    view: entry?.ledger ? entry.view || "today" : "today",
    selectedId: taskLayers.has(entry?.layer) ? entry.taskId || null : null,
    mobileOpen:
      entry?.layer === "sidebar" ||
      (entry?.layer === "list-menu" && !!entry.fromSidebar),
    newListOpen: entry?.layer === "new-list",
    deleteConfirm: entry?.layer === "delete-confirm" ? entry.taskId : null,
  };
}
