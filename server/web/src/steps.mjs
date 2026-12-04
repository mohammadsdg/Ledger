export function sortSteps(steps = []) {
  return [...steps].sort(
    (a, b) =>
      (a.position ?? 0) - (b.position ?? 0) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function moveStep(steps, id, targetId, updatedAt) {
  const ordered = sortSteps(steps);
  const index = ordered.findIndex((step) => step.id === id);
  const target = ordered.findIndex((step) => step.id === targetId);
  if (index < 0 || target < 0 || index === target) return steps;
  const [moved] = ordered.splice(index, 1);
  ordered.splice(target, 0, moved);
  return ordered.map((step, position) => ({ ...step, position, updatedAt }));
}
