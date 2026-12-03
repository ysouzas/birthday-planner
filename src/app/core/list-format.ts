/** One formatter per locale and type: building an `Intl.ListFormat` is far slower than using one. */
const formats = new Map<string, Intl.ListFormat>();

/**
 * Items as a list in the device language ("A, B e C", "A, B and C"), never joined by hand. `locale` is
 * `I18n.locale()`; `disjunction` gives "A, B ou C".
 */
export function listText(locale: string, items: readonly string[], type: Intl.ListFormatType = 'conjunction'): string {
  const key = `${locale}:${type}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.ListFormat(locale, { type });
    formats.set(key, format);
  }
  return format.format(items);
}
