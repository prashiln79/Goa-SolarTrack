import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { ADMIN_ALLOWED_EMAILS, firebaseConfig } from '../../core/firebase.config';
import { SolarAdminService } from '../../core/solar-admin.service';
import { AdminRecord, formatDateTime } from '../../core/solar.models';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Admin & Firebase Configuration</h1>
        <p class="page-subtitle">Manage authorized admin accounts, test Firestore connectivity, and review hosting setup.</p>
      </div>
    </div>

    <div class="settings-grid">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Firebase Project & Hosting</h2>
          <button type="button" class="btn btn-secondary btn-sm" (click)="runPing()">
            Test Firestore Ping
          </button>
        </div>
        <div class="card-body" style="display: flex; flex-direction: column; gap: 12px;">
          @if (pingNotice()) {
            <div class="alert alert-info">{{ pingNotice() }}</div>
          }
          <div class="kv-row">
            <span class="kv-label">Project ID</span>
            <span class="mono">{{ firebaseConfig.projectId }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-label">Auth Domain</span>
            <span class="mono">{{ firebaseConfig.authDomain }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-label">Current Admin</span>
            <span class="mono">{{ auth.user()?.email || auth.user()?.uid }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-label">Verification Method</span>
            <span class="badge badge-success">{{ auth.adminSource() || 'verified' }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-label">Built-In Allowlist</span>
            <span class="mono">{{ builtInEmails }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-label">GitHub Pages URL</span>
            <span class="mono">https://prashiln79.github.io/Goa-SolarTrack/admin/</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Firestore Admin Registry (<span class="mono">admins</span>)</h2>
          <button type="button" class="btn btn-secondary btn-sm" (click)="loadAdmins()" [disabled]="loadingAdmins()">
            Refresh
          </button>
        </div>
        <div class="card-body" style="display: flex; flex-direction: column; gap: 14px;">
          @if (adminActionError()) {
            <div class="alert alert-error">{{ adminActionError() }}</div>
          }

          <form (ngSubmit)="addAdmin()" class="add-admin-row">
            <input
              class="form-input"
              type="email"
              name="newEmail"
              [(ngModel)]="newAdminEmail"
              placeholder="colleague@example.com"
              required
            />
            <input
              class="form-input"
              name="newNote"
              [(ngModel)]="newAdminNote"
              placeholder="Role note (optional)"
            />
            <button type="submit" class="btn btn-primary" [disabled]="savingAdmin()">
              {{ savingAdmin() ? 'Adding...' : 'Add Admin' }}
            </button>
          </form>

          @if (loadingAdmins()) {
            <p style="font-size: 0.85rem; color: var(--text-muted);">Loading Firestore admin docs...</p>
          } @else if (admins().length === 0) {
            <p style="font-size: 0.85rem; color: var(--text-muted);">
              No extra admin entries in Firestore yet. Built-in admin (<span class="mono">{{ builtInEmails }}</span>) always remains authorized.
            </p>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Note</th>
                    <th>Added</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (adm of admins(); track adm.id) {
                    <tr>
                      <td class="mono">{{ adm.email }}</td>
                      <td>{{ adm.note || '—' }}</td>
                      <td style="font-size: 0.78rem; color: var(--text-muted);">{{ formatDateTime(adm.addedAt) }}</td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-danger-outline btn-sm"
                          (click)="removeAdmin(adm)"
                          [disabled]="adm.email.toLowerCase() === (auth.user()?.email || '').toLowerCase()"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .settings-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
    }
    .kv-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
      font-size: 0.86rem;
    }
    .kv-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }
    .kv-label {
      color: var(--text-muted);
      font-weight: 600;
    }
    .add-admin-row {
      display: grid;
      grid-template-columns: 1fr 1fr auto;
      gap: 8px;
    }
    @media (max-width: 640px) {
      .settings-grid {
        grid-template-columns: 1fr;
      }
      .add-admin-row {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class SettingsComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly adminService = inject(SolarAdminService);

  readonly firebaseConfig = firebaseConfig;
  readonly builtInEmails = ADMIN_ALLOWED_EMAILS.join(', ');
  readonly formatDateTime = formatDateTime;

  readonly admins = signal<AdminRecord[]>([]);
  readonly loadingAdmins = signal(false);
  readonly savingAdmin = signal(false);
  readonly adminActionError = signal<string | null>(null);
  readonly pingNotice = signal<string | null>(null);

  newAdminEmail = '';
  newAdminNote = '';

  async ngOnInit(): Promise<void> {
    await this.loadAdmins();
  }

  async runPing(): Promise<void> {
    this.pingNotice.set('Checking Firestore...');
    const ok = await this.adminService.checkConnection();
    this.pingNotice.set(
      ok
        ? 'Firestore ping succeeded (connected).'
        : `Ping failed: ${this.adminService.connectionStatus().message}`
    );
  }

  async loadAdmins(): Promise<void> {
    this.loadingAdmins.set(true);
    this.adminActionError.set(null);
    try {
      this.admins.set(await this.auth.listAdminRecords());
    } catch (err: unknown) {
      this.adminActionError.set((err as { message?: string })?.message || 'Could not read admins collection.');
    } finally {
      this.loadingAdmins.set(false);
    }
  }

  async addAdmin(): Promise<void> {
    if (!this.newAdminEmail.trim()) return;
    this.savingAdmin.set(true);
    this.adminActionError.set(null);
    try {
      await this.auth.addAdminRecord(this.newAdminEmail, this.newAdminNote);
      this.newAdminEmail = '';
      this.newAdminNote = '';
      await this.loadAdmins();
    } catch (err: unknown) {
      this.adminActionError.set((err as { message?: string })?.message || 'Could not add admin.');
    } finally {
      this.savingAdmin.set(false);
    }
  }

  async removeAdmin(adm: AdminRecord): Promise<void> {
    const ok = window.confirm(`Remove admin access for ${adm.email}?`);
    if (!ok) return;
    try {
      await this.auth.removeAdminRecord(adm.id);
      await this.loadAdmins();
    } catch (err: unknown) {
      this.adminActionError.set((err as { message?: string })?.message || 'Could not remove admin.');
    }
  }
}
