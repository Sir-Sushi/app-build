import { Image, Text, View } from 'react-native';
import { EXERCISE_THUMBS } from '@/data/exercise-thumbs';
import { IMAGE_BASE, parseList } from '@/gym';
import { font, paper } from '@/lib/theme';

/** Bundled 3D render (OpenLift) if there is one, else the dataset photo, else initials. */
export function exerciseImage(id: string, images: string) {
  if (EXERCISE_THUMBS[id]) return EXERCISE_THUMBS[id];
  const photo = parseList(images)[0];
  return photo ? { uri: IMAGE_BASE + photo } : null;
}

/** Round exercise picture: the worked muscles in red on a grey figure, like the rest of the app's gym screens. */
export function ExerciseThumb({ id, images, name, size = 44 }: { id: string; images: string; name: string; size?: number }) {
  const src = exerciseImage(id, images);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: paper.hair, alignItems: 'center', justifyContent: 'center' }}
    >
      {src ? (
        <Image source={src} style={{ width: size, height: size }} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : (
        <Text style={{ fontFamily: font.capsBold, fontSize: size * 0.34, color: paper.mute }}>
          {name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase())
            .join('')}
        </Text>
      )}
    </View>
  );
}
