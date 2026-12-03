import { layoutBoxes } from './affinity-layout';

import type { Layout, LayoutBox, LayoutLink } from './affinity-layout';

/** What the layout needs: only plain data crosses to the worker. */
export interface LayoutRequest {
  boxes: LayoutBox[];
  links: LayoutLink[];
  width: number;
}

/** One request to the worker, numbered so an answer finds its caller. */
export interface LayoutJob extends LayoutRequest {
  id: number;
}

export interface LayoutAnswer {
  id: number;
  layout: Layout;
}

/** Runs `layoutBoxes`: in a Web Worker where one can start, else on the main thread (tests, a refused worker). */
export interface LayoutRunner {
  /** True while the layout runs in a worker (the screen then waits for it, keeping the last drawing). */
  readonly inWorker: boolean;
  run(request: LayoutRequest, abort?: AbortSignal): Promise<Layout>;
  dispose(): void;
}

const inline = ({ boxes, links, width }: LayoutRequest): Layout => layoutBoxes(boxes, links, width);

/** The worker, or null where there is none or it cannot start (old browser, a CSP or Trusted Types refusal). */
function startWorker(): Worker | null {
  if (typeof Worker === 'undefined') {
    return null;
  }
  try {
    return new Worker(new URL('./affinity-layout.worker', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export function createLayoutRunner(): LayoutRunner {
  let worker = startWorker();
  let nextId = 0;
  const waiting = new Map<number, { request: LayoutRequest; resolve: (layout: Layout) => void }>();

  worker?.addEventListener('message', (event: MessageEvent<LayoutAnswer>) => {
    waiting.get(event.data.id)?.resolve(event.data.layout);
    waiting.delete(event.data.id);
  });
  // A worker that fails (script not served, an error inside) is dropped: what waits is laid out here instead.
  worker?.addEventListener('error', () => {
    worker?.terminate();
    worker = null;
    waiting.forEach(({ request, resolve }) => resolve(inline(request)));
    waiting.clear();
  });

  return {
    get inWorker() {
      return worker !== null;
    },
    run(request, abort) {
      if (!worker) {
        return Promise.resolve(inline(request));
      }
      const id = nextId++;
      const answer = new Promise<Layout>(resolve => waiting.set(id, { request, resolve }));
      // A newer request replaced this one: its answer is simply not waited for.
      abort?.addEventListener('abort', () => waiting.delete(id), { once: true });
      worker.postMessage({ id, ...request } satisfies LayoutJob);
      return answer;
    },
    dispose() {
      worker?.terminate();
      worker = null;
      waiting.clear();
    },
  };
}
