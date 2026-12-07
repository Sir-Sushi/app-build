import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SwipeRow } from '@/components/swipe-row';
import { TaskCheck } from '@/components/task-check';
import { fmtTime } from '@/lib/dates';
import type { DayItem } from '@/lib/day-items';
import { font, keys, kindColors, orange, paper, radius, space, type } from '@/lib/theme';

const BADGE = 30;
const KIND_LABEL = { meal: 'Meal', workout: 'Workout', homework: 'Homework', study: 'Study', task: 'Task', event: 'Event', supplement: 'Supplement' } as const;

const gapText = (ms: number) => {
  const m = Math.round(ms / 60000);
  return `${m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`} free`;
};

/**
 * The day as a rail (like Food's meals): time on the left, a symbol badge per kind on the line (green fork = meal, black dumbbell =
 * workout, blue book = homework, rust cap = study, light = your own task or event), then title and detail as plain text. Only
 * the item on now or next sits on a raised key, with "Now" / "Next · in 40 min" over its title. Gaps of an hour or more read
 * "2 h 35 free" on the line.
 */
export function DayRail({
  items,
  focus,
  now,
  onPress,
  onLongPress,
  onDelete,
  onToggle,
}: {
  items: DayItem[];
  focus: DayItem | undefined;
  now: Date;
  onPress: (it: DayItem) => void;
  onLongPress: (it: DayItem) => void;
  onDelete: (it: DayItem) => void;
  onToggle: (it: DayItem, done: boolean) => void;
}) {
  return (
    <View style={{ paddingHorizontal: space.l }}>
      {items.map((it, i) => {
        const prev = items[i - 1];
        const gap = prev?.end && it.start ? it.start.getTime() - prev.end.getTime() : 0;
        const k = kindColors[it.kind];
        const on = it === focus;
        const live = !!(it.start && it.end && it.start <= now && it.end > now);
        // a missed slot or an untaken supplement stays at full strength: it still needs doing
        const past = it.supplement ? !!it.supplement.log : !it.missed && (!!(it.end && it.end <= now) || !!it.task?.done); // a missed slot stays at full strength: it needs doing
        const first = i === 0;
        const last = i === items.length - 1;
        const row = (
          <Pressable
            onPress={() => onPress(it)}
            onLongPress={it.task || it.supplement ? () => onLongPress(it) : undefined}
            accessibilityRole="button"
            accessibilityLabel={[it.start ? fmtTime(it.start) : 'All day', KIND_LABEL[it.kind], it.title, it.sub, live ? 'now' : on ? 'next' : null, past ? 'over' : null].filter(Boolean).join(', ')}
            accessibilityHint={it.editable ? 'Swipe left to delete' : undefined}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'stretch', backgroundColor: paper.body, opacity: past ? 0.55 : pressed && !on ? 0.6 : 1 })}
          >
            <Text style={{ ...type.time, width: 50, paddingTop: on ? 20 : 15, color: on ? paper.ink : paper.mute }}>{it.start ? fmtTime(it.start) : 'All'}</Text>
            {/* the line and this item's badge */}
            <View style={{ width: BADGE, alignItems: 'center' }}>
              <View style={{ position: 'absolute', top: first ? 24 : 0, bottom: last ? undefined : 0, height: last ? 24 : undefined, width: 2, backgroundColor: paper.hair }} />
              <View
                style={{
                  marginTop: on ? 14 : 9,
                  width: BADGE,
                  height: BADGE,
                  borderRadius: BADGE / 2,
                  backgroundColor: k.face,
                  borderWidth: k.face === paper.key ? 1 : 0,
                  borderColor: paper.hair,
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: on ? `0 0 0 3px ${paper.body}, 0 0 0 5px ${orange.base}` : undefined, // ringed in orange: the one that matters now
                }}
              >
                <SymbolView name={k.symbol as SFSymbol} size={14} weight="semibold" tintColor={k.icon} />
              </View>
            </View>
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                marginLeft: space.s,
                marginVertical: on ? space.xs : 0,
                paddingVertical: on ? space.m : space.s,
                paddingHorizontal: on ? space.m : space.xs,
                minHeight: 52,
                ...(on ? { ...keys.light, borderRadius: radius.m, borderCurve: 'continuous' as const } : null),
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                {on ? (
                  <Text style={{ ...type.caps, color: orange.edge }}>{live ? 'Now' : `Next${it.start ? ` · ${until(it.start, now)}` : ''}`}</Text>
                ) : null}
                <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 16, color: paper.ink, textDecorationLine: past ? 'line-through' : 'none' }}>
                  {it.title}
                </Text>
                <Text numberOfLines={1} style={type.small}>
                  {it.sub}
                </Text>
              </View>
              {it.task ? <TaskCheck value={!!it.task.done} onChange={(v) => onToggle(it, v)} label={`Done: ${it.title}`} /> : null}
              {it.supplement ? <TaskCheck value={!!it.supplement.log} onChange={(v) => onToggle(it, v)} label={`Taken: ${it.title}`} /> : null}
            </View>
          </Pressable>
        );
        return (
          <Fragment key={it.key}>
            {gap >= 60 * 60000 ? (
              <View style={{ flexDirection: 'row', height: 26 }}>
                <View style={{ width: 50 }} />
                <View style={{ width: BADGE, alignItems: 'center' }}>
                  <View style={{ position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: paper.hair }} />
                </View>
                <Text style={{ ...type.caps, marginLeft: space.s + space.xs, alignSelf: 'center' }}>{gapText(gap)}</Text>
              </View>
            ) : null}
            {it.editable ? <SwipeRow onSwipeLeft={() => onDelete(it)}>{row}</SwipeRow> : row}
          </Fragment>
        );
      })}
    </View>
  );
}

function until(d: Date, now: Date) {
  const m = Math.round((d.getTime() - now.getTime()) / 60000);
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return h < 12 ? `in ${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `at ${fmtTime(d)}`;
}
