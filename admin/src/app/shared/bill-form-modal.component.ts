import { Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SolarAdminService } from '../core/solar-admin.service';
import { BillSource, SolarBill, computeDerivedBillFields } from '../core/solar.models';

@Component({
  selector: 'app-bill-form-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (open) {
      <div class="modal-backdrop" (click)="close.emit()">
        <div class="modal-dialog" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3 class="modal-title">
              {{ initialBill ? 'Edit Bill — ' + initialBill.period : 'Add Solar Bill (' + consumerNumber + ')' }}
            </h3>
            <button type="button" class="btn btn-secondary btn-sm" (click)="close.emit()">Close</button>
          </div>

          <form (ngSubmit)="submit()">
            <div class="modal-body">
              @if (errorMsg()) {
                <div class="alert alert-error">{{ errorMsg() }}</div>
              }

              <div class="form-grid">
                <div class="form-field">
                  <label class="form-label">Billing Period Label *</label>
                  <input
                    class="form-input"
                    name="period"
                    [(ngModel)]="form.period"
                    placeholder="e.g. November 2026"
                    required
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Bill Source</label>
                  <select class="form-select" name="source" [(ngModel)]="form.source">
                    <option value="manual">Manual Entry</option>
                    <option value="ocr_confirmed">PDF Parsed / Confirmed</option>
                    <option value="canonical_fixture">Canonical Fixture</option>
                  </select>
                </div>

                <div class="form-field">
                  <label class="form-label">Period Start</label>
                  <input class="form-input" type="date" name="periodStart" [(ngModel)]="form.periodStart" />
                </div>

                <div class="form-field">
                  <label class="form-label">Period End</label>
                  <input class="form-input" type="date" name="periodEnd" [(ngModel)]="form.periodEnd" />
                </div>

                <div class="form-field">
                  <label class="form-label">Billing Days</label>
                  <input class="form-input" type="number" min="1" max="90" name="billingDays" [(ngModel)]="form.billingDays" />
                </div>

                <div class="form-field">
                  <label class="form-label">Payable Bill Amount (₹) *</label>
                  <input class="form-input" type="number" step="0.01" min="0" name="billAmount" [(ngModel)]="form.billAmount" required />
                </div>

                <div class="form-field">
                  <label class="form-label">Solar Generation (kWh)</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="generationKwh" [(ngModel)]="form.generationKwh" placeholder="Optional" />
                </div>

                <div class="form-field">
                  <label class="form-label">Grid Import (kWh) *</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="importKwh" [(ngModel)]="form.importKwh" required />
                </div>

                <div class="form-field">
                  <label class="form-label">Grid Export (kWh) *</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="exportKwh" [(ngModel)]="form.exportKwh" required />
                </div>

                <div class="form-field">
                  <label class="form-label">Opening Bank Credit (kWh)</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="openingCreditKwh" [(ngModel)]="form.openingCreditKwh" />
                </div>

                <div class="form-field">
                  <label class="form-label">Adjusted Bank Credit (kWh)</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="adjustedCreditKwh" [(ngModel)]="form.adjustedCreditKwh" />
                </div>

                <div class="form-field">
                  <label class="form-label">Closing Bank Credit (Carryover)</label>
                  <input class="form-input" type="number" step="0.1" min="0" name="closingCreditKwh" [(ngModel)]="form.closingCreditKwh" placeholder="Auto-computed if blank" />
                </div>

                <div class="form-field">
                  <label class="form-label">Bill Number</label>
                  <input class="form-input mono" name="billNumber" [(ngModel)]="form.billNumber" />
                </div>

                <div class="form-field">
                  <label class="form-label">Due Date</label>
                  <input class="form-input" type="date" name="dueDate" [(ngModel)]="form.dueDate" />
                </div>

                <div class="form-field full-width">
                  <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 0.85rem;">
                    <input type="checkbox" name="needsReview" [(ngModel)]="form.needsReview" />
                    <span>Mark bill as <strong>Needs Review</strong></span>
                  </label>
                </div>

                <div class="form-field full-width">
                  <label class="form-label">Notes</label>
                  <textarea class="form-textarea" rows="2" name="notes" [(ngModel)]="form.notes"></textarea>
                </div>
              </div>

              <div class="alert alert-info">
                <strong>Energy Bank Preview:</strong>
                Available: {{ previewDerived().availableCreditKwh }} kWh ·
                Net Billed Import: {{ previewDerived().netBilledImportKwh }} kWh ·
                Closing Bank: {{ previewDerived().closingCreditKwh }} kWh
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" (click)="close.emit()">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Saving...' : initialBill ? 'Update Bill' : 'Save Bill' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class BillFormModalComponent implements OnChanges {
  private readonly adminService = inject(SolarAdminService);

  @Input() open = false;
  @Input() consumerNumber = '';
  @Input() initialBill: SolarBill | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);

  form = this.createEmptyForm();

  ngOnChanges(): void {
    if (!this.open) return;
    this.errorMsg.set(null);
    if (this.initialBill) {
      this.form = {
        period: this.initialBill.period,
        periodStart: this.initialBill.periodStart,
        periodEnd: this.initialBill.periodEnd,
        billingDays: this.initialBill.billingDays,
        tariffCategory: this.initialBill.tariffCategory,
        generationKwh: this.initialBill.generationKwh,
        importKwh: this.initialBill.importKwh,
        exportKwh: this.initialBill.exportKwh,
        openingCreditKwh: this.initialBill.openingCreditKwh,
        adjustedCreditKwh: this.initialBill.adjustedCreditKwh,
        closingCreditKwh: this.initialBill.closingCreditKwh as number | null,
        billAmount: this.initialBill.billAmount,
        billNumber: this.initialBill.billNumber || '',
        dueDate: this.initialBill.dueDate || '',
        source: this.initialBill.source,
        needsReview: Boolean(this.initialBill.needsReview),
        notes: this.initialBill.notes || '',
      };
    } else {
      this.form = this.createEmptyForm();
    }
  }

  private createEmptyForm() {
    const now = new Date();
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return {
      period: `${monthNames[now.getMonth()]} ${y}`,
      periodStart: `${y}-${m}-01`,
      periodEnd: new Date(y, now.getMonth() + 1, 0).toISOString().split('T')[0],
      billingDays: 30,
      tariffCategory: 'LTDS-II-SOLAR',
      generationKwh: null as number | null,
      importKwh: 0,
      exportKwh: 0,
      openingCreditKwh: 0,
      adjustedCreditKwh: 0,
      closingCreditKwh: null as number | null,
      billAmount: 0,
      billNumber: '',
      dueDate: '',
      source: 'manual' as BillSource,
      needsReview: false,
      notes: '',
    };
  }

  previewDerived() {
    return computeDerivedBillFields({
      generationKwh:
        this.form.generationKwh !== null && this.form.generationKwh !== undefined
          ? Number(this.form.generationKwh)
          : null,
      importKwh: Number(this.form.importKwh) || 0,
      exportKwh: Number(this.form.exportKwh) || 0,
      openingCreditKwh: Number(this.form.openingCreditKwh) || 0,
      adjustedCreditKwh: Number(this.form.adjustedCreditKwh) || 0,
      closingCreditKwh:
        this.form.closingCreditKwh !== null && this.form.closingCreditKwh !== undefined
          ? Number(this.form.closingCreditKwh)
          : undefined,
    });
  }

  async submit(): Promise<void> {
    if (!this.form.period.trim()) {
      this.errorMsg.set('Billing period label is required (e.g. November 2026).');
      return;
    }

    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      await this.adminService.saveBill(this.consumerNumber, {
        id: this.initialBill?.id,
        createdAt: this.initialBill?.createdAt,
        period: this.form.period.trim(),
        periodStart: this.form.periodStart,
        periodEnd: this.form.periodEnd,
        billingDays: Number(this.form.billingDays) || 30,
        tariffCategory: this.form.tariffCategory,
        generationKwh:
          this.form.generationKwh !== null && String(this.form.generationKwh) !== ''
            ? Number(this.form.generationKwh)
            : null,
        importKwh: Number(this.form.importKwh) || 0,
        exportKwh: Number(this.form.exportKwh) || 0,
        openingCreditKwh: Number(this.form.openingCreditKwh) || 0,
        adjustedCreditKwh: Number(this.form.adjustedCreditKwh) || 0,
        closingCreditKwh:
          this.form.closingCreditKwh !== null && String(this.form.closingCreditKwh) !== ''
            ? Number(this.form.closingCreditKwh)
            : undefined,
        billAmount: Number(this.form.billAmount) || 0,
        billNumber: this.form.billNumber.trim() || undefined,
        dueDate: this.form.dueDate.trim() || undefined,
        source: this.form.source,
        needsReview: this.form.needsReview,
        notes: this.form.notes.trim() || undefined,
      });
      this.saved.emit();
      this.close.emit();
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Could not save bill.');
    } finally {
      this.saving.set(false);
    }
  }
}
