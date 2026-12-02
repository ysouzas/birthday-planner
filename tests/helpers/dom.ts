/** Text as a person reads it: one space between elements (textContent glues adjacent elements together). */
export function textOf(el: Element | null | undefined): string {
  if (!el) {
    return '';
  }
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    parts.push(node.textContent ?? '');
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
