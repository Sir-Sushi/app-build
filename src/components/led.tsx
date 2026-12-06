import { View } from 'react-native';
import { orange } from '@/lib/theme';

/** A small indicator light; lit = something is live (happening now, still open). */
export function Led({ on, off = '#BDBAB3', size = 7 }: { on: boolean; off?: string; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: on ? orange.base : off,
        boxShadow: on ? `0 0 8px ${orange.base}` : undefined,
      }}
    />
  );
}
