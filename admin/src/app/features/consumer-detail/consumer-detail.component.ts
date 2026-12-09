import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SolarAdminService } from '../../core/solar-admin.service';
import {
  CleaningEvent,
  SolarBill,
  formatDateTime,
  formatInr,
} from '../../core/solar.models';
import { ConsumerProfileModalComponent } from '../../shared/consumer-profile-modal.component';
import { BillFormModalComponent } from '../../shared/bill-form-modal.component';
import { CleaningFormModalComponent } from '../../shared/cleaning-form-modal.component';
import { DeleteConsumerModalComponent } from '../../shared/delete-consumer-modal.component';

@Component({
  selector: 'app-consumer-detail',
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
    <div style="margin-bottom: 14px;">
      <a routerLink="/" class="btn btn-secondary btn-sm">← Back to Consumers</a>
    </div>

    @if (loadingConsumer()) {
      <div class="card empty-state">
        <div class="empty-state-title">Loading consumer {{ consumerNumber() }}...</div>
      </div>
    } @else if (!consumer()) {
      <div class="card empty-state">
        <div class="empty-state-title">Consumer Not Found</div>
        <p>No Firestore profile found for consumer ID <span class="mono">{{ consumerNumber() }}</span>.</p>
      </div>
    } @else {
      @let c = consumer()!;
      <div class="card" style="margin-bottom: 20px;">
        <div class="card-header">
          <div>
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
              <h1 class="page-title">{{ c.profile.systemName }}</h1>
              <span class="badge badge-primary mono">ID: {{ c.profile.consumerNumber }}</span>
            </div>
            <p class="page-subtitle">
              {{ c.profile.location }}
              @if (c.profile.taluka) { · {{ c.profile.taluka }} }
              · Tariff: {{ c.profile.tariffCategory }}
            </p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn btn-secondary" (click)="editProfileOpen.set(true)">
              Edit Profile
            </button>
            <button type="button" class="btn btn-primary" (click)="openNewBill()">
              + Add Bill
            </button>
            <button type="button" class="btn btn-danger-outline" (click)="deleteModalOpen.set(true)">
              Delete Consumer
            </button>
          </div>
        </div>

        <div class="card-body">
          <div class="specs-grid">
            <div class="spec-item">
              <div class="spec-label">Capacity</div>
              <div class="spec-value">{{ c.profile.capacityKw }} kW</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">System Investment</div>
              <div class="spec-value">{{ formatInr(c.profile.systemCostInr) }}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Settlement Rate</div>
              <div class="spec-value">₹{{ c.profile.settlementRateInr ?? 3.5 }}/kWh</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Installed Date</div>
              <div class="spec-value">{{ c.profile.installationDate || '—' }}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Inverter / Panels</div>
              <div class="spec-value">
                {{ c.profile.inverterModel || 'Standard' }}
                @if (c.profile.panelCount) { · {{ c.profile.panelCount }} panels }
              </div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Last Cleaned</div>
              <div class="spec-value">{{ c.profile.lastCleanedDate || 'Not recorded' }}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Total Solar Gen</div>
              <div class="spec-value">{{ c.totalGenerationKwh }} kWh</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">Updated</div>
              <div class="spec-value" style="font-size: 0.85rem;">{{ formatDateTime(c.profile.updatedAt) }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="tabs-bar">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'bills'"
          (click)="activeTab.set('bills')"
        >
          Bills ({{ c.bills.length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'care'"
          (click)="activeTab.set('care')"
        >
          Maintenance & Care ({{ c.cleanings.length }})
          @if (c.overdueCareCount > 0) {
            <span class="badge badge-danger">{{ c.overdueCareCount }} overdue</span>
          }
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'danger'"
          (click)="activeTab.set('danger')"
        >
          Danger Zone
        </button>
      </div>

      @if (activeTab() === 'bills') {
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Monthly Bills</h2>
            <div class="page-actions">
              <button type="button" class="btn btn-secondary btn-sm" (click)="exportConsumerBills()" [disabled]="c.bills.length === 0">
                Export CSV
              </button>
              <button type="button" class="btn btn-primary btn-sm" (click)="openNewBill()">
                + Add Bill
              </button>
            </div>
          </div>

          @if (c.bills.length === 0) {
            <div class="empty-state">
              <div class="empty-state-title">No bills recorded for this consumer</div>
              <p>Click "+ Add Bill" to add a monthly electricity reading.</p>
            </div>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Period</th>
                    <th>Solar Gen / Imp / Exp</th>
                    <th>Energy Bank (Open → Adj → Close)</th>
                    <th>Amount (₹)</th>
                    <th>Source & Flags</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (bill of c.bills; track bill.id) {
                    <tr>
                      <td>
                        <div style="font-weight: 700;">{{ bill.period }}</div>
                        <div style="font-size: 0.78rem; color: var(--text-muted);">
                          {{ bill.periodStart }} → {{ bill.periodEnd }} ({{ bill.billingDays }}d)
                        </div>
                      </td>
                      <td>
                        <div>
                          Gen: <strong>{{ bill.generationKwh ?? '—' }}</strong> ·
                          Imp: <strong>{{ bill.importKwh }}</strong> ·
                          Exp: <strong>{{ bill.exportKwh }}</strong> kWh
                        </div>
                      </td>
                      <td class="mono" style="font-size: 0.8rem;">
                        {{ bill.openingCreditKwh }} → -{{ bill.adjustedCreditKwh }} → <strong>{{ bill.closingCreditKwh }}</strong> kWh
                      </td>
                      <td style="font-weight: 700;">{{ formatInr(bill.billAmount) }}</td>
                      <td>
                        <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                          <span class="badge badge-neutral">{{ bill.source }}</span>
                          @if (bill.needsReview || bill.adjustedMismatch || bill.closingMismatch) {
                            <span class="badge badge-warning">Review</span>
                          }
                        </div>
                      </td>
                      <td>
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" (click)="openEditBill(bill)">
                            Edit
                          </button>
                          <button type="button" class="btn btn-danger-outline btn-sm" (click)="confirmDeleteBill(bill)">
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
      }

      @if (activeTab() === 'care') {
        <div class="kpi-grid" style="margin-bottom: 18px;">
          @for (task of c.careSchedule; track task.id) {
            <div class="kpi-card">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span class="kpi-label">{{ task.title }}</span>
                <span
                  class="badge"
                  [class.badge-danger]="task.dueSeverity === 'overdue'"
                  [class.badge-warning]="task.dueSeverity === 'soon'"
                  [class.badge-success]="task.dueSeverity === 'normal'"
                >
                  {{ task.dueSeverity === 'overdue' ? 'Overdue' : task.dueSeverity === 'soon' ? 'Due Soon' : 'On Track' }}
                </span>
              </div>
              <div style="font-weight: 700; font-size: 1.05rem;">Next Due: {{ task.nextDueDateStr }}</div>
              <div class="kpi-meta">
                Last: {{ task.lastCompletedDate || 'Never' }} · Every {{ task.frequencyDays }}d
              </div>
            </div>
          }
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Maintenance History</h2>
            <button type="button" class="btn btn-primary btn-sm" (click)="openNewCleaning()">
              + Log Maintenance
            </button>
          </div>

          @if (c.cleanings.length === 0) {
            <div class="empty-state">
              <div class="empty-state-title">No maintenance records logged</div>
              <p>Click "+ Log Maintenance" to record a wash, inverter check, or roof inspection.</p>
            </div>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Task / Provider</th>
                    <th>Cost (₹)</th>
                    <th>Notes</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (evt of c.cleanings; track evt.id) {
                    <tr>
                      <td style="font-weight: 600;">{{ evt.date }}</td>
                      <td>
                        <span>{{ evt.provider || 'Panel wash' }}</span>
                        @if (evt.skipped) {
                          <span class="badge badge-neutral" style="margin-left: 6px;">Skipped</span>
                        }
                      </td>
                      <td>{{ formatInr(evt.cost ?? 0) }}</td>
                      <td style="color: var(--text-muted);">{{ evt.notes || '—' }}</td>
                      <td>
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" (click)="openEditCleaning(evt)">
                            Edit
                          </button>
                          <button type="button" class="btn btn-danger-outline btn-sm" (click)="confirmDeleteCleaning(evt)">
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
      }

      @if (activeTab() === 'danger') {
        <div class="card" style="border-color: #fecaca;">
          <div class="card-header" style="background: #fef2f2; border-bottom-color: #fecaca;">
            <h2 class="card-title" style="color: #991b1b;">Delete Consumer & All Cloud Records</h2>
          </div>
          <div class="card-body" style="display: flex; flex-direction: column; gap: 14px; max-width: 560px;">
            <p style="font-size: 0.9rem; color: var(--text-sub); line-height: 1.55;">
              This permanently removes <strong class="mono">{{ c.profile.consumerNumber }}</strong> along
              with <strong>{{ c.bills.length }}</strong> bills and <strong>{{ c.cleanings.length }}</strong>
              maintenance logs from Cloud Firestore. Local data cached on users' phones will remain offline until synced.
            </p>
            <div class="form-field">
              <label class="form-label">Type <span class="mono">{{ c.profile.consumerNumber }}</span> to confirm deletion</label>
              <input class="form-input mono" [ngModel]="deleteConfirmText()" (ngModelChange)="deleteConfirmText.set($event)" />
            </div>
            <div>
              <button
                type="button"
                class="btn btn-danger"
                [disabled]="deleteConfirmText().trim() !== c.profile.consumerNumber || adminService.mutating()"
                (click)="deleteConsumer(c.profile.consumerNumber)"
              >
                {{ adminService.mutating() ? 'Deleting...' : 'Permanently Delete Consumer' }}
              </button>
            </div>
          </div>
        </div>
      }

      <app-consumer-profile-modal
        [open]="editProfileOpen()"
        mode="edit"
        [initialProfile]="c.profile"
        (close)="editProfileOpen.set(false)"
      />

      <app-bill-form-modal
        [open]="billModalOpen()"
        [consumerNumber]="c.profile.consumerNumber"
        [initialBill]="editingBill()"
        (close)="billModalOpen.set(false)"
      />

      <app-cleaning-form-modal
        [open]="cleaningModalOpen()"
        [consumerNumber]="c.profile.consumerNumber"
        [initialEvent]="editingCleaning()"
        (close)="cleaningModalOpen.set(false)"
      />

      <app-delete-consumer-modal
        [open]="deleteModalOpen()"
        [consumer]="c"
        (close)="deleteModalOpen.set(false)"
        (deleted)="onConsumerDeleted()"
      />
    }
  `,
  styles: [`
    .specs-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 14px;
    }
    .spec-item {
      padding: 10px 12px;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid var(--border);
    }
    .spec-label {
      font-size: 0.74rem;
      color: var(--text-muted);
      font-weight: 600;
    }
    .spec-value {
      font-size: 0.96rem;
      font-weight: 700;
      margin-top: 3px;
    }
    .tabs-bar {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 16px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #ffffff;
      font-weight: 600;
      font-size: 0.875rem;
      color: var(--text-sub);
      cursor: pointer;
    }
    .tab-btn.active {
      background: var(--primary);
      color: #ffffff;
      border-color: var(--primary);
    }
  `],
})
export class ConsumerDetailComponent implements OnInit {
  readonly adminService = inject(SolarAdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly consumerNumber = signal('');
  readonly loadingConsumer = signal(false);
  readonly activeTab = signal<'bills' | 'care' | 'danger'>('bills');

  readonly editProfileOpen = signal(false);
  readonly billModalOpen = signal(false);
  readonly editingBill = signal<SolarBill | null>(null);
  readonly cleaningModalOpen = signal(false);
  readonly editingCleaning = signal<CleaningEvent | null>(null);
  readonly deleteModalOpen = signal(false);
  readonly deleteConfirmText = signal('');

  readonly formatInr = formatInr;
  readonly formatDateTime = formatDateTime;

  readonly consumer = computed(() => {
    const id = this.consumerNumber();
    return this.adminService.consumers().find((c) => c.profile.consumerNumber === id) ?? null;
  });

  async ngOnInit(): Promise<void> {
    this.route.paramMap.subscribe(async (params) => {
      const cNum = params.get('consumerNumber') || '';
      this.consumerNumber.set(cNum);
      this.deleteConfirmText.set('');
      if (cNum && !this.consumer()) {
        this.loadingConsumer.set(true);
        try {
          await this.adminService.loadConsumerByNumber(cNum);
        } finally {
          this.loadingConsumer.set(false);
        }
      }
    });
  }

  openNewBill(): void {
    this.editingBill.set(null);
    this.billModalOpen.set(true);
  }

  openEditBill(bill: SolarBill): void {
    this.editingBill.set(bill);
    this.billModalOpen.set(true);
  }

  async confirmDeleteBill(bill: SolarBill): Promise<void> {
    const ok = window.confirm(`Delete bill "${bill.period}" (${this.formatInr(bill.billAmount)}) from Firestore?`);
    if (!ok) return;
    await this.adminService.deleteBill(this.consumerNumber(), bill.id);
  }

  exportConsumerBills(): void {
    const c = this.consumer();
    if (!c) return;
    const rows = c.bills.map((bill) => ({
      consumerNumber: c.profile.consumerNumber,
      systemName: c.profile.systemName,
      bill,
    }));
    this.adminService.exportBillsCsv(rows, `bills-${c.profile.consumerNumber}`);
  }

  openNewCleaning(): void {
    this.editingCleaning.set(null);
    this.cleaningModalOpen.set(true);
  }

  openEditCleaning(evt: CleaningEvent): void {
    this.editingCleaning.set(evt);
    this.cleaningModalOpen.set(true);
  }

  async confirmDeleteCleaning(evt: CleaningEvent): Promise<void> {
    const ok = window.confirm(`Delete maintenance log from ${evt.date} (${evt.provider || 'Panel wash'})?`);
    if (!ok) return;
    await this.adminService.deleteCleaningEvent(this.consumerNumber(), evt.id);
  }

  async deleteConsumer(cNum: string): Promise<void> {
    await this.adminService.deleteConsumerCascade(cNum);
    await this.router.navigateByUrl('/');
  }

  async onConsumerDeleted(): Promise<void> {
    await this.router.navigateByUrl('/');
  }
}
