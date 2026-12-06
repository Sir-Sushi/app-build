// Muscle load: how much each muscle was trained, for the heatmap and the sets-per-muscle bars.
// A working set counts 1 for each primary muscle and 0.5 for each secondary one; warm-ups don't count.

import type { SetType } from '@/lib/lifting';

/** Our muscle names (free-exercise-db) → the body map's regions. */
export const MUSCLE_SLUGS: Record<string, string[]> = {
  chest: ['chest'],
  shoulders: ['deltoids'],
  triceps: ['triceps'],
  biceps: ['biceps'],
  forearms: ['forearm'],
  lats: ['upper-back'],
  'middle back': ['upper-back'],
  'lower back': ['lower-back'],
  traps: ['trapezius'],
  abdominals: ['abs', 'obliques'],
  quadriceps: ['quadriceps'],
  hamstrings: ['hamstring'],
  glutes: ['gluteal'],
  calves: ['calves', 'tibialis'],
  adductors: ['adductors'],
  abductors: ['gluteal'],
  neck: ['neck'],
};

/** Light → dark: the more a muscle was trained, the darker its orange. */
export const HEAT = ['#F9D9CA', '#F4B194', '#EE8858', '#DD5A22', '#A8380E'];

export type LoadSet = { type: SetType; primary: string[]; secondary: string[] };

/** Sets per muscle (our names), e.g. { chest: 6, triceps: 3.5 }. */
export function muscleLoad(sets: LoadSet[]): Record<string, number> {
  const load: Record<string, number> = {};
  for (const s of sets) {
    if (s.type === 'warmup') continue;
    for (const m of s.primary) load[m] = (load[m] ?? 0) + 1;
    for (const m of s.secondary) load[m] = (load[m] ?? 0) + 0.5;
  }
  return load;
}

/** Load → body-map regions with an intensity 1..HEAT.length (relative to the most-trained muscle). */
export function heatData(load: Record<string, number>) {
  const bySlug: Record<string, number> = {};
  for (const [m, v] of Object.entries(load)) for (const slug of MUSCLE_SLUGS[m] ?? []) bySlug[slug] = Math.max(bySlug[slug] ?? 0, v);
  const max = Math.max(0, ...Object.values(bySlug));
  return Object.entries(bySlug)
    .filter(([, v]) => v > 0)
    .map(([slug, v]) => ({ slug, intensity: Math.max(1, Math.ceil((v / max) * HEAT.length)) }));
}
