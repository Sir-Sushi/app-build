import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useRef } from 'react';
import { InputAccessoryView, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { SwipeRow } from '@/components/swipe-row';
import { fmtDuration, fmtKg, type ExerciseKind, type SetType, type SetValues } from '@/lib/lifting';
import { font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';

type Field = 'weight' | 'reps' | 'duration_sec' | 'distance_m';
const KEYPAD = 'set-keypad';
const COLUMNS: Record<ExerciseKind, { field: Field; label: string }[]> = {
  weight_reps: [
    { field: 'weight', label: 'kg' },
    { field: 'reps', label: 'reps' },
  ],
  weighted_bw: [
    { field: 'weight', label: '+kg' },
    { field: 'reps', label: 'reps' },
  ],
  assisted_bw: [
    { field: 'weight', label: '−kg' },
    { field: 'reps', label: 'reps' },
  ],
  bodyweight: [{ field: 'reps', label: 'reps' }],
  duration: [{ field: 'duration_sec', label: 'time' }],
  distance_time: [
    { field: 'distance_m', label: 'km' },
    { field: 'duration_sec', label: 'time' },
  ],
};

const show = (field: Field, v: number | null) => {
  if (v == null) return '';
  if (field === 'duration_sec') return fmtDuration(v);
  if (field === 'distance_m') return fmtKg(v / 1000);
  return fmtKg(v);
};
/** Text → stored value: "1:30" → 90 s, "5,2" km → 5200 m. Empty → null. */
const parse = (field: Field, s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  if (field === 'duration_sec') {
    const [a, b] = t.split(':');
    const sec = b != null ? Number(a) * 60 + Number(b) : Number(a) * 60; // plain number = minutes
    return Number.isFinite(sec) ? Math.round(sec) : null;
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  if (field === 'distance_m') return Math.round(n * 1000);
  if (field === 'reps') return Math.round(n);
  return n;
};

export const previousText = (kind: ExerciseKind, s: SetValues | undefined) => {
  if (!s) return '–';
  const cols = COLUMNS[kind].map((c) => show(c.field, s[c.field]));
  return cols.every((c) => !c) ? '–' : cols.join(' × ');
};

/** "55 kg × 8 reps", for places without column headers (the lock screen). */
export const setText = (kind: ExerciseKind, s: SetValues | undefined) =>
  COLUMNS[kind]
    .map((c) => [show(c.field, s?.[c.field] ?? null), c.label] as const)
    .filter(([v]) => v)
    .map(([v, l]) => (l === 'time' ? v : `${v} ${l}`))
    .join(' × ');

export const setLabel = (sets: { type: SetType }[], i: number) => {
  const t = sets[i].type;
  if (t === 'warmup') return 'W';
  if (t === 'drop') return 'D';
  if (t === 'failure') return 'F';
  return String(sets.slice(0, i + 1).filter((s) => s.type === 'normal').length);
};

export function SetHeader({ kind, live, rpe }: { kind: ExerciseKind; live: boolean; rpe?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.s, paddingBottom: space.xs }}>
      <Text style={{ ...type.caps, width: 36, textAlign: 'center' }}>Set</Text>
      {live ? <Text style={{ ...type.caps, flex: 1 }}>Previous</Text> : <View style={{ flex: 1 }} />}
      {COLUMNS[kind].map((c) => (
        <Text key={c.field} style={{ ...type.caps, width: 64, textAlign: 'center' }}>
          {c.label}
        </Text>
      ))}
      {rpe ? <Text style={{ ...type.caps, width: 44, textAlign: 'center' }}>RPE</Text> : null}
      {live ? (
        <View style={{ width: 44, alignItems: 'center' }}>
          <SymbolView name="checkmark" size={13} weight="bold" tintColor={paper.mute} />
        </View>
      ) : null}
    </View>
  );
}

type Props = {
  kind: ExerciseKind;
  set: SetValues & { rpe?: number | null };
  rpe?: boolean; // show the effort column (6–10)
  label: string;
  previous?: string; // live mode
  prevSet?: SetValues; // last time: its values show as grey placeholders
  done?: boolean; // live mode
  onChange: (v: Partial<SetValues & { rpe: number | null }>) => void;
  onToggleDone?: (typed: Partial<SetValues>) => void; // live mode: gets what was typed but not saved yet
  onPickType: () => void;
  onDelete: () => void;
};

/** One set: type label (tap to change), previous, value fields, and ✓ in a live workout. Swipe left to delete. */
export function SetRow({ kind, set, label, previous, prevSet, done, rpe, onChange, onToggleDone, onPickType, onDelete }: Props) {
  const live = !!onToggleDone;
  // typed but not yet saved: a tick while the keypad is up must log these, and leaving a field untouched saves nothing
  const typed = useRef<Partial<SetValues>>({});
  // one accent only (DESIGN.md): warm-up = orange text, drop/failure = black key, normal = light key
  const special = set.type === 'drop' || set.type === 'failure';
  const labelColor = set.type === 'warmup' ? orange.bottom : special ? keyText.black.title : paper.ink;
  return (
    <SwipeRow onSwipeLeft={onDelete}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.s,
          paddingVertical: 4,
          borderRadius: radius.s,
          backgroundColor: done ? 'rgba(238,90,36,0.12)' : paper.body,
        }}
      >
        <Pressable onPress={onPickType} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Set ${label}, change type`} style={{ ...(special ? keys.black : keys.light), width: 36, height: 40, borderRadius: radius.s, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: font.capsBold, fontSize: 15, color: labelColor }}>{label}</Text>
        </Pressable>
        {live ? (
          <Text numberOfLines={1} style={{ ...type.small, flex: 1, fontVariant: ['tabular-nums'] }}>
            {previous}
          </Text>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {COLUMNS[kind].map((c) => (
          <TextInput
            key={`${c.field}-${set[c.field]}`} // re-seed when the stored value changes (e.g. prefill)
            defaultValue={show(c.field, set[c.field])}
            onChangeText={(t) => {
              typed.current[c.field] = parse(c.field, t);
            }}
            onEndEditing={() => {
              if (!(c.field in typed.current)) return;
              onChange({ [c.field]: typed.current[c.field] ?? null });
              delete typed.current[c.field];
            }}
            inputAccessoryViewID={KEYPAD}
            keyboardType={c.field === 'reps' ? 'number-pad' : c.field === 'duration_sec' ? 'numbers-and-punctuation' : 'decimal-pad'}
            placeholder={(prevSet && show(c.field, prevSet[c.field])) || (c.field === 'duration_sec' ? '0:00' : '0')}
            placeholderTextColor={paper.faint}
            selectTextOnFocus
            accessibilityLabel={`${c.label}, set ${label}`}
            style={{
              width: 64,
              height: 40,
              borderRadius: radius.s,
              borderWidth: 1,
              borderColor: done ? 'transparent' : paper.hair,
              backgroundColor: done ? 'transparent' : paper.key,
              textAlign: 'center',
              fontFamily: font.capsBold,
              fontSize: 16,
              color: paper.ink,
              fontVariant: ['tabular-nums'],
            }}
          />
        ))}
        {rpe ? (
          <TextInput
            key={`rpe-${set.rpe}`}
            defaultValue={set.rpe != null ? String(set.rpe) : ''}
            onEndEditing={(e) => {
              const v = Number(e.nativeEvent.text.replace(',', '.'));
              onChange({ rpe: e.nativeEvent.text.trim() && Number.isFinite(v) ? Math.min(10, Math.max(1, v)) : null });
            }}
            keyboardType="decimal-pad"
            inputAccessoryViewID={KEYPAD}
            placeholder="–"
            placeholderTextColor={paper.faint}
            selectTextOnFocus
            accessibilityLabel={`RPE, set ${label}`}
            style={{ width: 44, height: 40, borderRadius: radius.s, borderWidth: 1, borderColor: done ? 'transparent' : paper.hair, backgroundColor: done ? 'transparent' : paper.key, textAlign: 'center', fontFamily: font.capsBold, fontSize: 15, color: paper.ink }}
          />
        ) : null}
        {live ? (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(done ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
              const t = typed.current;
              typed.current = {};
              Keyboard.dismiss();
              onToggleDone!(t);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: !!done }}
            accessibilityLabel={`Set ${label} done`}
            style={({ pressed }) => ({
              ...(done ? keys.orange : keys.light),
              width: 44,
              height: 40,
              borderRadius: radius.s,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ translateY: pressed ? 2 : 0 }],
            })}
          >
            <SymbolView name="checkmark" size={16} weight="heavy" tintColor={done ? keyText.orange.title : paper.faint} />
          </Pressable>
        ) : null}
      </View>
    </SwipeRow>
  );
}

/** A "Done" bar above the number pads, which have no return key. Render once per screen that has set rows. */
export function KeypadDone() {
  return (
    <InputAccessoryView nativeID={KEYPAD}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: paper.body, borderTopWidth: 1, borderTopColor: paper.hair, paddingHorizontal: space.l }}>
        <Pressable onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel="Hide keypad" style={({ pressed }) => ({ minWidth: 64, height: 44, alignItems: 'flex-end', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          {/* orange.edge: 4.7:1 on paper (orange.bottom is only 3.5:1) */}
          <Text style={{ fontFamily: font.title, fontSize: 16, color: orange.edge }}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}
