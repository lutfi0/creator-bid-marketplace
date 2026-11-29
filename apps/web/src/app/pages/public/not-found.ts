import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="page">
      <div class="card empty">
        <h1>This page does not exist</h1>
        <p>The link may be old, or the address was mistyped.</p>
        <a class="btn" routerLink="/" style="margin-top: 16px">Go to the start page</a>
      </div>
    </div>
  `,
})
export class NotFoundPage {}
