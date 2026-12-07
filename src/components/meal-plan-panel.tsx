import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { Led } from '@/components/led';
import { SectionHead } from '@/components/section-head';
import { mealTime, type FoodLog, type plannedMeals } from '@/food';
import { mealLabel, sum } from '@/lib/nutrition';
import { font, kindColors, orange, paper, radius, rowTint, space, type } from '@/lib/theme';

type Planned = Awaited<ReturnType<typeof plannedMeals>>[number];
type Row = { meal: string; time: string; foods: string; kcal: number; protein: number; state: 'eaten' | 'planned' | 'aim' };

/**
 * The day's meal plan as one glass panel (DESIGN.md, Food "Plan"): every planned, aimed or eaten meal in time order, with its
 * foods and what it brings. The next meal to eat is tinted with a lit LED; eaten ones carry a green check; past ones fade.
 * Tap: confirm planned food, log into an aim, or open an eaten meal. Nothing planned that day: no panel.
 */
export function MealPlanPanel({ date, planned, eaten, now }: { date: string; planned: Planned[]; eaten: FoodLog[]; now: Date }) {
  if (!planned.length) return null;
  const rows: Row[] = [
    ...planned.map((p) => ({
      meal: p.meal,
      time: p.time,
      foods: p.items.map((i) => `${i.name.split(' · ')[0]}${i.grams ? ` ${Math.round(i.grams)} g` : ''}`).join(' · '),
      kcal: p.items.length ? p.kcal : (p.aim?.kcal ?? 0),
      protein: p.items.length ? sum(p.items).protein : (p.aim?.protein ?? 0),
      state: p.items.length ? ('planned' as const) : ('aim' as const),
    })),
    // meals already eaten that day stay in the plan, ticked
    ...[...new Set(eaten.map((l) => l.meal))]
      .filter((m) => !planned.some((p) => p.meal === m))
      .map((m) => {
        const logs = eaten.filter((l) => l.meal === m);
        const n = sum(logs);
        return { meal: m, time: mealTime(m), foods: logs.map((l) => l.name.split(' · ')[0]).join(' · '), kcal: n.kcal, protein: n.protein, state: 'eaten' as const };
      }),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const at = (t: string) => new Date(`${date}T${t}`).getTime();
  // the next one to eat: the first not eaten that isn't more than an hour behind
  const next = rows.find((r) => r.state !== 'eaten' && at(r.time) > now.getTime() - 3600000);
  const left = rows.filter((r) => r.state !== 'eaten');
  const meta = left.length ? `${left.length} to eat · ${Math.round(left.reduce((s, r) => s + r.kcal, 0))} kcal` : 'All eaten';

  return (
    <>
      <SectionHead title="Plan" meta={meta} />
      <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
        {rows.map((r, i) => (
          <PlanRow key={r.meal} row={r} date={date} next={r === next} past={r !== next && r.state !== 'eaten' && at(r.time) < now.getTime()} last={i === rows.length - 1} />
        ))}
      </Glass>
    </>
  );
}

function PlanRow({ row: r, date, next, past, last }: { row: Row; date: string; next: boolean; past: boolean; last: boolean }) {
  const eaten = r.state === 'eaten';
  const label = mealLabel(r.meal);
  const sub = r.state === 'aim' ? 'No food chosen yet' : r.foods;
  const open = () =>
    router.push({ pathname: r.state === 'planned' ? '/food-confirm' : r.state === 'aim' ? '/food-add' : '/food-meal', params: { date, meal: r.meal } });
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={[r.time, label, eaten ? 'eaten' : next ? 'next' : null, sub, `${r.state === 'aim' ? 'aim ' : ''}${Math.round(r.kcal)} kilocalories`, `${Math.round(r.protein)} grams protein`]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={r.state === 'planned' ? 'Confirm what you ate' : r.state === 'aim' ? 'Log food for this meal' : 'Opens the meal'}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        minHeight: 56,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: paper.hair,
        backgroundColor: pressed ? rowTint.pressed : next ? rowTint.live : 'transparent',
        opacity: past ? 0.55 : 1,
      })}
    >
      {/* time, with the LED on the next meal or a check on an eaten one */}
      <View style={{ width: 44, alignItems: 'center', gap: 4 }}>
        <Text style={{ ...type.time, fontSize: 13, color: next ? orange.edge : paper.mute }}>{r.time}</Text>
        {next ? <Led on /> : eaten ? <SymbolView name="checkmark.circle.fill" size={14} tintColor={kindColors.meal.icon} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={type.item}>
          {label}
        </Text>
        <Text numberOfLines={2} style={type.small}>
          {sub}
        </Text>
      </View>
      {/* what it brings; an aim says so */}
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: paper.ink, fontVariant: ['tabular-nums'] }}>
          {Math.round(r.kcal)}
          <Text style={{ ...type.caps, fontSize: 11 }}> kcal</Text>
        </Text>
        <Text style={{ ...type.caps, fontSize: 11, fontVariant: ['tabular-nums'] }}>
          {r.state === 'aim' ? 'aim · ' : ''}
          {Math.round(r.protein)} g protein
        </Text>
      </View>
      <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={paper.mute} />
    </Pressable>
  );
}
