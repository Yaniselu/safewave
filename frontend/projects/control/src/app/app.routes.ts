import { Routes } from '@angular/router';
import { adminGuard, guestGuard, organizerGuard, scopeGuard } from './core/guards';

const management = scopeGuard((s) => s.full);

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
      { path: 'analytics', title: 'Analytics · SAFEWAVE Control', canActivate: [management], loadComponent: () => import('./pages/analytics.page').then((m) => m.AnalyticsPage) },
      { path: 'lost-found', title: 'Lost & found · SAFEWAVE Control', canActivate: [scopeGuard((s) => s.lostFound)], loadComponent: () => import('./pages/lost-found.page').then((m) => m.LostFoundOpsPage) },
      { path: 'vouchers', title: 'Vouchers · SAFEWAVE Control', loadComponent: () => import('./pages/vouchers.page').then((m) => m.VouchersPage) },
      { path: 'assistant', title: 'AI assistant · SAFEWAVE Control', canActivate: [management], loadComponent: () => import('./pages/assistant.page').then((m) => m.AssistantPage) },
      { path: 'review', title: 'Festival review · SAFEWAVE Control', canActivate: [management], loadComponent: () => import('./pages/debrief.page').then((m) => m.DebriefPage) },
      { path: 'lineup', title: 'Line-up · SAFEWAVE Control', loadComponent: () => import('./pages/lineup.page').then((m) => m.LineupAdminPage) },
      { path: 'safety', title: 'Safety · SAFEWAVE Control', loadComponent: () => import('./pages/safety.page').then((m) => m.SafetyPage) },
      { path: 'accounts', title: 'Accounts · SAFEWAVE Control', canActivate: [adminGuard], loadComponent: () => import('./pages/accounts.page').then((m) => m.AccountsPage) },
      { path: 'audit', title: 'Audit log · SAFEWAVE Control', canActivate: [adminGuard], loadComponent: () => import('./pages/audit.page').then((m) => m.AuditPage) },
      { path: 'tutorial', title: 'Tutorial · SAFEWAVE Control', loadComponent: () => import('./pages/tutorial.page').then((m) => m.TutorialPage) },
      { path: 'tutorial/:id', title: 'Tutorial · SAFEWAVE Control', loadComponent: () => import('./pages/tutorial.page').then((m) => m.TutorialPage) },
      { path: 'simulation', title: 'Simulation · SAFEWAVE Control', loadComponent: () => import('./pages/simulation.page').then((m) => m.SimulationPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
