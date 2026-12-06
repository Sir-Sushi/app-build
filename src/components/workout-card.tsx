import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { Glass } from '@/components/glass';
import { MuscleMap } from '@/components/muscle-map';
import { loadFromCounts, type WorkoutCard as Card } from '@/gym';
import { fmtAgo, fmtShortDay, fmtTime } from '@/lib/dates';
import { fmtKg } from '@/lib/lifting';
import { font, paper, radius, space, type } from '@/lib/theme';

const SHOWN = 3;

/** A finished workout as a card: totals, the first exercises with photos, and the muscles it hit. Tap for every set. */
export function WorkoutCard({ w }: { w: Card }) {
  const min = Math.round((new Date(w.end!).getTime() - new Date(w.start).getTime()) / 60000);
  const load = loadFromCounts(w.exercises);
  const more = w.exercises.length - SHOWN;
  const stats = [
    { label: 'Time', value: min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}min` : `${min}min` },
    { label: 'Volume', value: `${fmtKg(w.volume)} kg` },
    { label: 'Sets', value: `${w.sets}` },
  ];
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/history/[id]', params: { id: w.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${w.name}, ${fmtShortDay(new Date(w.start))}, ${fmtAgo(new Date(w.start))}, ${stats.map((s) => `${s.label} ${s.value}`).join(', ')}`}
      style={({ pressed }) => ({ marginHorizontal: space.l, marginBottom: space.m, transform: [{ scale: pressed ? 0.99 : 1 }] })}
    >
      <Glass style={{ borderRadius: radius.l, borderCurve: 'continuous', padding: space.l, gap: space.m }}>
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <View style={{ flex: 1, gap: space.s }}>
            <View style={{ gap: space.xs }}>
              <Text numberOfLines={2} style={{ fontFamily: font.title, fontSize: 19, color: paper.ink }}>
                {w.name}
              </Text>
              <Text style={type.caps}>
                {fmtAgo(new Date(w.start))} · {fmtShortDay(new Date(w.start))} · {fmtTime(new Date(w.start))}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: space.l, paddingTop: space.s }}>
              {stats.map((s) => (
                <View key={s.label} style={{ gap: 2 }}>
                  <Text style={type.caps}>{s.label}</Text>
                  <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink, fontVariant: ['tabular-nums'] }}>{s.value}</Text>
                </View>
              ))}
            </View>
          </View>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <MuscleMap load={load} scale={0.2} legend={false} />
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: paper.hair }} />

        {w.exercises.slice(0, SHOWN).map((e, i) => {
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <ExerciseThumb id={e.exercise_id} images={e.images} name={e.name} size={48} />
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.medium, fontSize: 16, color: paper.ink }}>
                {e.sets} {e.sets === 1 ? 'set' : 'sets'} {e.name}
              </Text>
            </View>
          );
        })}
        {more > 0 ? (
          <Text style={{ ...type.small, textAlign: 'center' }}>
            See {more} more exercise{more > 1 ? 's' : ''}
          </Text>
        ) : null}
      </Glass>
    </Pressable>
  );
}
