import Sanscript from '@indic-transliteration/sanscript';

const LANGUAGE_SCHEMES = {
  hi: 'devanagari',
  sat: 'ol_chiki',
  ho: 'devanagari',
  unr: 'devanagari'
};

const SCRIPT_RANGES = [
  { scheme: 'devanagari', pattern: /[\u0900-\u097f]/u },
  { scheme: 'ol_chiki', pattern: /[\u1c50-\u1c7f]/u },
  { scheme: 'warang_citi', pattern: /[\u118a0-\u118ff]/u }
];

function languageScheme(language) {
  const baseLanguage = String(language || 'hi').toLowerCase().split(/[-_]/)[0];
  return LANGUAGE_SCHEMES[baseLanguage] || null;
}

function sourceScheme(value) {
  return SCRIPT_RANGES.find(({ pattern }) => pattern.test(value))?.scheme || 'itrans';
}

function transliterateLatinSegments(value, targetScheme) {
  return value.replace(/[A-Za-z]+(?:['’.-][A-Za-z]+)*/g, (word) =>
    Sanscript.t(word.toLowerCase(), 'itrans', targetScheme, { syncope: true })
  );
}

export function localizeText(value, language) {
  const text = String(value ?? '');
  if (!text) return text;

  const targetScheme = languageScheme(language);
  const detectedScheme = sourceScheme(text);
  if (!targetScheme) {
    return detectedScheme === 'itrans'
      ? text
      : Sanscript.t(text, detectedScheme, 'iast', { syncope: true });
  }

  if (detectedScheme !== 'itrans' && detectedScheme !== targetScheme) {
    return transliterateLatinSegments(
      Sanscript.t(text, detectedScheme, targetScheme, { syncope: true }),
      targetScheme
    );
  }

  return transliterateLatinSegments(text, targetScheme);
}

export function transliterateInput(value, language) {
  const text = String(value ?? '');
  const targetScheme = languageScheme(language);
  if (!targetScheme || !text) return text;

  const detectedScheme = sourceScheme(text);
  if (detectedScheme !== 'itrans' && detectedScheme !== targetScheme) {
    return transliterateLatinSegments(
      Sanscript.t(text, detectedScheme, targetScheme, { syncope: true }),
      targetScheme
    );
  }

  return transliterateLatinSegments(text, targetScheme);
}
