import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { Led } from '@/components/led';
import { PresetKeys } from '@/components/preset-keys';
import { SectionHead } from '@/components/section-head';
import { TaskCheck } from '@/components/task-check';
import { fmtTime, fromYmd, ymd } from '@/lib/dates';
import { anchorLabel, fmtDose } from '@/lib/supplement-time';
import { kindColors, orange, paper, radius, rowTint, space, type } from '@/lib/theme';
import { onDeleteCommitted, useUndo } from '@/lib/undo';
import { onScheduled } from '@/scheduler';
import { dueOn, listSupplements, onSupplementsChanged, setTaken, supplementStreak, type DueSupplement } from '@/supplements';

/** When a group is taken: "With breakfast · 07:15", "Rest day · with dinner · 19:00", "Set time · 09:45". */
const groupLabel = (s: DueSupplement) =>
  `${s.restDay ? `Rest day · ${s.meal === 'lunch' ? 'with lunch' : 'with dinner'}` : s.anchor === 'time' ? 'Set time' : anchorLabel(s.anchor)} · ${fmtTime(new Date(s.at))}`;

/**
 * Food's Supplements (DESIGN.md): the selected day's supplements on one glass panel, grouped by when they're taken, each with its
 * dose and a tick (today only: a day that's over stays as it was). Taken rows show when; a powder shows its macros. Empty: the presets.
 */
export function SupplementSection({ date }: { date: string }) {
  const db = useSQLiteContext();
  const [due, setDue] = useState<DueSupplement[]>([]);
  const [count, setCount] = useState<number | null>(null); // supplements set up at all
  const [streak, setStreak] = useState(0);
  const { hidden } = useUndo();

  const reload = useCallback(async () => {
    const [d, all, st] = await Promise.all([dueOn(db, date), listSupplements(db), supplementStreak(db)]);
    setDue(d);
    setCount(all.length);
    setStreak(st);
  }, [db, date]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  useEffect(() => onSupplementsChanged(reload), [reload]);
  useEffect(() => onDeleteCommitted(reload), [reload]); // an undone tick, a deleted supplement
  useEffect(() => onScheduled(reload), [reload]); // meals or the gym moved: so do the times

  if (count == null) return null;
  const today = ymd(new Date());
  const when = date === today ? 'today' : date < today ? 'past' : 'future';
  const shown = due.filter((s) => !hidden.has(`s${s.id}`));
  const taken = shown.filter((s) => s.log).length;
  const next = when === 'today' ? shown.find((s) => !s.log) : undefined;
  const add = (preset?: string) => router.push({ pathname: '/supplement', params: preset && preset !== 'custom' ? { preset } : {} });

  const meta = !count ? null : !shown.length ? 'None due' : taken === shown.length ? `All ${shown.length} taken` : `${taken} of ${shown.length} taken`;
  const head = (
    <SectionHead
      title="Supplements"
      right={
        <Pressable onPress={() => add()} hitSlop={12} accessibilityRole="button" accessibilityLabel={`${meta ? `${meta}. ` : ''}Add a supplement`}>
          <Text style={{ ...type.caps, color: paper.ink }}>{meta ? `${meta} · ` : ''}+ Add</Text>
        </Pressable>
      }
    />
  );

  if (!count)
    return (
      <>
        {head}
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <Text style={type.small}>Track what you take and when. Tick it off here or on Today; reminders follow your meals and the gym. Start with one:</Text>
          <PresetKeys onPick={add} custom />
        </View>
      </>
    );

  // grouped by time and anchor, in time order
  const groups: DueSupplement[][] = [];
  for (const s of shown) {
    const g = groups.find((x) => x[0].at === s.at && groupLabel(x[0]) === groupLabel(s));
    if (g) g.push(s);
    else groups.push([s]);
  }

  return (
    <>
      {head}
      {!shown.length ? (
        <Text style={{ ...type.small, paddingHorizontal: space.l }}>Nothing due on {fromYmd(date).toLocaleDateString('en-GB', { weekday: 'long' })}.</Text>
      ) : (
        <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
          {groups.map((g, gi) => {
            const live = !!next && g.includes(next);
            return (
              <View key={`${g[0].at}${gi}`} style={{ borderTopWidth: gi ? 1 : 0, borderTopColor: paper.hair, backgroundColor: live ? rowTint.live : 'transparent' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, paddingTop: space.m }}>
                  {live ? <Led on /> : null}
                  <Text accessibilityRole="header" style={{ ...type.caps, color: live ? orange.edge : paper.mute }}>
                    {groupLabel(g[0])}
                  </Text>
                </View>
                {g.map((s) => (
                  <SupplementRow key={s.id} s={s} when={when} onToggle={(v) => setTaken(db, s, v)} />
                ))}
              </View>
            );
          })}
        </Glass>
      )}
      {streak >= 2 ? <Text style={{ ...type.caps, paddingHorizontal: space.l, paddingTop: space.s }}>{streak} days in a row · everything taken</Text> : null}
    </>
  );
}

function SupplementRow({ s, when, onToggle }: { s: DueSupplement; when: 'today' | 'past' | 'future'; onToggle: (v: boolean) => void }) {
  const dose = fmtDose(s.dose, s.unit);
  const macros = s.kcal != null ? ` · ${Math.round(s.kcal)} kcal · ${Math.round(s.protein ?? 0)} g protein` : '';
  const missed = when === 'past' && !s.log;
  const sub = s.log ? `Taken ${fmtTime(new Date(s.log.taken_at))} · ${dose}${macros}` : `${missed ? 'Missed · ' : ''}${dose}${macros}`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingRight: space.m }}>
      <Pressable
        onPress={() => router.push({ pathname: '/supplement', params: { id: s.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${s.name}, ${sub}`}
        accessibilityHint="Edit the supplement"
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingLeft: space.m, paddingVertical: space.s, backgroundColor: pressed ? rowTint.pressed : 'transparent' })}
      >
        {/* the kind's badge, small: the same pill as on the Day rail */}
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: kindColors.supplement.face, alignItems: 'center', justifyContent: 'center', opacity: s.log ? 0.55 : 1 }}>
          <SymbolView name="pills.fill" size={12} weight="semibold" tintColor={kindColors.supplement.icon} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ ...type.item, color: s.log ? paper.mute : paper.ink }}>
            {s.name}
          </Text>
          <Text numberOfLines={2} style={{ ...type.small, color: missed ? orange.edge : paper.mute }}>
            {sub}
          </Text>
        </View>
      </Pressable>
      {when === 'today' ? (
        <TaskCheck value={!!s.log} onChange={onToggle} label={`Taken: ${s.name}`} />
      ) : s.log ? (
        <SymbolView name="checkmark.circle.fill" size={22} tintColor={orange.base} accessibilityLabel="Taken" />
      ) : null}
    </View>
  );
}
