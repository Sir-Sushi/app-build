import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { openEvent, routineIdOf } from '@/calendar';
import { beginWorkout } from '@/lib/start-workout';
import { createAt } from '@/components/day-view';
import { DisplayPanel } from '@/components/display-panel';
import { KeyRow } from '@/components/key-row';
import { MailSection } from '@/components/mail-section';
import { SchoolSection } from '@/components/school-section';
import { SectionHead } from '@/components/section-head';
import { TaskCheck } from '@/components/task-check';
import { TaskRow } from '@/components/task-row';
import { fmtTime, ymd } from '@/lib/dates';
import { dayItems, deleteItem, focusItem, toneOf } from '@/lib/day-items';
import { orange, paper, space, type } from '@/lib/theme';
import { useDayData } from '@/lib/use-day-data';
import { moveOverdueToToday, setDone as setTaskDone } from '@/tasks';

export default function Today() {
  const db = useSQLiteContext();
  const [now, setNow] = useState(() => new Date());
  // Roll over to the new day when the app comes back after midnight; refresh "now" each minute.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setNow(new Date()));
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => {
      sub.remove();
      clearInterval(t);
    };
  }, []);

  const { events, tasks, meals, lessons, error, reload } = useDayData(now);
  const today = ymd(now);
  const items = dayItems(
    events,
    tasks.filter((t) => t.start && t.due === today),
    meals,
    now,
  );
  const focus = focusItem(items, now);
  const todo = tasks.filter((t) => !t.start || (t.due !== today && !t.done));
  const open = todo.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due! < today);

  // School on the display: the lesson on now replaces "Next"; otherwise the next lesson competes with the next Day item.
  const school = lessons.map((l) => ({ ...l, start: new Date(l.start), end: new Date(l.end), cancelled: l.state === 'cancelled' }));
  const taught = school.filter((l) => !l.cancelled);
  const inLesson = taught.find((l) => l.start <= now && l.end > now);
  const nextLesson = taught.find((l) => l.start > now);
  const where = (l: { subject: string; room: string }) => [l.subject, l.room].filter(Boolean).join(' · ');
  const nextLabel = inLesson ? `Now · to ${fmtTime(inLesson.end)}` : 'Next';
  const nextLine = inLesson
    ? where(inLesson)
    : nextLesson && (!focus || nextLesson.start < focus.start!)
      ? `${where(nextLesson)} · ${minutesUntil(nextLesson.start, now)}`
      : focus
        ? `${focus.title}${focus.event?.location ? ` · ${focus.event.location}` : ''} · ${focus.start! <= now ? 'now' : minutesUntil(focus.start!, now)}`
        : null;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: paper.body }} contentContainerStyle={{ paddingTop: space.s, paddingBottom: 120 }}>
      <DisplayPanel next={nextLine} nextLabel={nextLabel} openTasks={open.length} items={items} school={school} />
      {error ? <Text selectable style={{ ...type.small, color: orange.bottom, paddingHorizontal: space.l, paddingTop: space.s }}>{error}</Text> : null}

      <SchoolSection now={now} />

      <MailSection />

      <SectionHead
        title="Day"
        right={
          <Pressable onPress={() => createAt(nextQuarterHour(), reload)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Add event or task">
            <Text style={{ ...type.caps, color: paper.ink }}>{items.length} items · + Add</Text>
          </Pressable>
        }
      />
      {items.length ? (
        items.map((it) => (
          <KeyRow
            key={it.key}
            tone={toneOf(it, focus)}
            time={it.start ? fmtTime(it.start) : 'All'}
            title={it.title}
            sub={it.sub}
            live={!!(it.start && it.end && it.start <= now && it.end > now)}
            past={!!(it.end && it.end <= now) || !!it.task?.done}
            onPress={() => {
              if (it.task) return setTaskDone(db, it.task, !it.task.done).then(reload); // tap ticks a task off
              if (it.meal) return router.push({ pathname: '/food-confirm', params: { date: today, meal: it.meal.meal } });
              const ev = it.event!;
              const routineId = routineIdOf(ev.notes);
              if (!routineId) return openEvent(ev).then(reload);
              // a scheduled routine: start it right here
              ActionSheetIOS.showActionSheetWithOptions({ title: it.title, options: ['Start workout', 'Open event', 'Cancel'], cancelButtonIndex: 2 }, (i) => {
                if (i === 0) beginWorkout(db, routineId);
                if (i === 1) openEvent(ev).then(reload);
              });
            }}
            onLongPress={it.task ? () => router.push({ pathname: '/task', params: { id: it.task!.id } }) : undefined}
            onDelete={it.editable ? () => deleteItem(db, it) : undefined}
            right={
              it.task ? <TaskCheck value={!!it.task.done} onChange={(v) => setTaskDone(db, it.task!, v).then(reload)} label={`Done: ${it.title}`} keyTone={toneOf(it, focus)} /> : undefined
            }
          />
        ))
      ) : (
        <Text style={{ ...type.small, paddingHorizontal: space.l }}>Nothing planned today. Tap + Add, or hold a time in the Calendar tab.</Text>
      )}

      <SectionHead
        title="To do"
        right={
          overdue.length ? (
            <Pressable onPress={() => moveOverdueToToday(db).then(reload)} hitSlop={12} accessibilityRole="button">
              <Text style={{ ...type.caps, color: orange.bottom }}>Move {overdue.length} overdue to today</Text>
            </Pressable>
          ) : (
            <Text style={type.caps}>{open.length} open</Text>
          )
        }
      />
      {todo.map((t) => (
        <TaskRow key={t.id} task={t} onChanged={reload} showDate={t.due !== today} />
      ))}
      {!todo.length ? (
        <View style={{ paddingHorizontal: space.l }}>
          <Text style={type.small}>All clear. New tasks land here.</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

function minutesUntil(d: Date, now: Date) {
  const m = Math.round((d.getTime() - now.getTime()) / 60000);
  return m < 60 ? `in ${m} min` : `at ${fmtTime(d)}`;
}

function nextQuarterHour() {
  const d = new Date();
  d.setMinutes(Math.ceil((d.getMinutes() + 1) / 15) * 15, 0, 0);
  return d;
}
