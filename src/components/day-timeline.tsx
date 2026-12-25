import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { GestureDetector, useLongPressGesture } from 'react-native-gesture-handler';
import { deleteEvent, isMissedWorkout, moveEvent, openEvent, routineIdOf, WORKOUT_TAG } from '@/calendar';
import { LessonCell } from '@/components/lesson-cell';
import { TimelineBlock } from '@/components/timeline-block';
import { addMinutes, fmtTime, minutesIntoDay, sameDay, startOfDay, ymd } from '@/lib/dates';
import { layoutBlocks } from '@/lib/layout';
import { HOUR_HEIGHT, keyText, orange, paper, type } from '@/lib/theme';
import type { DayEvent, PlannedMeal } from '@/lib/use-day-data';
import { mealLabel } from '@/lib/nutrition';
import { deleteTask, moveTask, type Task } from '@/tasks';
import type { Lesson } from '@/webuntis';
import { deleteWithUndo } from '@/lib/undo';
import { supplementSub } from '@/lib/supplement-text';
import { setTaken, type DueSupplement } from '@/supplements';

const GUTTER = 52;
const LABEL_H = 18; // hour labels and the now-tag are centred on their line
const MIN_VISIBLE = 30; // shortest drawn block, in minutes, so text never gets cut off

type Props = {
  day: Date;
  events: DayEvent[]; // timed events only
  tasks: Task[]; // time-blocked tasks only
  lessons: Lesson[]; // WebUntis lessons: flat tiles, not keys, and fixed in place
  meals?: PlannedMeal[]; // planned (or timed) meals: fixed light keys, tap to confirm or log
  supplements?: DueSupplement[]; // fixed light keys at their anchor's time, tap to tick
  onChanged: () => void;
  /** Long-press on an empty slot; time snapped to 15 min. */
  onCreateAt: (start: Date) => void;
};

