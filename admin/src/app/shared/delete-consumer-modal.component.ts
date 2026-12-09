import { Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SolarAdminService } from '../core/solar-admin.service';
import { ConsumerSummary } from '../core/solar.models';

@Component({
  selector: 'app-delete-consumer-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (open && consumer) {
      <div class="modal-backdrop" (click)="close.emit()">
        <div class="modal-dialog modal-sm" (click)="$event.stopPropagation()">
          <div class="modal-header" style="background: #fef2f2; border-bottom-color: #fecaca;">
            <h3 class="modal-title" style="color: #991b1b;">Delete Consumer</h3>
            <button type="button" class="btn btn-secondary btn-sm" (click)="close.emit()">Close</button>
          </div>

          <form (ngSubmit)="confirmDelete()">
            <div class="modal-body">
              @if (errorMsg()) {
                <div class="alert alert-error">{{ errorMsg() }}</div>
              }

              <div class="alert alert-warning">
                Permanently deletes <strong>{{ consumer.profile.systemName }}</strong>
                (<span class="mono">{{ consumer.profile.consumerNumber }}</span>),
                <strong>{{ consumer.bills.length }}</strong> bill(s), and
                <strong>{{ consumer.cleanings.length }}</strong> maintenance log(s) from Firestore.
              </div>

              <div class="form-field">
                <label class="form-label">
                  Type <span class="mono">{{ consumer.profile.consumerNumber }}</span> to confirm
                </label>
                <input
                  class="form-input mono"
                  name="confirmConsumerNumber"
                  [(ngModel)]="confirmInput"
                  placeholder="{{ consumer.profile.consumerNumber }}"
                  autocomplete="off"
                />
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" (click)="close.emit()">Cancel</button>
              <button
                type="submit"
                class="btn btn-danger"
                [disabled]="confirmInput.trim() !== consumer.profile.consumerNumber || deleting()"
              >
                {{ deleting() ? 'Deleting...' : 'Delete Consumer' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class DeleteConsumerModalComponent implements OnChanges {
  private readonly adminService = inject(SolarAdminService);

  @Input() open = false;
  @Input() consumer: ConsumerSummary | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() deleted = new EventEmitter<string>();

  confirmInput = '';
  readonly deleting = signal(false);
  readonly errorMsg = signal<string | null>(null);

  ngOnChanges(): void {
    if (this.open) {
      this.confirmInput = '';
      this.errorMsg.set(null);
    }
  }

  async confirmDelete(): Promise<void> {
    if (!this.consumer) return;
    const cNum = this.consumer.profile.consumerNumber;
    if (this.confirmInput.trim() !== cNum) return;

    this.deleting.set(true);
    this.errorMsg.set(null);
    try {
      await this.adminService.deleteConsumerCascade(cNum);
      this.deleted.emit(cNum);
      this.close.emit();
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Failed to delete consumer from Firestore.');
    } finally {
      this.deleting.set(false);
    }
  }
}
