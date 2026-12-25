import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { estimateFromPhoto, type Estimate } from '@/ai-food';
import { getAiKey, logLoose, setAiKey } from '@/food';
import { ymd } from '@/lib/dates';
import { fmtG, mealLabel } from '@/lib/nutrition';
import { camera as cameraLook, font, keys, keyText, orange, paper, radius, space, type } from '@/lib/theme';
import { mealAt } from '@/lib/widget-data';

// shortcut: guarded require like food-scan, so this still opens on a build without expo-camera.
let Camera: typeof import('expo-camera') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Camera = require('expo-camera');
} catch {}

// the widget opens this from a closed app too: today, the meal that fits the time, and Today to go back to
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Photograph a plate; Gemini names the foods and estimates each portion; tick what's right and log it into the meal. */
export default function FoodPhoto() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cameraLook.ground }}>
      {Camera ? (
        <PhotoEstimate cam={Camera} />
      ) : (
        <Text
          style={{
            ...type.body,
            color: cameraLook.text,
            padding: space.xl,
            marginTop: 120,
          }}
        >
          The camera needs the newer app build.
        </Text>
      )}
      <Pressable
        onPress={leave}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={({ pressed }) => ({
          ...keys.light,
          position: 'absolute',
          top: insets.top + space.s,
          left: space.l,
          borderRadius: radius.m,
          paddingHorizontal: space.l,
          height: 44,
          justifyContent: 'center',
          transform: [{ translateY: pressed ? 2 : 0 }],
        })}
      >
        <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Close</Text>
      </Pressable>
    </View>
  );
}

function PhotoEstimate({ cam }: { cam: typeof import('expo-camera') }) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string }>();
  const [p] = useState(() => ({ date: params.date ?? ymd(new Date()), meal: params.meal ?? mealAt(new Date()) }));
  const [permission, request] = cam.useCameraPermissions();
  const camera = useRef<InstanceType<typeof cam.CameraView>>(null);
  const [key, setKey] = useState<string | null | undefined>(undefined); // undefined = still loading
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    items: Estimate[];
    note: string;
  } | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  useEffect(() => {
    getAiKey(db).then(setKey);
  }, [db]);

  const askKey = () =>
    Alert.prompt(
      'Gemini API key',
      'Camera estimates food with Google Gemini. Paste a free API key from aistudio.google.com (Get API key). It’s stored on this phone only.',
      async (k) => {
        if (!k?.trim()) return;
        await setAiKey(db, k.trim());
        setKey(k.trim());
      },
      'secure-text',
    );

  const shoot = async () => {
    if (!key) return askKey();
    if (!camera.current || busy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setBusy(true);
    try {
      const photo = await camera.current.takePictureAsync({
        base64: true,
        quality: 0.3,
      }); // ~1 MB, well under the API's image limit
      if (!photo?.base64) throw new Error('The photo didn’t come through. Try again.');
      const out = await estimateFromPhoto(key, photo.base64);
      setResult(out);
      setPicked(new Set(out.items.map((_, i) => i)));
    } catch (e) {
      Alert.alert('Couldn’t estimate', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const log = async () => {
    if (!result) return;
    for (const [i, it] of result.items.entries())
      if (picked.has(i))
        await logLoose(db, p.date, p.meal, it.name, it.grams, {
          kcal: it.kcal,
          protein: it.protein,
          carbs: it.carbs,
          fat: it.fat,
          fibre: null,
          sugar: null,
          salt: null,
        });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    leave();
  };

  if (!permission) return null;
  if (!permission.granted)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: space.xl,
          gap: space.l,
        }}
      >
        <Text style={{ ...type.body, color: cameraLook.text }}>Camera access is needed to photograph your food.</Text>
        <Pressable
          onPress={request}
          accessibilityRole="button"
          style={{
            ...keys.orange,
            borderRadius: radius.m,
            height: 52,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: font.title, fontSize: 16, color: cameraLook.text }}>Allow camera</Text>
        </Pressable>
      </View>
    );

  if (result) {
    const total = result.items.reduce((n, it, i) => n + (picked.has(i) ? it.kcal : 0), 0);
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: paper.body,
          paddingTop: insets.top + 64,
        }}
      >
        <ScrollView
          contentContainerStyle={{
            padding: space.l,
            gap: space.s,
            paddingBottom: 140,
          }}
        >
          <Text style={{ fontFamily: font.title, fontSize: 24, color: paper.ink }}>{mealLabel(p.meal)}</Text>
          <Text style={type.small}>{result.items.length ? 'AI estimate: tap to leave a food out. You can edit portions after logging.' : 'No food found in the photo.'}</Text>
          {result.items.map((it, i) => {
            const on = picked.has(i);
            return (
              <Pressable
                key={i}
                onPress={() => {
                  const next = new Set(picked);
                  if (on) next.delete(i);
                  else next.add(i);
                  setPicked(next);
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={{
                  ...keys.light,
                  borderRadius: radius.m,
                  padding: space.m,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.m,
                  opacity: on ? 1 : 0.5,
                }}
              >
                <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? orange.base : paper.faint} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.item}>{it.name}</Text>
                  <Text style={type.small}>
                    {fmtG(it.grams)} g · P {fmtG(it.protein)} · C {fmtG(it.carbs)} · F {fmtG(it.fat)}
                  </Text>
                </View>
                <Text
                  style={{
                    fontFamily: font.capsBold,
                    fontSize: 16,
                    color: paper.ink,
                  }}
                >
                  {Math.round(it.kcal)}
                </Text>
              </Pressable>
            );
          })}
          {result.note ? <Text style={{ ...type.small, marginTop: space.s }}>{result.note}</Text> : null}
        </ScrollView>
        <View
          style={{
            position: 'absolute',
            left: space.l,
            right: space.l,
            bottom: insets.bottom + space.l,
            flexDirection: 'row',
            gap: space.s,
          }}
        >
          <Pressable
            onPress={() => setResult(null)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              ...keys.light,
              flex: 1,
              height: 54,
              borderRadius: radius.m,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ translateY: pressed ? 2 : 0 }],
            })}
          >
            <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Retake</Text>
          </Pressable>
          <Pressable
            onPress={log}
            disabled={!picked.size}
            accessibilityRole="button"
            style={({ pressed }) => ({
              ...keys.orange,
              flex: 2,
              height: 54,
              borderRadius: radius.m,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: picked.size ? 1 : 0.5,
              transform: [{ translateY: pressed ? 2 : 0 }],
            })}
          >
            <Text
              style={{
                fontFamily: font.title,
                fontSize: 16,
                color: keyText.orange.title,
              }}
            >
              Log {picked.size} · {Math.round(total)} kcal
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <cam.CameraView ref={camera} style={{ flex: 1 }} facing="back" />
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: insets.bottom + space.xl,
          alignItems: 'center',
          gap: space.m,
        }}
      >
        <Text style={{ ...type.caps, color: cameraLook.text }}>{busy ? 'Estimating…' : key === null ? 'Add your API key to start' : `Photograph your ${mealLabel(p.meal).toLowerCase()}`}</Text>
        <Pressable
          onPress={shoot}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Take photo and estimate"
          style={({ pressed }) => ({
            width: 78,
            height: 78,
            borderRadius: 39,
            borderWidth: 4,
            borderColor: cameraLook.text,
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ scale: pressed ? 0.94 : 1 }],
          })}
        >
          {busy ? (
            <ActivityIndicator color={cameraLook.text} />
          ) : (
            <View
              style={{
                width: 62,
                height: 62,
                borderRadius: 31,
                backgroundColor: orange.base,
              }}
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}
