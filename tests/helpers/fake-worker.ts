import { layoutBoxes } from '@pages/affinity/affinity-layout';

import type { LayoutAnswer, LayoutJob } from '@pages/affinity/layout-runner';

/** Stands in for the browser's Worker: answers like `affinity-layout.worker.ts`, one task later. */
export class FakeWorker extends EventTarget {
  static last: FakeWorker | null = null;
  readonly jobs: LayoutJob[] = [];
  terminated = false;
  failing = false;

  constructor(
    readonly url: URL,
    readonly options: WorkerOptions
  ) {
    super();
    FakeWorker.last = this;
  }

  postMessage(job: LayoutJob): void {
    this.jobs.push(job);
    setTimeout(() => {
      if (this.failing) {
        this.dispatchEvent(new Event('error'));
        return;
      }
      const answer: LayoutAnswer = { id: job.id, layout: layoutBoxes(job.boxes, job.links, job.width) };
      this.dispatchEvent(new MessageEvent('message', { data: answer }));
    }, 0);
  }

  terminate(): void {
    this.terminated = true;
  }
}
