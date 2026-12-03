import { Component, inject } from '@angular/core';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';

import { PROGRESS_TEXT } from './progress.i18n';

interface Step {
  label: keyof typeof PROGRESS_TEXT;
  done: boolean;
}

/** Temporary home page: shows which parts of the app are already built. */
@Component({
  selector: 'app-progress',
  imports: [PageHeadingDirective],
  templateUrl: './progress.html',
})
export class Progress {
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(PROGRESS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  protected readonly boxClass = 'flex size-[22px] flex-none items-center justify-center rounded-md border-[1.5px]';

  protected readonly steps: readonly Step[] = [
    { label: 'stepInfra', done: true },
    { label: 'stepDeploy', done: true },
    { label: 'stepI18n', done: true },
    { label: 'stepAuth', done: true },
    { label: 'stepRules', done: true },
    { label: 'stepGuests', done: true },
    { label: 'stepBudgets', done: true },
    { label: 'stepTasksTables', done: true },
    { label: 'stepOffline', done: true },
    { label: 'stepData', done: true },
    { label: 'stepAffinity', done: true },
  ];

  protected readonly doneCount = this.steps.filter(step => step.done).length;
  protected readonly allDone = this.doneCount === this.steps.length;
}
