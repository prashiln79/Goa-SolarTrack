import { Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SolarAdminService } from '../core/solar-admin.service';
import { SystemProfile } from '../core/solar.models';

@Component({
  selector: 'app-consumer-profile-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (open) {
      <div class="modal-backdrop" (click)="close.emit()">
        <div class="modal-dialog" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3 class="modal-title">
              {{ mode === 'create' ? 'Add Solar Consumer' : 'Edit Consumer Profile' }}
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
                  <label class="form-label">EDG Consumer Number *</label>
                  <input
                    class="form-input mono"
                    name="consumerNumber"
                    [(ngModel)]="form.consumerNumber"
                    [readonly]="mode === 'edit'"
                    placeholder="e.g. 60007315413"
                    required
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">System Name *</label>
                  <input
                    class="form-input"
                    name="systemName"
                    [(ngModel)]="form.systemName"
                    placeholder="e.g. Panaji Rooftop 5.3kW"
                    required
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Capacity (kW) *</label>
                  <input
                    class="form-input"
                    type="number"
                    step="0.1"
                    min="0.1"
                    name="capacityKw"
                    [(ngModel)]="form.capacityKw"
                    required
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Location</label>
                  <input
                    class="form-input"
                    name="location"
                    [(ngModel)]="form.location"
                    placeholder="Panaji, Goa"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Taluka</label>
                  <input
                    class="form-input"
                    name="taluka"
                    [(ngModel)]="form.taluka"
                    placeholder="Tiswadi / Bardez / Salcete"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Tariff Category</label>
                  <input
                    class="form-input"
                    name="tariffCategory"
                    [(ngModel)]="form.tariffCategory"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Installation Date</label>
                  <input
                    class="form-input"
                    type="date"
                    name="installationDate"
                    [(ngModel)]="form.installationDate"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">System Cost (INR)</label>
                  <input
                    class="form-input"
                    type="number"
                    min="0"
                    name="systemCostInr"
                    [(ngModel)]="form.systemCostInr"
                    placeholder="300000"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">APPC Settlement Rate (₹/kWh)</label>
                  <input
                    class="form-input"
                    type="number"
                    step="0.01"
                    min="0"
                    name="settlementRateInr"
                    [(ngModel)]="form.settlementRateInr"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Panel Count</label>
                  <input
                    class="form-input"
                    type="number"
                    min="1"
                    name="panelCount"
                    [(ngModel)]="form.panelCount"
                    placeholder="e.g. 10"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Inverter Make / Model</label>
                  <input
                    class="form-input"
                    name="inverterModel"
                    [(ngModel)]="form.inverterModel"
                    placeholder="e.g. Growatt / Havells 5kW"
                  />
                </div>

                <div class="form-field">
                  <label class="form-label">Last Cleaned Date</label>
                  <input
                    class="form-input"
                    type="date"
                    name="lastCleanedDate"
                    [(ngModel)]="form.lastCleanedDate"
                  />
                </div>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" (click)="close.emit()">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Saving...' : mode === 'create' ? 'Create Consumer' : 'Save Profile' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class ConsumerProfileModalComponent implements OnChanges {
  private readonly adminService = inject(SolarAdminService);

  @Input() open = false;
  @Input() mode: 'create' | 'edit' = 'create';
  @Input() initialProfile: SystemProfile | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() saved = new EventEmitter<string>();

  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);

  form = this.createEmptyForm();

  ngOnChanges(): void {
    if (!this.open) return;
    this.errorMsg.set(null);
    if (this.mode === 'edit' && this.initialProfile) {
      this.form = {
        consumerNumber: this.initialProfile.consumerNumber,
        systemName: this.initialProfile.systemName || '',
        capacityKw: this.initialProfile.capacityKw || 5.0,
        location: this.initialProfile.location || 'Goa, India',
        taluka: this.initialProfile.taluka || '',
        tariffCategory: this.initialProfile.tariffCategory || 'LTDS-II-SOLAR',
        installationDate: this.initialProfile.installationDate || new Date().toISOString().split('T')[0],
        systemCostInr: this.initialProfile.systemCostInr ?? null,
        settlementRateInr: this.initialProfile.settlementRateInr ?? 3.5,
        panelCount: this.initialProfile.panelCount ?? null,
        inverterModel: this.initialProfile.inverterModel || '',
        lastCleanedDate: this.initialProfile.lastCleanedDate || '',
      };
    } else {
      this.form = this.createEmptyForm();
    }
  }

  private createEmptyForm() {
    return {
      consumerNumber: '',
      systemName: '',
      capacityKw: 5.0,
      location: 'Goa, India',
      taluka: '',
      tariffCategory: 'LTDS-II-SOLAR',
      installationDate: new Date().toISOString().split('T')[0],
      systemCostInr: null as number | null,
      settlementRateInr: 3.5,
      panelCount: null as number | null,
      inverterModel: '',
      lastCleanedDate: '',
    };
  }

  async submit(): Promise<void> {
    const cNum = this.form.consumerNumber.trim();
    if (!cNum) {
      this.errorMsg.set('Consumer number is required.');
      return;
    }

    const payload: SystemProfile = {
      id: cNum,
      consumerNumber: cNum,
      systemName: this.form.systemName.trim() || `Consumer ${cNum}`,
      capacityKw: Number(this.form.capacityKw) || 5.0,
      location: this.form.location.trim() || 'Goa, India',
      taluka: this.form.taluka.trim() || undefined,
      tariffCategory: this.form.tariffCategory.trim() || 'LTDS-II-SOLAR',
      installationDate: this.form.installationDate || new Date().toISOString().split('T')[0],
      systemCostInr:
        this.form.systemCostInr !== null && Number(this.form.systemCostInr) > 0
          ? Number(this.form.systemCostInr)
          : undefined,
      settlementRateInr: Number(this.form.settlementRateInr) || 3.5,
      panelCount:
        this.form.panelCount !== null && Number(this.form.panelCount) > 0
          ? Number(this.form.panelCount)
          : undefined,
      inverterModel: this.form.inverterModel.trim() || undefined,
      lastCleanedDate: this.form.lastCleanedDate.trim() || undefined,
    };

    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      if (this.mode === 'create') {
        await this.adminService.createConsumer(payload);
      } else {
        await this.adminService.saveProfile(cNum, payload);
      }
      this.saved.emit(cNum);
      this.close.emit();
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Could not save consumer profile.');
    } finally {
      this.saving.set(false);
    }
  }
}
