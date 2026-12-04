export function isPlanned(task) {
  return !!(task.dueDate || task.reminderAt);
}

// Keep priority stable when edits or a server refresh change the array order.
export function sortTasks(tasks) {
  return [...tasks].sort(
    (a, b) =>
      Number(!!b.important) - Number(!!a.important) ||
      (a.position ?? -Date.parse(a.createdAt)) -
        (b.position ?? -Date.parse(b.createdAt)) ||
      a.id.localeCompare(b.id),
  );
}

export function moveTask(tasks, id, targetId, updatedAt) {
  const ordered = sortTasks(tasks);
  const from = ordered.findIndex((task) => task.id === id);
  const to = ordered.findIndex((task) => task.id === targetId);
  if (
    from < 0 ||
    to < 0 ||
    from === to ||
    !!ordered[from].important !== !!ordered[to].important
  )
    return tasks;
  const [moved] = ordered.splice(from, 1);
  ordered.splice(to, 0, moved);
  return ordered.map((task, position) => ({ ...task, position, updatedAt }));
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
