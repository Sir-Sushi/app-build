import { router } from 'expo-router';

// The exercise picker is a screen; callers await its result. Closing it without choosing resolves [].
let pending: ((ids: string[]) => void) | null = null;

export function pickExercises(): Promise<string[]> {
  pending?.([]);
  return new Promise((resolve) => {
    pending = resolve;
    router.push({ pathname: '/exercises', params: { mode: 'pick' } });
  });
}

/** Called by the picker screen (on Add, or on unmount with nothing chosen). */
export function resolvePick(ids: string[]) {
  pending?.(ids);
  pending = null;
}

export const isPicking = () => pending != null;

// The food search doubles as a picker for recipe ingredients; same pattern as exercises.
let pendingFood: ((id: number | null) => void) | null = null;

export function pickFood(): Promise<number | null> {
  pendingFood?.(null);
  return new Promise((resolve) => {
    pendingFood = resolve;
    router.push({ pathname: '/food-add', params: { mode: 'pick' } });
  });
}

export function resolveFoodPick(id: number | null) {
  pendingFood?.(id);
  pendingFood = null;
}
