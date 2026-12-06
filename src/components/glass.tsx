import { View, type ViewProps } from 'react-native';

// Real iOS 26 Liquid Glass when the native module is in this build; a frosted panel otherwise.
// shortcut: guarded require so the JS still runs on an older dev build without expo-glass-effect; drop the guard after everyone has the new build.
let NativeGlass: React.ComponentType<ViewProps & { glassEffectStyle?: 'regular' | 'clear'; isInteractive?: boolean }> | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const m = require('expo-glass-effect');
  if (m.isLiquidGlassAvailable()) NativeGlass = m.GlassView;
} catch {}

export function Glass({ style, children, interactive, ...rest }: ViewProps & { interactive?: boolean }) {
  if (NativeGlass)
    return (
      <NativeGlass glassEffectStyle="regular" isInteractive={interactive} style={style} {...rest}>
        {children}
      </NativeGlass>
    );
  return (
    <View
      style={[
        {
          backgroundColor: 'rgba(255,255,255,0.62)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.95)',
          boxShadow: `inset 0 1px 0 #FFFFFF, 0 10px 22px rgba(40,30,20,0.12), 0 2px 4px rgba(40,30,20,0.08)`,
        },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}
