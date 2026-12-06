import { ActionSheetIOS } from 'react-native';
import { fmtDuration, type SetType } from '@/lib/lifting';

export const REST_CHOICES = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
export const SET_TYPES: { type: SetType; label: string }[] = [
  { type: 'normal', label: 'Normal set' },
  { type: 'warmup', label: 'Warm-up (W)' },
  { type: 'drop', label: 'Drop set (D)' },
  { type: 'failure', label: 'Failure (F)' },
];
export function pickType(onPick: (t: SetType) => void) {
  ActionSheetIOS.showActionSheetWithOptions({ title: 'Set type', options: [...SET_TYPES.map((s) => s.label), 'Cancel'], cancelButtonIndex: SET_TYPES.length }, (i) => {
    if (i < SET_TYPES.length) onPick(SET_TYPES[i].type);
  });
}

export function pickRest(current: number, onPick: (sec: number) => void) {
  ActionSheetIOS.showActionSheetWithOptions(
    { title: `Rest time (now ${fmtDuration(current)})`, options: [...REST_CHOICES.map((s) => (s ? fmtDuration(s) : 'Off')), 'Cancel'], cancelButtonIndex: REST_CHOICES.length },
    (i) => {
      if (i < REST_CHOICES.length) onPick(REST_CHOICES[i]);
    },
  );
}
