import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, KeyboardEvent, Platform } from 'react-native';
import { keyboardOverlap } from '../layout';

/**
 * How many points the keyboard covers at the bottom of the window, from
 * the keyboard's own frame events (the will-change-frame event on iOS also
 * covers the new keyboard and its size changes). 0 when it is down.
 */
export function useKeyboardOverlap(): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const measure = (e: KeyboardEvent) =>
      setOverlap(keyboardOverlap({ windowHeight: Dimensions.get('window').height, screenY: e.endCoordinates.screenY, height: e.endCoordinates.height }));
    const hide = () => setOverlap(0);
    const subs =
      Platform.OS === 'ios'
        ? [Keyboard.addListener('keyboardWillChangeFrame', measure), Keyboard.addListener('keyboardWillShow', measure), Keyboard.addListener('keyboardWillHide', hide)]
        : [Keyboard.addListener('keyboardDidShow', measure), Keyboard.addListener('keyboardDidHide', hide)];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return overlap;
}
