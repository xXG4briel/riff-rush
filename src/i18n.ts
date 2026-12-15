// Interface language. Each text is written in place with both versions, `tr('Play', 'Jogar')`,
// so a screen reads naturally in the code and a missing translation is a type error.
// Screens are rebuilt when they open, so changing the language takes effect on the next screen.

export const LANGUAGES = ['en', 'pt-BR'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', 'pt-BR': 'Português' };

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

/** The browser's language, when it is one the game speaks. */
export function browserLanguage(): Language {
  const preferred = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  return preferred.some((l) => l?.toLowerCase().startsWith('pt')) ? 'pt-BR' : 'en';
}

let current: Language = 'en';

export function language(): Language {
  return current;
}

export function setLanguage(next: Language): void {
  current = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

/** The text in the current language: English first, then Brazilian Portuguese. */
export function tr(en: string, pt: string): string {
  return current === 'pt-BR' ? pt : en;
}

/** Difficulty names as shown on screen; charts and settings keep the English ids. */
export function difficultyName(difficulty: 'Easy' | 'Medium' | 'Hard' | 'Expert'): string {
  switch (difficulty) {
    case 'Easy':
      return tr('Easy', 'Fácil');
    case 'Medium':
      return tr('Medium', 'Médio');
    case 'Hard':
      return tr('Hard', 'Difícil');
    case 'Expert':
      return 'Expert';
  }
}
