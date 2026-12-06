import { createContext, use } from 'react';
import type { SharedValue } from 'react-native-reanimated';

/** Shared by the day's ScrollView and its timeline blocks; all UI-thread values, so dragging never re-renders. */
export type TimelineDrag = {
  lock: SharedValue<number>; // 1 while a block is dragged: the ScrollView stops scrolling by touch
  autoSpeed: SharedValue<number>; // px per frame the ScrollView auto-scrolls (finger near an edge)
  scrollDelta: SharedValue<number>; // how far it auto-scrolled during this drag; the block moves along
};

export const DragLockContext = createContext<TimelineDrag | null>(null);
export const useDragLock = () => use(DragLockContext);
