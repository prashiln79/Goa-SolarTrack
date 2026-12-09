import { Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SolarAdminService } from '../core/solar-admin.service';
import { CleaningEvent } from '../core/solar.models';

@Component({
  selector: 'app-cleaning-form-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (open) {
      <div class="modal-backdrop" (click)="close.emit()">
        <div class="modal-dialog modal-sm" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3 class="modal-title">
              {{ initialEvent ? 'Edit Maintenance Record' : 'Log Maintenance (' + consumerNumber + ')' }}
            </h3>
            <button type="button" class="btn btn-secondary btn-sm" (click)="close.emit()">Close</button>
          </div>

          <form (ngSubmit)="submit()">
            <div class="modal-body">
              @if (errorMsg()) {
                <div class="alert alert-error">{{ errorMsg() }}</div>
              }

              <div class="form-grid">
                <div class="form-field full-width">
                  <label class="form-label">Maintenance Task / Provider Tag *</label>
                  <select class="form-select" name="provider" [(ngModel)]="form.provider">
                    <option value="Panel wash">Panel wash (30-day cycle)</option>
                    <option value="Inverter check">Inverter check (60-day cycle)</option>
                    <option value="Roof inspection">Roof inspection (180-day cycle)</option>
                    <option value="Self-cleaned">Self-cleaned</option>
                    <option value="Vendor service">Vendor service</option>
                  </select>
                </div>

                <div class="form-field">
                  <label class="form-label">Date *</label>
                  <input class="form-input" type="date" name="date" [(ngModel)]="form.date" required />
                </div>

                <div class="form-field">
                  <label class="form-label">Cost (₹)</label>
                  <input class="form-input" type="number" min="0" step="1" name="cost" [(ngModel)]="form.cost" />
                </div>

                <div class="form-field full-width">
                  <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 0.85rem;">
                    <input type="checkbox" name="skipped" [(ngModel)]="form.skipped" />
                    <span>Mark as skipped / rain-cleaned</span>
                  </label>
                </div>

                <div class="form-field full-width">
                  <label class="form-label">Notes</label>
                  <textarea
                    class="form-textarea"
                    rows="2"
                    name="notes"
                    [(ngModel)]="form.notes"
                    placeholder="e.g. Cleaned dust buildup before dry season"
                  ></textarea>
                </div>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" (click)="close.emit()">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Saving...' : 'Save Record' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class CleaningFormModalComponent implements OnChanges {
  private readonly adminService = inject(SolarAdminService);

  @Input() open = false;
  @Input() consumerNumber = '';
  @Input() initialEvent: CleaningEvent | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);

  form = {
    provider: 'Panel wash',
    date: new Date().toISOString().split('T')[0],
    cost: 0,
    skipped: false,
    notes: '',
  };

  ngOnChanges(): void {
    if (!this.open) return;
    this.errorMsg.set(null);
    if (this.initialEvent) {
      this.form = {
        provider: this.initialEvent.provider || 'Panel wash',
        date: this.initialEvent.date,
        cost: this.initialEvent.cost ?? 0,
        skipped: Boolean(this.initialEvent.skipped),
        notes: this.initialEvent.notes || '',
      };
    } else {
      this.form = {
        provider: 'Panel wash',
        date: new Date().toISOString().split('T')[0],
        cost: 0,
        skipped: false,
        notes: '',
      };
    }
  }

  async submit(): Promise<void> {
    if (!this.form.date) {
      this.errorMsg.set('Date is required.');
      return;
    }

    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      await this.adminService.saveCleaningEvent(this.consumerNumber, {
        id: this.initialEvent?.id,
        createdAt: this.initialEvent?.createdAt,
        provider: this.form.provider,
        date: this.form.date,
        cost: Number(this.form.cost) || 0,
        skipped: this.form.skipped,
        notes: this.form.notes.trim() || undefined,
      });
      this.saved.emit();
      this.close.emit();
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Could not save maintenance event.');
    } finally {
      this.saving.set(false);
    }
  }
}
