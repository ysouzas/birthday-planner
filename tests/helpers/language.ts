import { vi } from 'vitest';

/** Makes the device report `language` (navigator.language) for the rest of the spec. */
export function useDeviceLanguage(language: string): void {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
}
