// Task repeat rules. A repeating task makes its next copy when completed (like Todoist).
export const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
export type Repeat = (typeof REPEATS)[number];

export const REPEAT_LABELS: Record<Repeat, string> = {
  none: 'Never',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
};

/** Next due date (YYYY-MM-DD) after `due`. Months clamp to their last day. */
export function nextDue(due: string, repeat: Exclude<Repeat, 'none'>): string {
  const [y, m, d] = due.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const clamp = (yy: number, mm: number) => Math.min(d, new Date(yy, mm + 1, 0).getDate());
  switch (repeat) {
    case 'daily':
      date.setDate(d + 1);
      break;
    case 'weekdays':
      do date.setDate(date.getDate() + 1);
      while (date.getDay() === 0 || date.getDay() === 6);
      break;
    case 'weekly':
      date.setDate(d + 7);
      break;
    case 'monthly':
      date.setFullYear(y, m, clamp(y, m));
      break;
    case 'yearly':
      date.setFullYear(y + 1, m - 1, clamp(y + 1, m - 1));
      break;
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
