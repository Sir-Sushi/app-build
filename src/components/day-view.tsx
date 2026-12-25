import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ActionSheetIOS, Pressable, Text, View } from 'react-native';
import Animated, { scrollTo, useAnimatedProps, useAnimatedRef, useFrameCallback, useScrollOffset, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addEvent, openEvent } from '@/calendar';
import { DayTimeline } from '@/components/day-timeline';
import { SectionHead } from '@/components/section-head';
import { addMinutes, ymd } from '@/lib/dates';
import { DragLockContext } from '@/lib/drag-lock';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';
import { useDayData } from '@/lib/use-day-data';

/** Asks "Event or task?" and opens the matching editor at `start`. */
export function createAt(start: Date, onChanged: () => void) {
  ActionSheetIOS.showActionSheetWithOptions(
    { options: ['New event', 'New task', 'Cancel'], cancelButtonIndex: 2, title: start.toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' }) },
    (i) => {
      if (i === 0) addEvent(start, addMinutes(start, 60)).then(onChanged);
      if (i === 1) router.push({ pathname: '/task', params: { start: start.toISOString() } });
    },
  );
}

/**
 * One day for the Calendar tab: `header` (title + date strip) and all-day events stay put; the hour timeline scrolls
 * underneath. Opens at the top; also auto-scrolls while dragging a block near an edge.
 */
export function DayView({ day, header }: { day: Date; header: React.ReactNode }) {
  const db = useSQLiteContext();
  const { events, tasks, meals, supplements, lessons, error, reload } = useDayData(day);
  const insets = useSafeAreaInsets();
  const lock = useSharedValue(0);
  const autoSpeed = useSharedValue(0);
  const scrollDelta = useSharedValue(0);
  const contentH = useSharedValue(0);
  const viewH = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useScrollOffset(scrollRef);
  const scrollProps = useAnimatedProps(() => ({ scrollEnabled: lock.get() === 0 }));
  const minY = 0; // the header sits above the scroll view, so there's no top inset
  // another day remounts this view (keyed by day), so it opens at the top; coming back from a task or event keeps the scroll
  const extraBottom = insets.bottom + 60; // tab bar

  // While a block is dragged near the top/bottom edge, scroll the day and let the block ride along.
  useFrameCallback(() => {
    const speed = autoSpeed.get();
    if (!speed || !lock.get()) return;
    const cur = scrollY.get();
    const max = Math.max(minY, contentH.get() - viewH.get() + extraBottom);
    const next = Math.min(Math.max(cur + speed, minY), max);
    if (next === cur) return;
    scrollTo(scrollRef, 0, next, false);
    scrollDelta.set(scrollDelta.get() + next - cur);
  });

  const allDay = events.filter((e) => e.event.allDay);
  const timed = events.filter((e) => !e.event.allDay);
  const blockTasks = tasks.filter((t) => t.start && t.due === ymd(day));

  return (
    <DragLockContext value={{ lock, autoSpeed, scrollDelta }}>
      <View style={{ flex: 1, backgroundColor: paper.body }}>
        <View style={{ paddingTop: insets.top, paddingBottom: space.s, borderBottomWidth: 1, borderBottomColor: paper.hair }}>
          {header}
          {error ? <Text selectable style={{ ...type.small, color: orange.bottom, paddingHorizontal: space.l }}>{error}</Text> : null}
          {allDay.length ? (
            <View style={{ paddingHorizontal: space.l, paddingTop: space.m, flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {allDay.map((e) => (
                <Pressable
                  key={e.event.id + e.event.startDate}
                  onPress={() => openEvent(db, e.event).then(reload)}
                  accessibilityRole="button"
                  style={{ ...keys[e.own ? 'black' : 'light'], borderRadius: radius.s, borderCurve: 'continuous', paddingHorizontal: space.m, paddingVertical: 6 }}
                >
                  <Text numberOfLines={1} style={{ fontFamily: font.title, fontSize: 14, color: keyText[e.own ? 'black' : 'light'].title }}>
                    {e.event.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
        <Animated.ScrollView
          ref={scrollRef}
          animatedProps={scrollProps}
          onLayout={(e) => viewH.set(e.nativeEvent.layout.height)}
          onContentSizeChange={(_, h) => contentH.set(h)}
          contentInsetAdjustmentBehavior="automatic"
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 120 }}
        >
          <SectionHead title="Day" meta="Hold a time to add" />
          <View style={{ paddingRight: space.l }}>
            <DayTimeline day={day} events={timed} tasks={blockTasks} lessons={lessons} meals={meals} supplements={supplements} onChanged={reload} onCreateAt={(s) => createAt(s, reload)} />
          </View>
        </Animated.ScrollView>
      </View>
    </DragLockContext>
  );
}
