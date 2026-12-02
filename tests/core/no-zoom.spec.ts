import { disablePinchZoom } from '@core/no-zoom';

describe('disablePinchZoom', () => {
  const fire = (type: string, touches?: number): Event => {
    const event = new Event(type, { cancelable: true });
    if (touches !== undefined) {
      Object.defineProperty(event, 'touches', { value: { length: touches } });
    }
    document.dispatchEvent(event);
    return event;
  };

  it('cancels the iOS pinch gesture and two-finger moves, not one-finger scrolling', () => {
    const restore = disablePinchZoom();
    expect(fire('gesturestart').defaultPrevented).toBe(true);
    expect(fire('gesturechange').defaultPrevented).toBe(true);
    expect(fire('touchmove', 2).defaultPrevented).toBe(true);
    expect(fire('touchmove', 1).defaultPrevented).toBe(false);
    restore();
    expect(fire('gesturestart').defaultPrevented).toBe(false);
    expect(fire('touchmove', 2).defaultPrevented).toBe(false);
  });
});
