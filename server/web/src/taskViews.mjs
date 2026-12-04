export function isPlanned(task) {
  return !!(task.dueDate || task.reminderAt);
}

// Keep priority stable when edits or a server refresh change the array order.
export function sortTasks(tasks) {
  return [...tasks].sort(
    (a, b) =>
      Number(!!b.important) - Number(!!a.important) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function isTaskInView(task, view, currentDay) {
  if (view === "today") return task.myDay === currentDay;
  if (view === "important") return !!task.important;
  if (view === "planned") return isPlanned(task);
  if (view === "all")
    return (
      task.listId === "all" ||
      task.myDay === currentDay ||
      (!!task.myDay && task.myDay < currentDay && !task.done) ||
      !!task.important ||
      isPlanned(task)
    );
  return task.listId === view;
}
