import { Asset } from 'expo-asset';
import { Directory, File } from 'expo-file-system';
import { EXERCISE_THUMBS } from '@/data/exercise-thumbs';

// expo-widgets' shared folder: the same App Group the widget extension reads (by its own Info.plist key, so it still
// matches after AltStore re-signs the app). Missing on builds without expo-widgets.
let shared: string | null = null;
try {
  shared = require('expo-widgets').widgetsDirectory ?? null; // eslint-disable-line @typescript-eslint/no-require-imports -- must not crash builds without the module
} catch {}

/**
 * The Live Activity runs in the widget extension, which can't see the app's files: copy an exercise's bundled picture
 * into the folder they share and return its file URI, or null without one.
 */
export async function islandThumb(id: string): Promise<string | null> {
  const thumb = EXERCISE_THUMBS[id];
  if (!thumb || !shared) return null; // shortcut: exercises with only a web photo keep the dumbbell; download those too if it matters
  const dest = new File(new Directory(shared), `thumb-${id}.jpg`);
  if (!dest.exists) {
    const asset = await Asset.fromModule(thumb).downloadAsync();
    new File(asset.localUri!).copy(dest);
  }
  return dest.uri;
}
