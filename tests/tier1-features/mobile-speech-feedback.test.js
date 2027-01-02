import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Speech from 'expo-speech';
import { getTtsLocaleForLanguage, speakText } from '../../mobile/src/services/permissions.js';

describe('Mobile speech language fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Speech.isSpeakingAsync.mockResolvedValue(false);
  });

  it('keeps English and Hindi voices and falls back to Hindi for unsupported languages', () => {
    expect(getTtsLocaleForLanguage('en')).toBe('en-IN');
    expect(getTtsLocaleForLanguage('hi')).toBe('hi-IN');
    expect(getTtsLocaleForLanguage('sat')).toBe('hi-IN');
    expect(getTtsLocaleForLanguage('ho')).toBe('hi-IN');
    expect(getTtsLocaleForLanguage('unr')).toBe('hi-IN');
  });

  it('uses the default Hindi voice for unsupported languages and transliterates Ol Chiki', async () => {
    await speakText('ᱨᱟᱵᱤ', 'sat');

    expect(Speech.speak).toHaveBeenCalledWith(
      expect.not.stringMatching(/[\u1C50-\u1C7F]/u),
      expect.objectContaining({
        language: 'hi-IN',
        pitch: 1,
        rate: 0.94
      })
    );
    expect(Speech.getAvailableVoicesAsync).not.toHaveBeenCalled();
  });
});
