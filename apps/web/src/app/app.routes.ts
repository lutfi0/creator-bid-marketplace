import type { Routes } from '@angular/router';
import { actingAs } from './core/guard';

const t = (title: string): string => `${title} · BidBrief`;

export const routes: Routes = [
  { path: '', title: 'BidBrief', loadComponent: () => import('./pages/public/landing').then((m) => m.LandingPage) },
  { path: 'start', title: t('Who are you acting as?'), loadComponent: () => import('./pages/public/choose').then((m) => m.ChoosePage) },
  { path: 'join/creator', title: t('New creator profile'), loadComponent: () => import('./pages/public/join').then((m) => m.JoinPage), data: { role: 'creator' } },
  { path: 'join/brand', title: t('New brand'), loadComponent: () => import('./pages/public/join').then((m) => m.JoinPage), data: { role: 'advertiser' } },
  {
    path: 'creator/:creatorId',
    canActivate: [actingAs],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      { path: 'home', title: t('Home'), loadComponent: () => import('./pages/creator/home').then((m) => m.CreatorHomePage) },
      { path: 'discover', title: t('Discover'), loadComponent: () => import('./pages/creator/discover').then((m) => m.DiscoverPage) },
      { path: 'discover/:campaignId', title: t('Campaign'), loadComponent: () => import('./pages/creator/campaign').then((m) => m.CreatorCampaignPage) },
      {
        path: 'discover/:campaignId/delivery',
        title: t('Delivery'),
        loadComponent: () => import('./pages/creator/delivery').then((m) => m.CreatorDeliveryPage), canDeactivate: [(page: { canLeave(): boolean }) => page.canLeave()],
      },
      { path: 'brands/:brandId', title: t('Brand'), loadComponent: () => import('./pages/creator/brand').then((m) => m.BrandPage) },
      { path: 'offers', title: t('My offers'), loadComponent: () => import('./pages/creator/offers').then((m) => m.OffersPage) },
      {
        path: 'offers/direct',
        title: t('Direct offers'),
        loadComponent: () => import('./pages/creator/offers').then((m) => m.OffersPage),
        data: { initialTab: 'direct' },
      },
      { path: 'earnings', title: t('Earnings'), loadComponent: () => import('./pages/creator/earnings').then((m) => m.EarningsPage) },
      { path: 'profile', title: t('Profile'), loadComponent: () => import('./pages/creator/profile').then((m) => m.ProfilePage) },
      { path: '**', title: t('Page not found'), loadComponent: () => import('./pages/public/not-found').then((m) => m.NotFoundPage) },
    ],
  },
  {
    path: 'advertiser/:advertiserId',
    canActivate: [actingAs],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      { path: 'home', title: t('Home'), loadComponent: () => import('./pages/advertiser/home').then((m) => m.AdvertiserHomePage) },
      { path: 'campaigns', title: t('Campaigns'), loadComponent: () => import('./pages/advertiser/campaign-list').then((m) => m.CampaignListPage) },
      { path: 'new-campaign', title: t('New campaign'), loadComponent: () => import('./pages/advertiser/new-campaign').then((m) => m.NewCampaignPage) },
      { path: 'campaigns/:campaignId/pay', title: t('Payment'), loadComponent: () => import('./pages/advertiser/checkout').then((m) => m.CheckoutPage) },
      { path: 'campaigns/:campaignId', title: t('Campaign'), loadComponent: () => import('./pages/advertiser/campaign-detail').then((m) => m.CampaignDetailPage) },
      {
        path: 'campaigns/:campaignId/deliveries/:bidId',
        title: t('Delivery'),
        loadComponent: () => import('./pages/advertiser/delivery').then((m) => m.BrandDeliveryPage),
      },
      { path: 'creators', title: t('Creators'), loadComponent: () => import('./pages/advertiser/creators').then((m) => m.CreatorsPage) },
      { path: 'profile', title: t('Brand profile'), loadComponent: () => import('./pages/advertiser/profile').then((m) => m.BrandProfilePage) },
      { path: 'direct', title: t('Direct offers'), loadComponent: () => import('./pages/advertiser/direct-offers').then((m) => m.DirectOffersPage) },
      {
        path: 'direct/new/:creatorId',
        title: t('New direct offer'),
        loadComponent: () => import('./pages/advertiser/direct-new').then((m) => m.DirectNewPage),
      },
      { path: 'watchlist', title: t('Watchlist'), loadComponent: () => import('./pages/advertiser/watchlist').then((m) => m.WatchlistPage) },
      {
        path: 'watchlist/reports',
        title: t('Reports'),
        loadComponent: () => import('./pages/advertiser/watchlist').then((m) => m.WatchlistPage),
        data: { initialTab: 'reports' },
      },
      { path: 'brio', title: t('Brio'), loadComponent: () => import('./pages/advertiser/brio').then((m) => m.BrioPage) },
      {
        path: 'creators/:profileId',
        title: t('Creator'),
        loadComponent: () => import('./pages/advertiser/creator-profile').then((m) => m.CreatorProfilePage),
      },
      { path: '**', title: t('Page not found'), loadComponent: () => import('./pages/public/not-found').then((m) => m.NotFoundPage) },
    ],
  },
  { path: '**', title: t('Page not found'), loadComponent: () => import('./pages/public/not-found').then((m) => m.NotFoundPage) },
];
