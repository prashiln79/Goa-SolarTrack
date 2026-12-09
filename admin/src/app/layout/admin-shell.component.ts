import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { SolarAdminService } from '../core/solar-admin.service';

@Component({
  selector: 'app-admin-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="shell-layout">
      @if (mobileMenuOpen()) {
        <div class="sidebar-backdrop" (click)="mobileMenuOpen.set(false)"></div>
      }

      <aside class="sidebar" [class.open]="mobileMenuOpen()">
        <div class="sidebar-brand">
          <img src="icon.png" alt="Goa SolarTrack" class="brand-logo" />
          <div>
            <div class="brand-name">Goa SolarTrack</div>
            <div class="brand-tag">Admin Portal</div>
          </div>
        </div>

        <nav class="sidebar-nav" (click)="mobileMenuOpen.set(false)">
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="nav-item">
            <span>Overview & Consumers</span>
          </a>
          <a routerLink="/bills" routerLinkActive="active" class="nav-item">
            <span>All Monthly Bills</span>
            <span class="nav-count">{{ adminService.kpis().totalBills }}</span>
          </a>
          <a routerLink="/pending-bills" routerLinkActive="active" class="nav-item">
            <span>Pending Bill Uploads</span>
            @if (adminService.pendingCount() > 0) {
              <span class="badge badge-warning">{{ adminService.pendingCount() }}</span>
            } @else {
              <span class="nav-count">0</span>
            }
          </a>
          <a routerLink="/maintenance" routerLinkActive="active" class="nav-item">
            <span>Maintenance & Care</span>
            @if (adminService.kpis().totalOverdueTasks > 0) {
              <span class="badge badge-danger">{{ adminService.kpis().totalOverdueTasks }}</span>
            }
          </a>
          <a routerLink="/settings" routerLinkActive="active" class="nav-item">
            <span>Admin & Firebase</span>
          </a>
        </nav>

        <div class="sidebar-footer">
          <div class="admin-pill">
            <div class="admin-email">{{ auth.user()?.email || auth.user()?.uid }}</div>
            <div class="admin-role">
              Verified via {{ auth.adminSource() || 'admin' }}
            </div>
          </div>
          <a href="../" class="btn btn-secondary btn-sm" style="width: 100%; margin-bottom: 8px;">
            View Privacy Page
          </a>
          <button type="button" class="btn btn-danger-outline btn-sm" style="width: 100%;" (click)="handleSignOut()">
            Sign Out
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <button
              type="button"
              class="btn btn-secondary btn-sm mobile-menu-btn"
              (click)="mobileMenuOpen.set(!mobileMenuOpen())"
            >
              Menu
            </button>
            <span
              class="badge"
              [class.badge-success]="adminService.connectionStatus().connected"
              [class.badge-warning]="!adminService.connectionStatus().connected"
            >
              {{ adminService.connectionStatus().message }}
            </span>
          </div>

          <div class="topbar-right">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="refreshAll()"
              [disabled]="adminService.loading()"
            >
              {{ adminService.loading() ? 'Syncing...' : 'Sync Firestore' }}
            </button>
          </div>
        </header>

        <main class="content-wrap">
          @if (adminService.error()) {
            <div class="alert alert-error" style="margin-bottom: 18px;">
              <strong>Firestore Error:</strong> {{ adminService.error() }}
            </div>
          }
          <router-outlet />
        </main>
      </div>
    </div>
  `,
  styles: [`
    .shell-layout {
      display: flex;
      min-height: 100vh;
    }
    .sidebar {
      width: 264px;
      background: #ffffff;
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
      position: sticky;
      top: 0;
      height: 100vh;
    }
    .sidebar-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 20px;
      border-bottom: 1px solid var(--border);
    }
    .brand-logo {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      object-fit: cover;
    }
    .brand-name {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-weight: 800;
      font-size: 1rem;
    }
    .brand-tag {
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--primary);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .sidebar-nav {
      padding: 16px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
    }
    .nav-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--text-sub);
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .nav-item:hover {
      background: var(--bg-subtle);
      color: var(--text-main);
    }
    .nav-item.active {
      background: var(--primary-light);
      color: var(--primary-dark);
    }
    .nav-count {
      font-size: 0.75rem;
      background: var(--bg-subtle);
      color: var(--text-muted);
      padding: 2px 8px;
      border-radius: 999px;
    }
    .nav-item.active .nav-count {
      background: #fed7aa;
      color: var(--primary-dark);
    }
    .sidebar-footer {
      padding: 14px;
      border-top: 1px solid var(--border);
      background: #f8fafc;
    }
    .admin-pill {
      margin-bottom: 10px;
    }
    .admin-email {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-main);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .admin-role {
      font-size: 0.72rem;
      color: var(--text-muted);
    }
    .main-area {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .topbar {
      height: 60px;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 0 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .topbar-left,
    .topbar-right {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .mobile-menu-btn {
      display: none;
    }
    .content-wrap {
      padding: 24px;
      max-width: 1280px;
      width: 100%;
      margin: 0 auto;
    }
    .sidebar-backdrop {
      display: none;
    }
    @media (max-width: 900px) {
      .mobile-menu-btn {
        display: inline-flex;
      }
      .sidebar {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        z-index: 50;
        transform: translateX(-100%);
        transition: transform 0.2s ease;
      }
      .sidebar.open {
        transform: translateX(0);
      }
      .sidebar-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.45);
        z-index: 40;
      }
      .content-wrap {
        padding: 16px;
      }
    }
  `],
})
export class AdminShellComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly adminService = inject(SolarAdminService);
  private readonly router = inject(Router);

  readonly mobileMenuOpen = signal(false);

  async ngOnInit(): Promise<void> {
    if (this.adminService.consumers().length === 0) {
      await this.refreshAll();
    }
  }

  async refreshAll(): Promise<void> {
    try {
      await this.adminService.loadAllConsumers();
    } catch {
      // Error surfaced via adminService.error()
    }
  }

  async handleSignOut(): Promise<void> {
    await this.auth.signOutAdmin();
    await this.router.navigateByUrl('/login');
  }
}
