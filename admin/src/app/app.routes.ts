import { Routes } from '@angular/router';
import { adminAuthGuard, loginPageGuard } from './core/auth.guard';
import { AdminShellComponent } from './layout/admin-shell.component';
import { LoginComponent } from './features/login/login.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { ConsumerDetailComponent } from './features/consumer-detail/consumer-detail.component';
import { BillsOverviewComponent } from './features/bills-overview/bills-overview.component';
import { MaintenanceOverviewComponent } from './features/maintenance-overview/maintenance-overview.component';
import { PendingBillsComponent } from './features/pending-bills/pending-bills.component';
import { SettingsComponent } from './features/settings/settings.component';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [loginPageGuard],
    component: LoginComponent,
  },
  {
    path: '',
    canActivate: [adminAuthGuard],
    component: AdminShellComponent,
    children: [
      { path: '', component: DashboardComponent },
      { path: 'consumers/:consumerNumber', component: ConsumerDetailComponent },
      { path: 'bills', component: BillsOverviewComponent },
      { path: 'pending-bills', component: PendingBillsComponent },
      { path: 'maintenance', component: MaintenanceOverviewComponent },
      { path: 'settings', component: SettingsComponent },
    ],
  },
  { path: '**', redirectTo: '' },
];
