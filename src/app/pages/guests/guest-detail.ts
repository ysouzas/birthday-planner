import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { I18n } from '@core/i18n';
import { Store } from '@core/store';

import { GuestPanel } from './guest-panel';
import { GUESTS_TEXT } from './guests.i18n';

/** `/convidados/:id`: one guest on its own screen (phone), with a way back to the list. */
@Component({
  selector: 'app-guest-detail',
  imports: [GuestPanel, RouterLink],
  templateUrl: './guest-detail.html',
  host: { class: 'flex w-full flex-col gap-3 lg:max-w-xl' },
})
export class GuestDetail {
  private readonly store = inject(Store);
  private readonly router = inject(Router);
  protected readonly t = inject(I18n).for(GUESTS_TEXT);
  protected readonly guestId = toSignal(inject(ActivatedRoute).paramMap.pipe(map(params => params.get('id') ?? '')), {
    initialValue: '',
  });
  protected readonly loading = computed(() => !this.store.loaded());

  protected backToList(): void {
    void this.router.navigateByUrl('/convidados');
  }
}
