import { Routes } from '@angular/router';
import { authGuard, festivalGuard, guestGuard, staffGuard } from './core/guards';

export const routes: Routes = [
  { path: 'welcome', canActivate: [guestGuard], loadComponent: () => import('./pages/welcome.page').then((m) => m.WelcomePage) },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage) },
  { path: 'register', canActivate: [guestGuard], loadComponent: () => import('./pages/register.page').then((m) => m.RegisterPage) },
  { path: 'festivals', canActivate: [authGuard], loadComponent: () => import('./pages/festivals.page').then((m) => m.FestivalsPage) },
  {
    path: '',
    canActivate: [festivalGuard],
    loadComponent: () => import('./pages/tabs.page').then((m) => m.TabsPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      { path: 'home', loadComponent: () => import('./pages/home.page').then((m) => m.HomePage) },
      { path: 'map', loadComponent: () => import('./pages/map.page').then((m) => m.MapPage) },
      { path: 'tasks', canActivate: [staffGuard], loadComponent: () => import('./pages/tasks.page').then((m) => m.TasksPage) },
      { path: 'velo', loadComponent: () => import('./pages/velo.page').then((m) => m.VeloPage) },
      { path: 'inbox', loadComponent: () => import('./pages/inbox.page').then((m) => m.InboxPage) },
      { path: 'profile', loadComponent: () => import('./pages/profile.page').then((m) => m.ProfilePage) },
    ],
  },
  { path: 'report', canActivate: [festivalGuard], loadComponent: () => import('./pages/report.page').then((m) => m.ReportPage) },
  { path: 'reports/:id', canActivate: [festivalGuard], loadComponent: () => import('./pages/report-detail.page').then((m) => m.ReportDetailPage) },
  { path: 'ticket', canActivate: [festivalGuard], loadComponent: () => import('./pages/ticket.page').then((m) => m.TicketPage) },
  { path: 'help', canActivate: [festivalGuard], loadComponent: () => import('./pages/help.page').then((m) => m.HelpPage) },
  { path: 'lineup', canActivate: [festivalGuard], loadComponent: () => import('./pages/lineup.page').then((m) => m.LineupPage) },
  { path: 'squad', canActivate: [festivalGuard], loadComponent: () => import('./pages/squad.page').then((m) => m.SquadPage) },
  { path: 'evacuate', canActivate: [festivalGuard], loadComponent: () => import('./pages/evacuate.page').then((m) => m.EvacuatePage) },
  { path: 'emergency', canActivate: [festivalGuard], loadComponent: () => import('./pages/emergency.page').then((m) => m.EmergencyPage) },
  { path: 'lost-found', canActivate: [festivalGuard], loadComponent: () => import('./pages/lost-found.page').then((m) => m.LostFoundPage) },
  { path: 'rewards', canActivate: [festivalGuard], loadComponent: () => import('./pages/rewards.page').then((m) => m.RewardsPage) },
  { path: 'feedback', canActivate: [festivalGuard], loadComponent: () => import('./pages/feedback.page').then((m) => m.FeedbackPage) },
  { path: '**', redirectTo: '' },
];
