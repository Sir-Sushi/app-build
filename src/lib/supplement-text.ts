import { fmtTime } from '@/lib/dates';
import { anchorLabel, fmtDose } from '@/lib/supplement-time';
import type { DueSupplement } from '@/supplements';

/** The detail line: "5 g · after the workout", "Taken 18:22 · 5 g", rest day "5 g · rest day, with dinner", plus macros for a powder. */
export function supplementSub(s: DueSupplement) {
  const dose = fmtDose(s.dose, s.unit);
  const macros = s.kcal != null ? ` · ${Math.round(s.kcal)} kcal · ${Math.round(s.protein ?? 0)} g protein` : '';
  if (s.log) return `Taken ${fmtTime(new Date(s.log.taken_at))} · ${dose}${macros}`;
  const when = s.restDay ? `rest day, ${s.meal === 'lunch' ? 'with lunch' : 'with dinner'}` : anchorLabel(s.anchor).toLowerCase();
  return `${dose} · ${s.anchor === 'time' ? 'set time' : when}${macros}`;
}
