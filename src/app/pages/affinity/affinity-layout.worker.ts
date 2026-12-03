import { layoutBoxes } from './affinity-layout';

import type { LayoutJob, LayoutAnswer } from './layout-runner';

/**
 * The Affinity drawing's layout, off the main thread (web-platform motion-and-performance "INP"): for a party of 30
 * families it takes tens of milliseconds, more on a phone, which would delay the next paint after a tap. Pure: the
 * same boxes and lines give the same layout here as on the main thread.
 */
addEventListener('message', (event: MessageEvent<LayoutJob>) => {
  const { id, boxes, links, width } = event.data;
  const answer: LayoutAnswer = { id, layout: layoutBoxes(boxes, links, width) };
  postMessage(answer);
});
