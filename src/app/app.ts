import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

interface NavTab {
  label: string;
  /** SVG path data, drawn with currentColor. */
  icon: string;
}

interface Step {
  label: string;
  done: boolean;
}

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly tabs: readonly NavTab[] = [
    {
      label: 'Convidados',
      icon: 'M9 11.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4M3 20v-1a5 5 0 0 1 10 0v1M16 5a3.2 3.2 0 0 1 0 6M21 20v-1a5 5 0 0 0-4-4.9',
    },
    { label: 'Orçamentos', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' },
    { label: 'Tarefas', icon: 'M4 6l2 2 3-3M4 14l2 2 3-3M13 7h7M13 15h7' },
    { label: 'Mesas', icon: 'M3 10h18M6 10v9M18 10v9M5 6h14' },
    { label: 'Mais', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
  ];

  protected readonly steps: readonly Step[] = [
    { label: 'Infraestrutura no Azure', done: true },
    { label: 'App publicado', done: true },
    { label: 'Regras de convidados e orçamentos', done: false },
    { label: 'API e acesso por aparelho', done: false },
    { label: 'Convidados', done: false },
    { label: 'Orçamentos', done: false },
    { label: 'Tarefas e mesas', done: false },
    { label: 'Offline e sincronização', done: false },
  ];

  protected readonly doneCount = this.steps.filter(s => s.done).length;
}
