export function sortSteps(steps = []) {
  return [...steps].sort(
    (a, b) =>
      (a.position ?? 0) - (b.position ?? 0) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function moveStep(steps, id, direction, updatedAt) {
  const ordered = sortSteps(steps);
  const index = ordered.findIndex((step) => step.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ordered.length) return steps;
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  return ordered.map((step, position) => ({ ...step, position, updatedAt }));
}
