import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SolarAdminService } from '../../core/solar-admin.service';
import { ConsumerSummary, formatDateTime, formatInr } from '../../core/solar.models';
import { ConsumerProfileModalComponent } from '../../shared/consumer-profile-modal.component';
import { BillFormModalComponent } from '../../shared/bill-form-modal.component';
import { CleaningFormModalComponent } from '../../shared/cleaning-form-modal.component';
import { DeleteConsumerModalComponent } from '../../shared/delete-consumer-modal.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    ConsumerProfileModalComponent,
    BillFormModalComponent,
    CleaningFormModalComponent,
    DeleteConsumerModalComponent,
  ],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Solar Consumers Overview</h1>
        <p class="page-subtitle">Manage registered EDG net-metering systems, monthly bills, and maintenance logs.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-secondary" (click)="adminService.exportBackupJson()" [disabled]="adminService.consumers().length === 0">
          Export JSON Backup
        </button>
        <button type="button" class="btn btn-primary" (click)="createConsumerOpen.set(true)">
          + Add Consumer
        </button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Registered Consumers</div>
        <div class="kpi-value">{{ adminService.kpis().totalConsumers }}</div>
        <div class="kpi-meta">{{ adminService.kpis().totalCapacityKw }} kW total rooftop capacity</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">Monthly Bills</div>
        <div class="kpi-value">{{ adminService.kpis().totalBills }}</div>
        <div class="kpi-meta">{{ adminService.kpis().totalGenerationKwh }} kWh total solar recorded</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">Total Billed Amount</div>
        <div class="kpi-value">{{ formatInr(adminService.kpis().totalBillAmountInr) }}</div>
        <div class="kpi-meta">
          @if (adminService.kpis().totalFlaggedBills > 0) {
            <span style="color: var(--warning); font-weight: 600;">
              {{ adminService.kpis().totalFlaggedBills }} bill(s) need review
            </span>
          } @else {
            All bills verified
          }
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">Maintenance & Care</div>
        <div class="kpi-value">{{ adminService.kpis().totalCleanings }}</div>
        <div class="kpi-meta">
          @if (adminService.kpis().totalOverdueTasks > 0) {
            <span style="color: var(--danger); font-weight: 600;">
              {{ adminService.kpis().totalOverdueTasks }} overdue care task(s)
            </span>
          } @else {
            All care checklists up to date
          }
        </div>
      </div>
    </div>

    @if (adminService.pendingCount() > 0) {
      <div
        class="alert alert-warning"
        style="margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;"
      >
        <div>
          <strong>{{ adminService.pendingCount() }} uploaded bill(s) waiting for manual review.</strong>
          Some users uploaded images, scanned PDFs, or bills that the mobile PDF parser could not read automatically.
        </div>
        <a routerLink="/pending-bills" class="btn btn-primary btn-sm">
          Review Pending Bills
        </a>
      </div>
    }

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Consumers ({{ filteredConsumers().length }})</h2>
        <div class="search-toolbar">
          <input
            class="form-input search-input"
            type="search"
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
            placeholder="Search consumer number, name, location..."
          />
          <select
            class="form-select"
            style="width: auto;"
            [ngModel]="filterMode()"
            (ngModelChange)="filterMode.set($event)"
          >
            <option value="all">All Consumers</option>
            <option value="overdue">Overdue Care Tasks</option>
            <option value="flagged">Flagged Bills</option>
          </select>
        </div>
      </div>

      @if (adminService.loading() && adminService.consumers().length === 0) {
        <div class="empty-state">
          <div class="empty-state-title">Loading consumers from Firestore...</div>
          <p>Fetching profiles, bills, and maintenance subcollections.</p>
        </div>
      } @else if (filteredConsumers().length === 0) {
        <div class="empty-state">
          <div class="empty-state-title">No consumers match your filter</div>
          <p>Try clearing the search query or click "+ Add Consumer" to register a consumer ID.</p>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Consumer ID</th>
                <th>System & Location</th>
                <th>Capacity / Cost</th>
                <th>Bills & Latest Bank</th>
                <th>Care Status</th>
                <th>Last Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (item of filteredConsumers(); track item.profile.consumerNumber) {
                <tr>
                  <td>
                    <a [routerLink]="['/consumers', item.profile.consumerNumber]" class="mono link-primary">
                      {{ item.profile.consumerNumber }}
                    </a>
                  </td>
                  <td>
                    <div style="font-weight: 600;">{{ item.profile.systemName }}</div>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">
                      {{ item.profile.location }}
                      @if (item.profile.taluka) { · {{ item.profile.taluka }} }
                    </div>
                  </td>
                  <td>
                    <div style="font-weight: 600;">{{ item.profile.capacityKw }} kW</div>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">
                      {{ formatInr(item.profile.systemCostInr) }}
                    </div>
                  </td>
                  <td>
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                      <span class="badge badge-info">{{ item.bills.length }} bills</span>
                      @if (item.flaggedBillCount > 0) {
                        <span class="badge badge-warning">{{ item.flaggedBillCount }} review</span>
                      }
                    </div>
                    <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 3px;">
                      {{ item.latestPeriod || 'No bills yet' }}
                      @if (item.latestClosingCreditKwh !== null) {
                        · {{ item.latestClosingCreditKwh }} kWh bank
                      }
                    </div>
                  </td>
                  <td>
                    @if (item.overdueCareCount > 0) {
                      <span class="badge badge-danger">{{ item.overdueCareCount }} overdue</span>
                    } @else {
                      <span class="badge badge-success">Up to date</span>
                    }
                    <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 3px;">
                      Last: {{ item.profile.lastCleanedDate || 'Not logged' }}
                    </div>
                  </td>
                  <td style="font-size: 0.8rem; color: var(--text-muted);">
                    {{ formatDateTime(item.profile.updatedAt) }}
                  </td>
                  <td>
                    <div class="row-actions">
                      <a [routerLink]="['/consumers', item.profile.consumerNumber]" class="btn btn-soft btn-sm">
                        Manage
                      </a>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        (click)="quickBillConsumer.set(item.profile.consumerNumber)"
                      >
                        + Bill
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        (click)="quickCleanConsumer.set(item.profile.consumerNumber)"
                      >
                        + Care
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger-outline btn-sm"
                        (click)="deletingConsumer.set(item)"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>

    <app-consumer-profile-modal
      [open]="createConsumerOpen()"
      mode="create"
      (close)="createConsumerOpen.set(false)"
    />

    <app-bill-form-modal
      [open]="quickBillConsumer() !== null"
      [consumerNumber]="quickBillConsumer() || ''"
      (close)="quickBillConsumer.set(null)"
    />

    <app-cleaning-form-modal
      [open]="quickCleanConsumer() !== null"
      [consumerNumber]="quickCleanConsumer() || ''"
      (close)="quickCleanConsumer.set(null)"
    />

    <app-delete-consumer-modal
      [open]="deletingConsumer() !== null"
      [consumer]="deletingConsumer()"
      (close)="deletingConsumer.set(null)"
    />
  `,
  styles: [`
    .link-primary {
      color: var(--primary-dark);
      font-weight: 700;
    }
    .link-primary:hover {
      text-decoration: underline;
    }
  `],
})
export class DashboardComponent {
  readonly adminService = inject(SolarAdminService);

  readonly searchTerm = signal('');
  readonly filterMode = signal<'all' | 'overdue' | 'flagged'>('all');
  readonly createConsumerOpen = signal(false);
  readonly quickBillConsumer = signal<string | null>(null);
  readonly quickCleanConsumer = signal<string | null>(null);
  readonly deletingConsumer = signal<ConsumerSummary | null>(null);

  readonly formatInr = formatInr;
  readonly formatDateTime = formatDateTime;

  readonly filteredConsumers = computed(() => {
    const query = this.searchTerm().trim().toLowerCase();
    const mode = this.filterMode();

    return this.adminService.consumers().filter((item) => {
      if (mode === 'overdue' && item.overdueCareCount === 0) return false;
      if (mode === 'flagged' && item.flaggedBillCount === 0) return false;
      if (!query) return true;

      const p = item.profile;
      return (
        p.consumerNumber.toLowerCase().includes(query) ||
        (p.systemName || '').toLowerCase().includes(query) ||
        (p.location || '').toLowerCase().includes(query) ||
        (p.taluka || '').toLowerCase().includes(query) ||
        (p.inverterModel || '').toLowerCase().includes(query)
      );
    });
  });
}
