import { TestBed } from '@angular/core/testing';

import { deviceLang, I18n, interpolate } from '@core/i18n';

import { useDeviceLanguage } from '../helpers/language';

const TEXT = { hello: { pt: 'Olá, {name}', en: 'Hello, {name}' } };

describe('interpolate', () => {
  it('fills known placeholders and keeps unknown ones', () => {
    expect(interpolate('{a} e {b}', { a: 1 })).toBe('1 e {b}');
    expect(interpolate('sem params')).toBe('sem params');
  });
});

describe('deviceLang', () => {
  it('is pt for any Portuguese variant and en for anything else', () => {
    expect(deviceLang('pt-PT')).toBe('pt');
    expect(deviceLang('pt-BR')).toBe('pt');
    expect(deviceLang('en-US')).toBe('en');
    expect(deviceLang('es-ES')).toBe('en');
  });
});

describe('I18n', () => {
  it('follows the device language and sets <html lang>', () => {
    useDeviceLanguage('pt-PT');
    const t = TestBed.inject(I18n).for(TEXT);
    expect(t('hello', { name: 'Ana' })).toBe('Olá, Ana');
    expect(document.documentElement.lang).toBe('pt-BR');
  });

  it('switches when the device language changes', () => {
    useDeviceLanguage('pt-BR');
    const i18n = TestBed.inject(I18n);
    useDeviceLanguage('en-US');
    window.dispatchEvent(new Event('languagechange'));
    expect(i18n.lang()).toBe('en');
    expect(i18n.locale()).toBe('en-GB');
    expect(document.documentElement.lang).toBe('en');
  });
});
