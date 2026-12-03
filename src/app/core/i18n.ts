import { computed, DestroyRef, inject, Service, signal } from '@angular/core';

export type Lang = 'pt' | 'en';

/** Every message in every language, side by side, so a missing translation does not compile. */
export type Messages = Record<string, Record<Lang, string>>;
export type Params = Record<string, string | number>;
/** Bound lookup for one message table: `t('key', { n: 3 })`. */
export type Translate<M extends Messages> = (key: keyof M & string, params?: Params) => string;

/** Replaces `{name}` placeholders; unknown ones are left as they are. */
export function interpolate(text: string, params?: Params): string {
  return params
    ? text.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match))
    : text;
}

/** Device language: Portuguese for any `pt*`, English for everything else. */
export const deviceLang = (language = navigator.language): Lang =>
  language.toLowerCase().startsWith('pt') ? 'pt' : 'en';

/**
 * Runtime UI language (PT-BR / EN). Always the device language, also when it changes while the app is open:
 * there is no in-app switch. Lookups read the `lang` signal, so templates re-render on any change.
 */
@Service()
export class I18n {
  private readonly current = signal<Lang>(deviceLang());
  readonly lang = this.current.asReadonly();
  /** BCP 47 locale for Intl number and date formatting. */
  readonly locale = computed(() => (this.current() === 'pt' ? 'pt-BR' : 'en-GB'));

  constructor() {
    this.apply(this.current());
    const follow = (): void => this.apply(deviceLang());
    const listening = new AbortController();
    window.addEventListener('languagechange', follow, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => listening.abort());
  }

  /** Binds a message table to the current language. */
  for<M extends Messages>(messages: M): Translate<M> {
    return (key, params) => interpolate(messages[key][this.current()], params);
  }

  private apply(lang: Lang): void {
    this.current.set(lang);
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
  }
}
