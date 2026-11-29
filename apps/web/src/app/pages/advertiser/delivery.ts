import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DeliveryView } from '../../ui/delivery-view';

/** One creator's delivery on a brand's campaign: watch the cut, approve it or ask once for a change. */
@Component({
  selector: 'app-brand-delivery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DeliveryView],
  template: `<ui-delivery-view side="brand" [accountId]="advertiserId()" [campaignId]="campaignId()" [bidId]="bidId()" />`,
})
export class BrandDeliveryPage {
  readonly advertiserId = input.required<string>();
  readonly campaignId = input.required<string>();
  readonly bidId = input.required<string>();
}
