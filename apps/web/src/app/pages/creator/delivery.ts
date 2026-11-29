import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';
import { DeliveryView } from '../../ui/delivery-view';

/** A creator's delivery on one campaign: upload, wait for the review, post, get paid. */
@Component({
  selector: 'app-creator-delivery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DeliveryView],
  template: `<ui-delivery-view side="creator" [accountId]="creatorId()" [campaignId]="campaignId()" />`,
})
export class CreatorDeliveryPage {
  readonly creatorId = input.required<string>();
  readonly campaignId = input.required<string>();
  private readonly view = viewChild(DeliveryView);

  canLeave(): boolean {
    return this.view()?.confirmLeave() ?? true;
  }
}
