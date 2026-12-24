import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { JARVIS_ROOM } from '@/components/jarvis-key';
import { ChartScrollView } from '@/components/chart-touch';
import { BarChart } from '@/components/bar-chart';
import { PaperTitle, SectionHead } from '@/components/section-head';
import { getTargets, mealTotals } from '@/food';
import { addDays, fromYmd, ymd } from '@/lib/dates';
import { avgLogged, dailySeries, MEALS, type DayRow, type Macro, type Targets } from '@/lib/nutrition';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '3 months' },
];
const METRICS: { key: Macro; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
];

/** What you ate per day over a period: one chart for calories or a macro, for the whole day or one meal, plus averages and each meal's share. */
export default function FoodStats() {
  const db = useSQLiteContext();
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState<Macro>('kcal');
  const [meal, setMeal] = useState<string | undefined>(undefined); // undefined = all meals
  const [rows, setRows] = useState<DayRow[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);

  const today = new Date();
  const dates = Array.from({ length: days }, (_, i) => ymd(addDays(today, i - days + 1)));
  useFocusEffect(
    useCallback(() => {
      const end = new Date();
      Promise.all([mealTotals(db, ymd(addDays(end, 1 - days)), ymd(end)), getTargets(db)]).then(([r, t]) => {
        setRows(r);
        setTargets(t);
      });
    }, [db, days]),
  );

  const m = METRICS.find((x) => x.key === metric)!;
  const series = dailySeries(rows, dates, metric, meal);
  const dayKcal = dailySeries(rows, dates, 'kcal');
  const logged = dayKcal.filter((v) => v > 0).length;
  const onTarget = targets ? dayKcal.filter((v) => v > 0 && Math.abs(v - targets.kcal) <= targets.kcal * 0.1).length : 0;
  const avg = (k: Macro) => avgLogged(dailySeries(rows, dates, k, meal));
  const mealAvgs = MEALS.map((x) => ({
    ...x,
    v: avgLogged(dailySeries(rows, dates, metric, x.id)),
  }));
  const mealMax = Math.max(1, ...mealAvgs.map((x) => x.v));
  const label = (d: string) => (days <= 7 ? fromYmd(d).toLocaleDateString('en-GB', { weekday: 'narrow' }) : `${fromYmd(d).getDate()}`);

  const chip = (on: boolean, text: string, onPress: () => void, a11y?: string) => (
    <Pressable
      key={text}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={a11y ?? text}
      style={({ pressed }) => ({
        ...(on ? keys.black : keys.light),
        flexGrow: 1,
        height: 36,
        paddingHorizontal: space.m,
        borderRadius: radius.s + 2,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      <Text
        style={{
          fontFamily: font.title,
          fontSize: 13,
          color: on ? keyText.black.title : paper.ink,
        }}
      >
        {text}
      </Text>
    </Pressable>
  );

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ChartScrollView style={{ backgroundColor: paper.body }} contentContainerStyle={{ paddingBottom: JARVIS_ROOM }}>
        <PaperTitle title="Nutrition" left="What you ate, day by day and meal by meal" />

        <View
          style={{
            flexDirection: 'row',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.l,
          }}
        >
          {RANGES.map((r) => chip(days === r.days, r.label, () => setDays(r.days)))}
        </View>
        <View
          style={{
            flexDirection: 'row',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.s,
          }}
        >
          {METRICS.map((x) => chip(metric === x.key, x.label, () => setMetric(x.key)))}
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.s,
          }}
        >
          {chip(!meal, 'All meals', () => setMeal(undefined))}
          {MEALS.map((x) => chip(meal === x.id, x.label.replace('-workout', ''), () => setMeal(x.id), x.label))}
        </View>

        <SectionHead title={`${m.label}${meal ? ` · ${MEALS.find((x) => x.id === meal)!.label}` : ''}`} meta={`avg ${Math.round(avgLogged(series))} ${m.unit}`} />
        <BarChart values={series} labels={dates.map(label)} target={!meal && targets ? targets[metric] : undefined} unit={m.unit} />

        <SectionHead title="Averages" meta={`${logged} of ${days} days logged`} />
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
          }}
        >
          {METRICS.map((x) => (
            <View
              key={x.key}
              style={{
                ...keys.light,
                width: '48%',
                flexGrow: 1,
                borderRadius: radius.m,
                padding: space.m,
                gap: 2,
              }}
            >
              <Text style={type.caps}>{x.label}</Text>
              <Text
                style={{
                  fontFamily: font.capsBold,
                  fontSize: 22,
                  color: paper.ink,
                }}
              >
                {Math.round(avg(x.key))}
                <Text style={{ ...type.caps, fontSize: 11 }}> {x.unit}</Text>
              </Text>
              {!meal && targets ? <Text style={type.small}>goal {targets[x.key]}</Text> : null}
            </View>
          ))}
        </View>
        {!meal && targets ? (
          <Text
            style={{
              ...type.small,
              paddingHorizontal: space.l,
              paddingTop: space.s,
            }}
          >
            <Text style={{ fontFamily: font.capsBold, color: orange.bottom }}>{onTarget}</Text> of {logged} logged days within 10% of your calorie goal.
          </Text>
        ) : null}

        <SectionHead title="By meal" meta={`avg ${m.unit} on days eaten`} />
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          {mealAvgs.map((x) => (
            <Pressable
              key={x.id}
              onPress={() => setMeal(meal === x.id ? undefined : x.id)}
              accessibilityRole="button"
              accessibilityLabel={`${x.label}, average ${Math.round(x.v)} ${m.unit}. Tap to chart it.`}
              style={{ gap: 4 }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                }}
              >
                <Text
                  style={{
                    ...type.item,
                    fontSize: 14,
                    color: x.v ? paper.ink : paper.faint,
                  }}
                >
                  {x.label}
                </Text>
                <Text
                  style={{
                    fontFamily: font.capsBold,
                    fontSize: 14,
                    color: paper.ink,
                  }}
                >
                  {x.v ? `${Math.round(x.v)} ${m.unit}` : '–'}
                </Text>
              </View>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: paper.hair,
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    width: `${(x.v / mealMax) * 100}%`,
                    height: 6,
                    backgroundColor: meal === x.id ? orange.base : paper.ink,
                  }}
                />
              </View>
            </Pressable>
          ))}
        </View>
      </ChartScrollView>
    </>
  );
}