/** The full day, 00:00–24:00. */
export function DayTimeline({ day, events, tasks, lessons, meals = [], supplements = [], onChanged, onCreateAt }: Props) {
  const db = useSQLiteContext();
  const dayStart = startOfDay(day);
  const now = useNow();

  const items = [
    ...events.map((e) => {
      const s = new Date(e.event.startDate);
      const en = new Date(e.event.endDate);
      const start = sameDay(s, day) ? minutesIntoDay(s) : 0; // clamp multi-day events to this day
      const end = sameDay(en, day) ? minutesIntoDay(en) : 24 * 60;
      return { kind: 'event' as const, key: `e${e.event.id}${e.event.startDate}`, start, realEnd: Math.max(end, start + 15), end: Math.max(end, start + MIN_VISIBLE), e };
    }),
    ...tasks.map((t) => {
      const start = minutesIntoDay(new Date(t.start!));
      return { kind: 'task' as const, key: `t${t.id}`, start, realEnd: start + Math.max(t.duration_min, 15), end: start + Math.max(t.duration_min, MIN_VISIBLE), t };
    }),
    ...meals.map((m) => {
      const [h, mm] = m.time.split(':').map(Number);
      const start = h * 60 + mm;
      return { kind: 'meal' as const, key: `m${m.meal}`, start, realEnd: start + 30, end: start + MIN_VISIBLE, m };
    }),
    ...lessons.map((l) => {
      const start = minutesIntoDay(new Date(l.start));
      const end = minutesIntoDay(new Date(l.end));
      return { kind: 'lesson' as const, key: `l${l.id}`, start, realEnd: end, end: Math.max(end, start + MIN_VISIBLE), l };
    }),
    ...supplements.map((s) => {
      const start = minutesIntoDay(new Date(s.at));
      return { kind: 'supplement' as const, key: `s${s.id}`, start, realEnd: start + 15, end: start + MIN_VISIBLE, s };
    }),
  ];

  const nextKey = sameDay(now, day)
    ? items
        .filter((i) => i.kind !== 'lesson' && !(i.kind === 'task' && i.t.done) && !(i.kind === 'supplement' && i.s.log))
        .sort((a, b) => a.start - b.start)
        .find((i) => dayStart.getTime() + i.realEnd * 60000 > now.getTime())?.key
    : undefined;

  // The full day, 00:00 to 24:00.
  const firstHour = 0;
  const lastHour = 24;
  const hours = Array.from({ length: lastHour - firstHour + 1 }, (_, i) => firstHour + i);
  const y = (min: number) => ((min - firstHour * 60) / 60) * HOUR_HEIGHT;

  const longPress = useLongPressGesture({
    minDuration: 400,
    runOnJS: true,
    onActivate: (e) => {
      const min = firstHour * 60 + Math.floor((e.y / HOUR_HEIGHT) * 4) * 15;
      onCreateAt(addMinutes(dayStart, Math.min(Math.max(min, 0), 23 * 60 + 45)));
    },
  });

  const showNow = sameDay(now, day) && minutesIntoDay(now) >= firstHour * 60;
  return (
    <View style={{ flexDirection: 'row', paddingBottom: 12 }}>
      <View style={{ width: GUTTER }}>
        {hours.map((h, i) => (
          <Text
            key={h}
            style={{ ...type.caps, position: 'absolute', top: i * HOUR_HEIGHT - LABEL_H / 2, height: LABEL_H, lineHeight: LABEL_H, right: 8, fontVariant: ['tabular-nums'] }}
          >
            {`${String(h % 24).padStart(2, '0')}:00`}
          </Text>
        ))}
      </View>
      <View style={{ flex: 1, height: (hours.length - 1) * HOUR_HEIGHT }}>
        {/* Empty board under the blocks: hold to add something at that time. */}
        <GestureDetector gesture={longPress}>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityHint="Hold an empty time to add an event or task">
            {hours.map((h, i) => (
              <View key={h} style={{ position: 'absolute', top: i * HOUR_HEIGHT, left: 0, right: 0, height: 1, backgroundColor: paper.hair }} />
            ))}
          </View>
        </GestureDetector>

        {layoutBlocks(items).map((it) => {
          const common = {
            top: y(it.start),
            height: ((it.end - it.start) / 60) * HOUR_HEIGHT,
            startMin: it.start,
            endMin: it.realEnd,
            minDy: -y(it.start),
            maxDy: (hours.length - 1) * HOUR_HEIGHT - y(it.end),
            left: `${(it.col / it.cols) * 100}%`,
            width: `${100 / it.cols}%`,
          };
          if (it.kind === 'lesson')
            return (
              // same gaps as the event keys
              <View key={it.key} style={{ position: 'absolute', top: common.top, height: common.height, left: common.left as `${number}%`, width: common.width as `${number}%` }}>
                <LessonCell lesson={it.l} now={now} wide style={{ position: 'absolute', top: 0, bottom: 3, left: 2, right: 2 }} />
              </View>
            );
          if (it.kind === 'supplement') {
            const s = it.s;
            return (
              <TimelineBlock
                key={it.key}
                {...common}
                kind="supplement"
                tone={nextKey === it.key ? 'orange' : 'light'}
                title={s.name}
                subtitle={supplementSub(s)}
                done={!!s.log}
                draggable={false}
                onPress={() => setTaken(db, s, !s.log)} // only today's can be ticked (no backfilling)
                onCommit={async () => {}}
              />
            );
          }
          if (it.kind === 'meal') {
            const m = it.m;
            return (
              <TimelineBlock
                key={it.key}
                {...common}
                kind="meal"
                tone={nextKey === it.key ? 'orange' : 'light'}
                title={mealLabel(m.meal)}
                subtitle={m.aim ? `Aim ${Math.round(m.aim.kcal)} kcal · ${Math.round(m.aim.protein)} g protein` : `${m.items.map((i) => i.name.split(' · ')[0]).join(', ')} · ${Math.round(m.kcal)} kcal`}
                done={dayStart.getTime() + it.realEnd * 60000 < now.getTime()}
                draggable={false}
                onPress={() => router.push({ pathname: m.items.length ? '/food-confirm' : '/food-add', params: { date: ymd(day), meal: m.meal } })}
                onCommit={async () => {}}
              />
            );
          }
          if (it.kind === 'event') {
            const ev = it.e.event;
            const s = new Date(ev.startDate);
            const en = new Date(ev.endDate);
            const missed = isMissedWorkout(ev, events.map((x) => x.event), now);
            return (
              <TimelineBlock
                key={it.key}
                {...common}
                kind={routineIdOf(ev.notes) || ev.notes?.includes(WORKOUT_TAG) ? 'workout' : 'event'}
                tone={nextKey === it.key ? 'orange' : it.e.own ? 'black' : 'light'}
                title={ev.title}
                subtitle={`${missed ? 'Missed · ' : ''}${fmtTime(s)}–${fmtTime(en)}${ev.location ? ` · ${ev.location}` : ''}`}
                done={en < now && !missed}
                draggable={it.e.editable && !ev.allDay}
                onPress={() => openEvent(db, ev).then(onChanged)}
                onDelete={it.e.editable ? () => deleteWithUndo(it.key, ev.title, () => deleteEvent(db, ev)) : undefined}
                onCommit={(move, resize) => moveEvent(db, ev, addMinutes(s, move), addMinutes(en, move + resize)).then(onChanged, (e) => {
                    console.log(`[drag] saving event failed: ${String(e)}`);
                    Alert.alert("Couldn't move the event", String(e));
                    onChanged();
                  })}
              />
            );
          }
          const t = it.t;
          const s = new Date(t.start!);
          return (
            <TimelineBlock
              key={it.key}
              {...common}
              kind={t.source === 'webuntis' ? 'homework' : t.source === 'study' ? 'study' : 'task'}
              tone={nextKey === it.key ? 'orange' : 'black'}
              title={t.title}
              subtitle={`${t.source === 'webuntis' ? 'Homework' : t.source === 'study' ? 'Study' : 'Task'} · ${fmtTime(s)}–${fmtTime(addMinutes(s, t.duration_min))}`}
              done={!!t.done}
              draggable
              onPress={() => router.push({ pathname: '/task', params: { id: t.id } })}
              onDelete={() => deleteWithUndo(it.key, t.title, () => deleteTask(db, t))}
              onCommit={(move, resize) => moveTask(db, t.id, addMinutes(s, move), Math.max(15, t.duration_min + resize)).then(onChanged, (e) => {
                  console.log(`[drag] saving task failed: ${String(e)}`);
                  onChanged();
                })}
            />
          );
        })}

        {showNow ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: y(minutesIntoDay(now)) - LABEL_H / 2, height: LABEL_H, left: -GUTTER + 2, right: 0, flexDirection: 'row', alignItems: 'center', zIndex: 20 }}>
            <View style={{ backgroundColor: orange.base, borderRadius: 4, paddingHorizontal: 5, height: LABEL_H, justifyContent: 'center' }}>
              <Text style={{ ...type.caps, color: keyText.orange.title, fontVariant: ['tabular-nums'] }}>{fmtTime(now)}</Text>
            </View>
            <View style={{ flex: 1, height: 2, backgroundColor: orange.base }} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  return now;
}
