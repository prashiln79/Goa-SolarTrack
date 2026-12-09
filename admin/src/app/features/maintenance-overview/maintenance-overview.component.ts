import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SolarAdminService } from '../../core/solar-admin.service';
import { FlatCleaningRow, formatInr } from '../../core/solar.models';
import { CleaningFormModalComponent } from '../../shared/cleaning-form-modal.component';

@Component({
  selector: 'app-maintenance-overview',
  standalone: true,
  imports: [FormsModule, RouterLink, CleaningFormModalComponent],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Maintenance & Care Board</h1>
        <p class="page-subtitle">Monitor overdue solar care schedules across consumers and manage service logs.</p>
      </div>
    </div>

    @if (consumersWithOverdue().length > 0) {
      <div class="card" style="margin-bottom: 20px; border-color: #fecaca;">
        <div class="card-header" style="background: #fef2f2; border-bottom-color: #fecaca;">
          <h2 class="card-title" style="color: #991b1b;">
            Systems with Overdue Maintenance ({{ consumersWithOverdue().length }})
          </h2>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Consumer</th>
                <th>Overdue Tasks</th>
                <th>Quick Log</th>
              </tr>
            </thead>
            <tbody>
              @for (c of consumersWithOverdue(); track c.profile.consumerNumber) {
                <tr>
                  <td>
                    <a [routerLink]="['/consumers', c.profile.consumerNumber]" class="mono link-primary">
                      {{ c.profile.consumerNumber }}
                    </a>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">{{ c.profile.systemName }}</div>
                  </td>
                  <td>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                      @for (task of c.careSchedule; track task.id) {
                        @if (task.dueSeverity === 'overdue') {
                          <span class="badge badge-danger">
                            {{ task.title }} ({{ Math.abs(task.diffDays) }}d overdue)
                          </span>
                        }
                      }
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="btn btn-soft btn-sm"
                      (click)="openNewForConsumer(c.profile.consumerNumber)"
                    >
                      + Log Care
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    }

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Maintenance Event History ({{ filteredEvents().length }})</h2>
        <div class="search-toolbar">
          <input
            class="form-input search-input"
            type="search"
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
            placeholder="Search consumer, task type, notes..."
          />
        </div>
      </div>

      @if (filteredEvents().length === 0) {
        <div class="empty-state">
          <div class="empty-state-title">No maintenance events found</div>
          <p>Log maintenance from any consumer's detail page or using "+ Log Care" above.</p>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Consumer</th>
                <th>Task / Provider</th>
                <th>Cost (₹)</th>
                <th>Notes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (row of filteredEvents(); track row.consumerNumber + '_' + row.event.id) {
                <tr>
                  <td style="font-weight: 700;">{{ row.event.date }}</td>
                  <td>
                    <a [routerLink]="['/consumers', row.consumerNumber]" class="mono link-primary">
                      {{ row.consumerNumber }}
                    </a>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">{{ row.systemName }}</div>
                  </td>
                  <td>
                    <span>{{ row.event.provider || 'Panel wash' }}</span>
                    @if (row.event.skipped) {
                      <span class="badge badge-neutral" style="margin-left: 6px;">Skipped</span>
                    }
                  </td>
                  <td>{{ formatInr(row.event.cost ?? 0) }}</td>
                  <td style="color: var(--text-muted);">{{ row.event.notes || '—' }}</td>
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

    <app-cleaning-form-modal
      [open]="modalConsumer() !== null"
      [consumerNumber]="modalConsumer() || ''"
      [initialEvent]="editingEvent()"
      (close)="closeModal()"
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
export class MaintenanceOverviewComponent {
  readonly adminService = inject(SolarAdminService);
  readonly Math = Math;
  readonly formatInr = formatInr;

  readonly searchQuery = signal('');
  readonly modalConsumer = signal<string | null>(null);
  readonly editingEvent = signal<FlatCleaningRow['event'] | null>(null);

  readonly consumersWithOverdue = computed(() =>
    this.adminService.consumers().filter((c) => c.overdueCareCount > 0)
  );

  readonly filteredEvents = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    return this.adminService.allCleanings().filter((row) => {
      if (!q) return true;
      return (
        row.consumerNumber.toLowerCase().includes(q) ||
        row.systemName.toLowerCase().includes(q) ||
        (row.event.provider || '').toLowerCase().includes(q) ||
        (row.event.notes || '').toLowerCase().includes(q) ||
        row.event.date.includes(q)
      );
    });
  });

  openNewForConsumer(cNum: string): void {
    this.editingEvent.set(null);
    this.modalConsumer.set(cNum);
  }

  openEdit(row: FlatCleaningRow): void {
    this.editingEvent.set(row.event);
    this.modalConsumer.set(row.consumerNumber);
  }

  closeModal(): void {
    this.modalConsumer.set(null);
    this.editingEvent.set(null);
  }

  async confirmDelete(row: FlatCleaningRow): Promise<void> {
    const ok = window.confirm(
      `Delete maintenance event on ${row.event.date} for consumer ${row.consumerNumber}?`
    );
    if (!ok) return;
    await this.adminService.deleteCleaningEvent(row.consumerNumber, row.event.id);
  }
}
