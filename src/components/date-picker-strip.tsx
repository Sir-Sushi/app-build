import * as Haptics from 'expo-haptics';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Glass } from '@/components/glass';
import { addDays, fmtMonth, monthGrid, sameDay, weekDays, ymd } from '@/lib/dates';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

type Props = {
  selected: Date;
  /** tapped: a day was tapped (not a week or month swipe). */
  onSelect: (d: Date, tapped?: boolean) => void;
  onToday: () => void;
  month: boolean; // false = one week, true = whole month grid
  /** Week ↔ month: the grabber at the bottom, or dragging the panel down (month) or up (week). Leave out for a week-only strip (Food). */
  onToggleMonth?: () => void;
  busyDays: Set<string>; // YYYY-MM-DD with events or time-blocked tasks → dot
};

/** Week strip (swipe for next/previous week) or month grid (swipe for months) on a glass panel; drag down/up or tap the grabber to switch. */
export function DatePickerStrip({ selected, onSelect, onToday, month, busyDays, onToggleMonth }: Props) {
  const days = month ? monthGrid(selected) : weekDays(selected);
  const today = new Date();

  const go = (dir: 1 | -1) => {
    Haptics.selectionAsync();
    if (month) onSelect(new Date(selected.getFullYear(), selected.getMonth() + dir, 1));
    else onSelect(addDays(selected, 7 * dir));
  };
  const toggle = () => {
    Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    onToggleMonth?.();
  };
  // one pan for both axes: sideways changes week/month, down opens the month, up folds it to the week
  const swipe = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-20, 20],
    activeOffsetY: [-20, 20],
    onDeactivate: (e) => {
      if (e.canceled) return;
      if (Math.abs(e.translationX) > Math.abs(e.translationY)) {
        if (Math.abs(e.translationX) > 50) go(e.translationX < 0 ? 1 : -1);
      } else if (onToggleMonth && (e.translationY > 40 ? !month : e.translationY < -40 && month)) toggle();
    },
  });

  return (
    <GestureDetector gesture={swipe}>
      <Glass
        accessibilityHint={`Swipe left or right to change ${month ? 'month' : 'week'}${onToggleMonth ? `, ${month ? 'up to show the week' : 'down to show the month'}` : ''}`}
        style={{ marginHorizontal: space.l, marginTop: space.l, padding: space.s, borderRadius: radius.xl, borderCurve: 'continuous', gap: space.xs }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.s, minHeight: 32 }}>
          <Text style={{ fontFamily: font.title, fontSize: 17, color: paper.ink }}>{fmtMonth(selected)}</Text>
          {!sameDay(selected, today) ? (
            <Pressable onPress={onToday} hitSlop={10} accessibilityRole="button">
              <Text style={{ ...type.caps, color: orange.bottom }}>Back to today</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {WEEKDAYS.map((l) => (
            <Text key={l} style={{ ...type.caps, flex: 1, textAlign: 'center' }}>
              {l}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {days.map((d) => {
            const isSel = sameDay(d, selected);
            const isToday = sameDay(d, today);
            const outside = month && d.getMonth() !== selected.getMonth();
            return (
              <Pressable
                key={ymd(d)}
                onPress={() => {
                  Haptics.selectionAsync();
                  if (month) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); // folds to the week
                  onSelect(d, true);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSel }}
                accessibilityLabel={d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
                style={{ width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3, gap: 4 }}
              >
                <View
                  style={{
                    ...(isSel ? keys[isToday ? 'orange' : 'black'] : {}),
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    borderCurve: 'continuous',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: font.capsBold,
                      fontSize: 17,
                      fontVariant: ['tabular-nums'],
                      color: isSel ? keyText[isToday ? 'orange' : 'black'].title : isToday ? orange.bottom : outside ? paper.faint : paper.ink,
                    }}
                  >
                    {d.getDate()}
                  </Text>
                </View>
                <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: busyDays.has(ymd(d)) ? paper.ink : 'transparent' }} />
              </Pressable>
            );
          })}
        </View>
        {/* grabber: like a sheet's, the panel's own handle for week ↔ month */}
        {onToggleMonth ? (
          <Pressable
            onPress={toggle}
            hitSlop={{ top: 10, bottom: 10, left: 40, right: 40 }}
            accessibilityRole="button"
            accessibilityLabel={month ? 'Show week' : 'Show month'}
            style={{ alignSelf: 'center', height: 24, width: 80, alignItems: 'center', justifyContent: 'center', marginTop: -space.xs, marginBottom: -space.xs }}
          >
            <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: paper.mute }} />
          </Pressable>
        ) : null}
      </Glass>
    </GestureDetector>
  );
}
