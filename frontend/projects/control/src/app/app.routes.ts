import { Routes } from '@angular/router';
import { guestGuard, organizerGuard } from './core/guards';

export const routes: Routes = [
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage) },
  {
    path: '',
    canActivate: [organizerGuard],
    loadComponent: () => import('./pages/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      { path: 'overview', title: 'Overview · SAFEWAVE Control', loadComponent: () => import('./pages/overview.page').then((m) => m.OverviewPage) },
      { path: 'incidents', title: 'Incidents · SAFEWAVE Control', loadComponent: () => import('./pages/incidents.page').then((m) => m.IncidentsPage) },
      { path: 'incidents/:id', title: 'Incident · SAFEWAVE Control', loadComponent: () => import('./pages/incidents.page').then((m) => m.IncidentsPage) },
      { path: 'help', title: 'Help requests · SAFEWAVE Control', loadComponent: () => import('./pages/help.page').then((m) => m.HelpRequestsPage) },
      { path: 'alerts', title: 'Alerts · SAFEWAVE Control', loadComponent: () => import('./pages/alerts.page').then((m) => m.AlertsPage) },
      { path: 'team', title: 'Team · SAFEWAVE Control', loadComponent: () => import('./pages/team.page').then((m) => m.TeamPage) },
      { path: 'analytics', title: 'Analytics · SAFEWAVE Control', loadComponent: () => import('./pages/analytics.page').then((m) => m.AnalyticsPage) },
      { path: 'lost-found', title: 'Lost & found · SAFEWAVE Control', loadComponent: () => import('./pages/lost-found.page').then((m) => m.LostFoundOpsPage) },
      { path: 'vouchers', title: 'Vouchers · SAFEWAVE Control', loadComponent: () => import('./pages/vouchers.page').then((m) => m.VouchersPage) },
      { path: 'assistant', title: 'AI assistant · SAFEWAVE Control', loadComponent: () => import('./pages/assistant.page').then((m) => m.AssistantPage) },
      { path: 'simulation', title: 'Simulation · SAFEWAVE Control', loadComponent: () => import('./pages/simulation.page').then((m) => m.SimulationPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
