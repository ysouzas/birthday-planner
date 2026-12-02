/**
 * Pinch zoom is off (the owner's choice, as in price-tracker): the viewport meta (`maximum-scale=1,
 * user-scalable=no`) stops it on Android, but iOS Safari ignores that meta, also in the installed app, so the pinch
 * itself is cancelled here: its own `gesturestart` / `gesturechange` events, and any touch move with two fingers or
 * more. One-finger scrolling and taps are untouched; double-tap zoom is already off (`touch-action: manipulation`,
 * styles.css). Returns a function that puts zoom back (tests).
 */
export function disablePinchZoom(target: Document = document): () => void {
  const cancel = (event: Event): void => event.preventDefault();
  const twoFingers = (event: TouchEvent): void => {
    if (event.touches.length > 1) {
      event.preventDefault();
    }
  };
  // Not passive: a passive listener may not cancel the gesture.
  const options: AddEventListenerOptions = { passive: false };
  target.addEventListener('gesturestart', cancel, options);
  target.addEventListener('gesturechange', cancel, options);
  target.addEventListener('touchmove', twoFingers, options);
  return () => {
    target.removeEventListener('gesturestart', cancel, options);
    target.removeEventListener('gesturechange', cancel, options);
    target.removeEventListener('touchmove', twoFingers, options);
  };
}
