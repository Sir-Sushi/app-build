import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { SwipeRow } from '@/components/swipe-row';
import { TaskCheck } from '@/components/task-check';
import { fmtShortDay, fmtTime, fromYmd, ymd } from '@/lib/dates';
import { REPEAT_LABELS } from '@/lib/repeat';
import { deleteWithUndo } from '@/lib/undo';
import { taskKey } from '@/lib/use-day-data';
import { colors, font, paper, radius, space } from '@/lib/theme';
import { deleteTask, setDone, type Task } from '@/tasks';

type Props = { task: Task; onChanged: () => void; showDate?: boolean };

/** A to-do as a glass row with a check mark. Tap (or swipe right) to tick off, hold to edit, swipe left to delete. */
export function TaskRow({ task, onChanged, showDate }: Props) {
  const db = useSQLiteContext();
  const done = !!task.done;
  const overdue = !done && task.due != null && task.due < ymd(new Date());

  const toggle = async () => {
    if (!done) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await setDone(db, task, !done);
    onChanged();
  };
  const remove = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
    deleteWithUndo(taskKey(task), task.title, () => deleteTask(db, task));
  };

  const meta = [
    showDate && task.due ? fmtShortDay(fromYmd(task.due)) : null,
    task.start ? fmtTime(new Date(task.start)) : null,
    task.repeat !== 'none' ? REPEAT_LABELS[task.repeat] : null,
  ].filter(Boolean);

  return (
    <View style={{ marginHorizontal: space.l, marginBottom: space.s }}>
      <SwipeRow onSwipeLeft={remove} onSwipeRight={toggle} rightIcon={done ? 'arrow.uturn.backward' : 'checkmark'}>
        <Glass style={{ borderRadius: radius.m, borderCurve: 'continuous', overflow: 'hidden' }}>
          <Pressable
            onPress={toggle}
            onLongPress={() => router.push({ pathname: '/task', params: { id: task.id } })}
            accessibilityHint="Tap to tick off, hold to edit, swipe left to delete"
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingHorizontal: space.m,
              minHeight: 52,
              paddingVertical: space.s,
              backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : 'transparent',
            })}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: font.title, fontSize: 16, color: done ? paper.faint : paper.ink, textDecorationLine: done ? 'line-through' : 'none' }}>
                {task.title}
              </Text>
              {meta.length ? (
                <Text style={{ fontFamily: font.medium, fontSize: 13, color: overdue ? colors.danger : paper.mute }}>{meta.join(' · ')}</Text>
              ) : null}
            </View>
            <TaskCheck value={done} onChange={toggle} label={`Done: ${task.title}`} />
          </Pressable>
        </Glass>
      </SwipeRow>
    </View>
  );
}
