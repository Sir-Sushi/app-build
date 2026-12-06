import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodByBarcode } from '@/food';
import { camera, font, keys, paper, radius, space } from '@/lib/theme';

// shortcut: guarded require so this JS still runs on a dev build made before expo-camera was added; drop the guard once the new build is installed.
let Camera: typeof import('expo-camera') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Camera = require('expo-camera');
} catch {}

/** Full-screen barcode scanner: a hit opens the portion screen; an unknown code offers to create the food. */
export default function FoodScan() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: camera.ground }}>
      {Camera ? <Scanner cam={Camera} /> : <Message text="Barcode scanning needs the new app build (with the camera). Install it from GitHub Actions, then try again." />}
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Close scanner"
        style={({ pressed }) => ({ ...keys.light, position: 'absolute', top: insets.top + space.s, left: space.l, borderRadius: radius.m, paddingHorizontal: space.l, height: 44, justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
      >
        <Text style={{ fontFamily: font.title, fontSize: 16, color: paper.ink }}>Close</Text>
      </Pressable>
    </View>
  );
}

function Scanner({ cam }: { cam: typeof import('expo-camera') }) {
  const db = useSQLiteContext();
  const p = useLocalSearchParams<{ date?: string; meal?: string }>();
  const [permission, request] = cam.useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false); // the camera reports the same code many times a second

  if (!permission) return null;
  if (!permission.granted)
    return (
      <Message text="AIO Planner needs the camera to read barcodes.">
        <Pressable onPress={request} accessibilityRole="button" style={{ ...keys.orange, borderRadius: radius.m, paddingHorizontal: space.xl, height: 48, justifyContent: 'center' }}>
          <Text style={{ fontFamily: font.title, fontSize: 16, color: camera.text }}>Allow camera</Text>
        </Pressable>
      </Message>
    );

  const onCode = async (code: string) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const again = () => {
      locked.current = false;
      setBusy(false);
    };
    try {
      const food = await foodByBarcode(db, code);
      if (food) return router.replace({ pathname: '/food-portion', params: { foodId: food.id, date: p.date, meal: p.meal } });
      Alert.alert('Not in Open Food Facts', `Barcode ${code} has no nutrition values there yet. Create it from the label?`, [
        { text: 'Scan again', style: 'cancel', onPress: again },
        { text: 'Create food', onPress: () => router.replace({ pathname: '/food-edit', params: { mode: 'food', barcode: code, date: p.date, meal: p.meal } }) },
      ]);
    } catch {
      Alert.alert('No connection', 'Open Food Facts is not reachable right now. Search for the food or try again later.', [{ text: 'OK', onPress: again }]);
    }
  };

  return (
    <>
      <cam.CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={busy ? undefined : (r) => onCode(r.data)}
      />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 260, height: 150, borderRadius: radius.l, borderWidth: 2, borderColor: camera.text }} />
        <Text style={{ fontFamily: font.caps, fontSize: 12, letterSpacing: 1.5, color: camera.text, marginTop: space.l, textTransform: 'uppercase' }}>{busy ? 'Looking it up…' : 'Point at the barcode'}</Text>
        {busy ? <ActivityIndicator color={camera.text} style={{ marginTop: space.m }} /> : null}
      </View>
    </>
  );
}

function Message({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.l }}>
      <Text style={{ fontFamily: font.medium, fontSize: 16, color: camera.text, textAlign: 'center' }}>{text}</Text>
      {children}
    </View>
  );
}
