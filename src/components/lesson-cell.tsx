import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, Text, View, type ViewStyle } from 'react-native';
import { fmtTime } from '@/lib/dates';
import { lessonLook } from '@/lib/lesson-look';
import { font, lessonColors, radius } from '@/lib/theme';
import type { Lesson } from '@/webuntis';

/** A flat timetable tile (School week, Calendar timeline). `wide`: full subject name and the time, for the Calendar day. */
export function LessonCell({ lesson: l, now, style, wide }: { lesson: Lesson; now: Date; style: ViewStyle; wide?: boolean }) {
  const start = new Date(l.start);
  const end = new Date(l.end);
  const { kind, label, colors: c } = lessonLook(l);
  const off = kind === 'off' || kind === 'home';
  const hw = l.homework.length > 0;
  const when = `${start.toLocaleDateString([], { weekday: 'long' })} ${fmtTime(start)}–${fmtTime(end)}`;
  const status = { exam: `exam: ${l.exam}`, home: 'cancelled, work at home', off: 'cancelled', change: `changed: ${label}`, normal: '' }[kind];

  const open = () =>
    Alert.alert(
      l.subject,
      [
        when,
        [l.wasRoom ? `${l.room} (was ${l.wasRoom})` : l.room, l.teacher].filter(Boolean).join(' · '),
        kind === 'home' ? 'Cancelled: work at home' : kind === 'off' ? 'Cancelled' : null,
        l.exam ? `Exam: ${l.exam}` : null,
        hw ? `Homework\n${l.homework.join('\n\n')}` : null,
        l.notes || null,
        l.also.length ? `Also in this slot\n${l.also.join('\n')}` : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
    );

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={[l.subject, when, l.room, status, hw && 'has homework', l.also.length && `${l.also.length} more in this slot`].filter(Boolean).join(', ')}
      accessibilityHint="Shows details and homework"
      style={({ pressed }) => ({
        ...style,
        borderRadius: radius.s,
        borderCurve: 'continuous',
        paddingHorizontal: 5,
        paddingVertical: 4,
        overflow: 'hidden',
        backgroundColor: c.face,
        borderWidth: kind === 'normal' ? 1 : 1.5,
        borderStyle: kind === 'off' ? 'dashed' : 'solid',
        borderColor: c.edge,
        opacity: end <= now ? 0.5 : 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.capsBold, fontSize: 13, color: c.text, textDecorationLine: off ? 'line-through' : 'none' }}>
          {wide ? l.subject : l.short || l.subject}
        </Text>
        {hw ? (
          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: lessonColors.homework, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="book.closed.fill" size={9} tintColor="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: font.caps, fontSize: 11, color: c.sub }}>
        {wide ? [`${fmtTime(start)}–${fmtTime(end)}`, l.room].filter(Boolean).join(' · ') : l.room}
      </Text>
      {label || l.also.length ? (
        <View style={{ position: 'absolute', left: 5, right: 5, bottom: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.capsBold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: c.label }}>
            {label ?? ''}
          </Text>
          {l.also.length ? <Text style={{ fontFamily: font.capsBold, fontSize: 11, color: c.sub }}>+{l.also.length}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
}
