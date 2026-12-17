// The bar across the top of every menu: the language and the dark/light switch.
// Hidden while a song plays.
import { LANGUAGE_NAMES, LANGUAGES, language, tr } from '../i18n';
import { button, h } from './dom';
import type { AppContext } from './screen';

/** Short labels for the language switch; the full name is the tooltip. */
const SHORT: Record<(typeof LANGUAGES)[number], string> = { en: 'EN', 'pt-BR': 'PT' };

export interface Header {
  element: HTMLElement;
  /** Rebuilds the texts, after a language change. */
  refresh(): void;
}

export function header(app: AppContext): Header {
  const element = h('header', { className: 'top-bar' });

  function languageSwitch(): HTMLElement {
    const group = h(
      'div',
      { className: 'switch language', role: 'group' },
      ...LANGUAGES.map((option) => {
        const b = button(SHORT[option], () => {
          if (option !== language()) app.setLanguage(option);
        });
        b.lang = option;
        b.title = LANGUAGE_NAMES[option];
        b.setAttribute('aria-label', LANGUAGE_NAMES[option]);
        b.setAttribute('aria-pressed', String(option === language()));
        return b;
      }),
    );
    group.setAttribute('aria-label', tr('Language', 'Idioma'));
    return group;
  }

  function themeSwitch(): HTMLElement {
    const dark = app.settings.theme === 'dark';
    const label = dark ? tr('Switch to light theme', 'Mudar para o tema claro') : tr('Switch to dark theme', 'Mudar para o tema escuro');
    const b = button(dark ? '☾' : '☀', () => {
      app.setTheme(dark ? 'light' : 'dark');
      refresh();
    }, 'theme-switch');
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  }

  function refresh(): void {
    element.replaceChildren(
      h('div', { className: 'top-left' }),
      h('div', { className: 'top-right' }, languageSwitch(), themeSwitch()),
    );
  }

  refresh();
  return { element, refresh };
}
