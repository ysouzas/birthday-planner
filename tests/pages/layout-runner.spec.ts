import { layoutBoxes } from '@pages/affinity/affinity-layout';
import { createLayoutRunner } from '@pages/affinity/layout-runner';

import { FakeWorker } from '../helpers/fake-worker';

import type { LayoutRequest } from '@pages/affinity/layout-runner';

const REQUEST: LayoutRequest = {
  boxes: [
    { id: 'f1', width: 180, height: 100 },
    { id: 'f2', width: 180, height: 100 },
  ],
  links: [{ from: 'f1', to: 'f2', weight: 1 }],
  width: 600,
};

describe('createLayoutRunner', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.last = null;
  });

  it('lays out in place where there is no Worker (tests, old browsers)', async () => {
    const runner = createLayoutRunner();
    expect(runner.inWorker).toBe(false);
    await expect(runner.run(REQUEST)).resolves.toEqual(layoutBoxes(REQUEST.boxes, REQUEST.links, REQUEST.width));
  });

  it('starts a module worker and gets the same layout from it', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const runner = createLayoutRunner();
    expect(runner.inWorker).toBe(true);
    expect(FakeWorker.last?.options).toEqual({ type: 'module' });
    await expect(runner.run(REQUEST)).resolves.toEqual(layoutBoxes(REQUEST.boxes, REQUEST.links, REQUEST.width));
    expect(FakeWorker.last?.jobs.map(job => job.id)).toEqual([0]);
    runner.dispose();
    expect(FakeWorker.last?.terminated).toBe(true);
  });

  it('a replaced request is not waited for', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const runner = createLayoutRunner();
    const abort = new AbortController();
    let settled = false;
    void runner.run(REQUEST, abort.signal).then(() => (settled = true));
    abort.abort();
    await runner.run({ ...REQUEST, width: 400 });
    expect(settled).toBe(false);
  });

  it('a worker that cannot start or fails falls back to the main thread', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new TypeError('refused');
        }
      }
    );
    expect(createLayoutRunner().inWorker).toBe(false);

    vi.stubGlobal('Worker', FakeWorker);
    const runner = createLayoutRunner();
    if (FakeWorker.last) {
      FakeWorker.last.failing = true;
    }
    await expect(runner.run(REQUEST)).resolves.toEqual(layoutBoxes(REQUEST.boxes, REQUEST.links, REQUEST.width));
    expect(runner.inWorker).toBe(false);
  });
});
