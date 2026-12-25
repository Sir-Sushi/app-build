import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { openEvent, routineIdOf } from '@/calendar';
import { beginWorkout } from '@/lib/start-workout';
import { createAt } from '@/components/day-view';
import { DisplayPanel } from '@/components/display-panel';
import { DayRail } from '@/components/day-rail';
import { MailSection } from '@/components/mail-section';
import { SchoolSection } from '@/components/school-section';
import { SectionHead } from '@/components/section-head';
import { TaskRow } from '@/components/task-row';
import { fmtTime, ymd } from '@/lib/dates';
import { dayItems, deleteItem, focusItem } from '@/lib/day-items';
import { orange, paper, space, type } from '@/lib/theme';
import { onDeleteCommitted } from '@/lib/undo';
import { useDayData } from '@/lib/use-day-data';
import { setTaken } from '@/supplements';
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

  const { events, tasks, meals, supplements, lessons, error, reload } = useDayData(now);
  useEffect(() => onDeleteCommitted(reload), [reload]); // a task added from Mail appears once its undo window ends
  const today = ymd(now);
  const items = dayItems(
    events,
    tasks.filter((t) => t.start && t.due === today),
    meals,
    now,
    supplements,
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
        <DayRail
          items={items}
          focus={focus}
          now={now}
          onPress={(it) => {
            if (it.task) return setTaskDone(db, it.task, !it.task.done).then(reload); // tap ticks a task off
            if (it.supplement) return setTaken(db, it.supplement, !it.supplement.log); // and a supplement
            if (it.meal) return router.push({ pathname: it.meal.items.length ? '/food-confirm' : '/food-add', params: { date: today, meal: it.meal.meal } }); // nothing planned yet: log it
            const ev = it.event!;
            const routineId = routineIdOf(ev.notes);
            if (!routineId) return openEvent(db, ev).then(reload);
            // a scheduled routine: start it right here
            ActionSheetIOS.showActionSheetWithOptions({ title: it.title, options: ['Start workout', 'Change day or time', 'Cancel'], cancelButtonIndex: 2 }, (i) => {
              if (i === 0) beginWorkout(db, routineId);
              if (i === 1) openEvent(db, ev).then(reload);
            });
          }}
          onLongPress={(it) => (it.supplement ? router.push({ pathname: '/supplement', params: { id: it.supplement.id } }) : router.push({ pathname: '/task', params: { id: it.task!.id } }))}
          onDelete={(it) => deleteItem(db, it)}
          onToggle={(it, v) => (it.supplement ? setTaken(db, it.supplement, v) : setTaskDone(db, it.task!, v).then(reload))}
        />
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
