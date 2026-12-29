// Jarvis and the planner (src/scheduler.ts): arranging days anew, keeping time free, and the rules it plans by. Each is worked out first,
// so the user sees what would move; the same plan is then made, with one Undo.
import type { SQLiteDatabase } from 'expo-sqlite';
import type { PlanAction } from '@/lib/assistant';
import { addDays, fmtShortDay, fmtTime, fromYmd, ymd } from '@/lib/dates';
import { planRules, previewPlan, type KeptFree, type PlanChange, type PlanRequest } from '@/scheduler';

type Prepared = { title: string; detail: string; apply: () => Promise<() => Promise<unknown>> };
const SHOWN = 14; // lines of moves on the display; it scrolls

const dayText = (d: Date) => (ymd(d) === ymd(new Date()) ? 'Today' : fmtShortDay(d));
const timeText = (d: Date) => `${dayText(d)} · ${fmtTime(d)}`;
const freeText = (f: KeptFree) => `${dayText(fromYmd(f.date))} · ${f.from === '00:00' && f.to === '24:00' ? 'all day' : f.from === '00:00' ? `until ${f.to}` : f.to === '24:00' ? `from ${f.from}` : `${f.from}–${f.to}`}`;

function changeText({ title, from, to, gym }: PlanChange) {
  if (!to) return gym ? `${title}: ${timeText(from!)} comes off the plan` : `${title}: no free time, stays a to-do`;
  if (!from) return `${title}: ${timeText(to)}`;
  return ymd(from) === ymd(to) ? `${title}: ${dayText(to)} · ${fmtTime(from)} → ${fmtTime(to)}` : `${title}: ${timeText(from)} → ${timeText(to)}`;
}

export async function preparePlan(db: SQLiteDatabase, a: PlanAction): Promise<Prepared> {
  const rules = await planRules(db);
  const ask: PlanRequest = {};
  let title = '';
  const lines: string[] = [];
  switch (a.tool) {
    case 'replan': {
      const last = ymd(addDays(fromYmd(a.date), a.days - 1));
      const list = Array.from({ length: a.days }, (_, i) => ymd(addDays(fromYmd(a.date), i)));
      // the hours that don't suit stay free, or the next automatic run would fill them again
      ask.fresh = [...(a.from ? [{ date: a.date, from: '00:00', to: a.from }] : []), ...(a.to ? list.map((date) => ({ date, from: a.to!, to: '24:00' })) : [])];
      ask.rules = { ...rules, free: [...rules.free, ...ask.fresh] };
      ask.replan = { from: a.date, to: last, all: a.all };
      title = a.days === 1 ? (a.date === ymd(new Date()) ? 'Replan today' : `Replan ${dayText(fromYmd(a.date))}`) : `Replan ${dayText(fromYmd(a.date))} to ${dayText(fromYmd(last))}`;
      break;
    }
    case 'keep_free': {
      const slot = { date: a.date, from: a.from, to: a.to };
      ask.fresh = [slot];
      ask.rules = { ...rules, free: [...rules.free, slot] };
      title = 'Keep free';
      lines.push(freeText(slot));
      break;
    }
    case 'use_again': {
      const same = (f: KeptFree) => f.date === a.date && f.from === a.from && f.to === a.to;
      if (!rules.free.some(same)) throw new Error('That time isn’t kept free any more.');
      ask.rules = { ...rules, free: rules.free.filter((f) => !same(f)) };
      title = 'Plan here again';
      lines.push(freeText(a));
      break;
    }
    case 'gym_rules': {
      const gym = { split: a.split ?? rules.gym.split, from: a.from ?? rules.gym.from, to: a.to ?? rules.gym.to, minutes: a.minutes ?? rules.gym.minutes };
      const [from, to] = [gym.from, gym.to].map((x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)));
      if (to - from < gym.minutes) throw new Error(`${gym.minutes} minutes don’t fit between ${gym.from} and ${gym.to}.`);
      ask.rules = { ...rules, gym };
      title = 'Change the gym plan';
      lines.push(`${gym.split.join(', ')} · ${gym.from}–${gym.to} · ${gym.minutes} min`);
      break;
    }
    case 'day_hours': {
      const hours = { ...rules.hours };
      if (a.to && a.days !== 'free') hours.schoolTo = a.to;
      if (a.to && a.days !== 'school') hours.freeTo = a.to;
      if (a.from) hours.freeFrom = a.from;
      if (hours.freeFrom >= hours.freeTo) throw new Error('The day has to end after it starts.');
      ask.rules = { ...rules, hours };
      title = 'Change the planning hours';
      lines.push(`School days until ${hours.schoolTo} · other days ${hours.freeFrom}–${hours.freeTo}`);
      break;
    }
  }
  const plan = await previewPlan(db, ask);
  if (a.tool === 'replan' && !plan.changes.length && !ask.fresh?.length) throw new Error('I went through it, and everything already has the best free time.');
  if (a.tool === 'gym_rules') {
    if (plan.newParts.length) lines.push(`New, empty: ${plan.newParts.join(', ')}. Fill them in under Gym`);
    if (ask.rules!.gym.to > rules.hours.freeTo) lines.push(`On days without school the planner stops at ${rules.hours.freeTo}`);
  }
  lines.push(...plan.changes.slice(0, SHOWN).map(changeText));
  if (plan.changes.length > SHOWN) lines.push(`and ${plan.changes.length - SHOWN} more`);
  if (!plan.changes.length) lines.push('Nothing has to move');
  return { title, detail: lines.join('\n'), apply: async () => (await plan.apply()).undo };
}
