type Ex = { sets: { done: number; done_at?: string | null }[] };

/**
 * The set to do next: the first unticked set of the exercise you last ticked a set in (so starting an exercise out of
 * the routine's order follows it), else of the exercises after it, wrapping round to the ones before.
 */
export function nextSet<T extends Ex>(exercises: T[]): { we: T; i: number } | null {
  let from = 0;
  let latest = '';
  exercises.forEach((e, k) => {
    for (const s of e.sets)
      if (s.done && s.done_at && s.done_at > latest) {
        latest = s.done_at;
        from = k;
      }
  });
  for (let k = 0; k < exercises.length; k++) {
    const we = exercises[(from + k) % exercises.length];
    const i = we.sets.findIndex((s) => !s.done);
    if (i >= 0) return { we, i };
  }
  return null;
}
