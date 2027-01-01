import { describe, expect, it } from 'vitest';
import { localizeText, transliterateInput } from '../../mobile/src/services/textLocalization.js';

describe('mobile selected-language text transliteration', () => {
  it('keeps English names intact in English and renders them in the selected script', () => {
    expect(localizeText('Ravi 123', 'en')).toBe('Ravi 123');
    expect(localizeText('Ravi 123', 'hi')).toBe('रवि 123');
    expect(localizeText('Ravi 123', 'sat')).toMatch(/[\u1c50-\u1c7f]/u);
    expect(localizeText('रवि', 'en')).toMatch(/[a-z]/i);
  });

  it('transliterates CKYC free text while preserving numbers and punctuation', () => {
    expect(transliterateInput('Ravi, 123', 'hi')).toBe('रवि, 123');
    expect(transliterateInput('Ravi, 123', 'en')).toBe('Ravi, 123');
  });
});
