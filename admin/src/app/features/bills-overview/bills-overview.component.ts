import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SolarAdminService } from '../../core/solar-admin.service';
import { FlatBillRow, SolarBill, formatInr } from '../../core/solar.models';
import { BillFormModalComponent } from '../../shared/bill-form-modal.component';

@Component({
  selector: 'app-bills-overview',
  standalone: true,
  imports: [FormsModule, RouterLink, BillFormModalComponent],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">All Monthly Bills</h1>
        <p class="page-subtitle">Cross-consumer EDG bill ledger with review alerts and CSV export.</p>
      </div>
      <div class="page-actions">
        <button
          type="button"
          class="btn btn-secondary"
          (click)="adminService.exportBillsCsv(filteredBills())"
          [disabled]="filteredBills().length === 0"
        >
          Export Filtered CSV
        </button>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Bills Ledger ({{ filteredBills().length }})</h2>
        <div class="search-toolbar">
          <input
            class="form-input search-input"
            type="search"
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
            placeholder="Search period, consumer ID, bill no..."
          />
          <select
            class="form-select"
            style="width: auto;"
            [ngModel]="sourceFilter()"
            (ngModelChange)="sourceFilter.set($event)"
          >
            <option value="all">All Sources</option>
            <option value="ocr_confirmed">PDF Confirmed</option>
            <option value="manual">Manual Entry</option>
            <option value="canonical_fixture">Canonical Fixture</option>
          </select>
          <label style="display: flex; align-items: center; gap: 6px; font-size: 0.84rem; cursor: pointer;">
            <input
              type="checkbox"
              [ngModel]="reviewOnly()"
              (ngModelChange)="reviewOnly.set($event)"
            />
            <span>Review Needed Only</span>
          </label>
        </div>
      </div>

      @if (filteredBills().length === 0) {
        <div class="empty-state">
          <div class="empty-state-title">No bills match your filters</div>
          <p>Adjust search filters or add bills from an individual consumer page.</p>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Consumer</th>
                <th>Period</th>
                <th>Gen / Imp / Exp</th>
                <th>Bank Closing</th>
                <th>Amount (₹)</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (row of filteredBills(); track row.consumerNumber + '_' + row.bill.id) {
                <tr>
                  <td>
                    <a [routerLink]="['/consumers', row.consumerNumber]" class="mono link-primary">
                      {{ row.consumerNumber }}
                    </a>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">{{ row.systemName }}</div>
                  </td>
                  <td>
                    <div style="font-weight: 700;">{{ row.bill.period }}</div>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">
                      {{ row.bill.periodStart }} → {{ row.bill.periodEnd }}
                    </div>
                  </td>
                  <td>
                    Gen {{ row.bill.generationKwh ?? '—' }} · Imp {{ row.bill.importKwh }} · Exp {{ row.bill.exportKwh }}
                  </td>
                  <td class="mono">{{ row.bill.closingCreditKwh }} kWh</td>
                  <td style="font-weight: 700;">{{ formatInr(row.bill.billAmount) }}</td>
                  <td>
                    <span class="badge badge-neutral">{{ row.bill.source }}</span>
                    @if (row.bill.needsReview || row.bill.adjustedMismatch || row.bill.closingMismatch) {
                      <span class="badge badge-warning" style="margin-left: 4px;">Review</span>
                    }
                  </td>
                  <td>
                    <div class="row-actions">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="openEdit(row)">
                        Edit
                      </button>
                      <button type="button" class="btn btn-danger-outline btn-sm" (click)="confirmDelete(row)">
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

    <app-bill-form-modal
      [open]="editingRow() !== null"
      [consumerNumber]="editingRow()?.consumerNumber || ''"
      [initialBill]="editingRow()?.bill || null"
      (close)="editingRow.set(null)"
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
export class BillsOverviewComponent {
  readonly adminService = inject(SolarAdminService);

  readonly searchQuery = signal('');
  readonly sourceFilter = signal<'all' | 'ocr_confirmed' | 'manual' | 'canonical_fixture'>('all');
  readonly reviewOnly = signal(false);
  readonly editingRow = signal<FlatBillRow | null>(null);

  readonly formatInr = formatInr;

  readonly filteredBills = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const src = this.sourceFilter();
    const rev = this.reviewOnly();

    return this.adminService.allBills().filter((row) => {
      const b: SolarBill = row.bill;
      if (src !== 'all' && b.source !== src) return false;
      if (rev && !b.needsReview && !b.adjustedMismatch && !b.closingMismatch) return false;
      if (!q) return true;
      return (
        row.consumerNumber.toLowerCase().includes(q) ||
        row.systemName.toLowerCase().includes(q) ||
        (b.period || '').toLowerCase().includes(q) ||
        (b.billNumber || '').toLowerCase().includes(q)
      );
    });
  });

  openEdit(row: FlatBillRow): void {
    this.editingRow.set(row);
  }

  async confirmDelete(row: FlatBillRow): Promise<void> {
    const ok = window.confirm(
      `Delete "${row.bill.period}" bill (${this.formatInr(row.bill.billAmount)}) for consumer ${row.consumerNumber}?`
    );
    if (!ok) return;
    await this.adminService.deleteBill(row.consumerNumber, row.bill.id);
  }
}
