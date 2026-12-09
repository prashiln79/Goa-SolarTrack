import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SolarAdminService } from '../../core/solar-admin.service';
import { PendingBillStatus, PendingBillUpload } from '../../core/solar.models';
import { ReviewPendingBillModalComponent } from '../../shared/review-pending-bill-modal.component';

type StatusFilter = 'all' | PendingBillStatus;

@Component({
  selector: 'app-pending-bills',
  standalone: true,
  imports: [FormsModule, RouterLink, ReviewPendingBillModalComponent],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Pending Unparsed Bills</h1>
        <p class="page-subtitle">
          Bills uploaded by mobile users where PDF parsing failed or an image/non-PDF file was attached.
          Open any file to read it manually and save the bill.
        </p>
      </div>
      <div class="page-actions">
        <button
          type="button"
          class="btn btn-secondary"
          [disabled]="adminService.loading()"
          (click)="refresh()"
        >
          Refresh Queue
        </button>
      </div>
    </div>

    @if (actionError()) {
      <div class="alert alert-error" style="margin-bottom: 16px;">{{ actionError() }}</div>
    }

    <div class="card">
      <div class="card-header">
        <div class="filter-tabs">
          <button
            type="button"
            class="tab-btn"
            [class.active]="statusFilter() === 'pending'"
            (click)="statusFilter.set('pending')"
          >
            Pending ({{ countByStatus('pending') }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="statusFilter() === 'added'"
            (click)="statusFilter.set('added')"
          >
            Bill Added ({{ countByStatus('added') }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="statusFilter() === 'dismissed'"
            (click)="statusFilter.set('dismissed')"
          >
            Dismissed ({{ countByStatus('dismissed') }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="statusFilter() === 'all'"
            (click)="statusFilter.set('all')"
          >
            All ({{ adminService.pendingUploads().length }})
          </button>
        </div>

        <input
          class="form-input search-input"
          type="search"
          [ngModel]="searchTerm()"
          (ngModelChange)="searchTerm.set($event)"
          placeholder="Search consumer #, filename, reason…"
        />
      </div>

      @if (filteredUploads().length === 0) {
        <div style="padding: 40px 24px; text-align: center; color: var(--text-muted);">
          @if (statusFilter() === 'pending' && adminService.pendingCount() === 0) {
            <strong style="display: block; color: var(--text-main); margin-bottom: 6px;">
              No pending bills waiting for review
            </strong>
            <span>
              Whenever a mobile user uploads an image, scanned PDF, or unparseable bill, it will appear here automatically.
            </span>
          } @else {
            <span>No uploaded bills match the selected filter.</span>
          }
        </div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Uploaded</th>
                <th>Consumer</th>
                <th>Uploaded Document</th>
                <th>Failure / Reason</th>
                <th>Partial Data</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (item of filteredUploads(); track item.id) {
                <tr>
                  <td>
                    <div style="font-weight: 600; font-size: 0.84rem;">{{ formatDate(item.createdAt) }}</div>
                    <div style="font-size: 0.76rem; color: var(--text-muted);">{{ formatTime(item.createdAt) }}</div>
                  </td>

                  <td>
                    @if (item.consumerNumber && item.consumerNumber !== 'unknown') {
                      <a
                        class="mono"
                        style="font-weight: 700; color: var(--primary-dark); text-decoration: underline;"
                        [routerLink]="['/consumers', item.consumerNumber]"
                      >
                        {{ item.consumerNumber }}
                      </a>
                    } @else {
                      <span class="badge badge-warning">Unknown Consumer</span>
                    }
                    @if (item.consumerName) {
                      <div style="font-size: 0.78rem; color: var(--text-muted);">{{ item.consumerName }}</div>
                    }
                  </td>

                  <td>
                    <div style="font-weight: 600; max-width: 240px; word-break: break-word;">
                      {{ item.fileName }}
                    </div>
                    <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 2px;">
                      <span class="mono">{{ item.mimeType }}</span> · {{ formatBytes(item.fileSizeBytes) }}
                      @if (item.chunkCount > 0) {
                        · {{ item.chunkCount }} chunks
                      }
                    </div>
                  </td>

                  <td style="max-width: 280px;">
                    <div style="font-size: 0.83rem; color: var(--text-sub);">{{ item.failureReason }}</div>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px;">
                      @if (item.diagnostics?.isScannedOrImageOnly) {
                        <span class="badge badge-warning">Scanned PDF</span>
                      }
                      @if (item.diagnostics?.isEncrypted) {
                        <span class="badge badge-danger">Encrypted</span>
                      }
                      @if (item.diagnostics?.fieldsDetected !== undefined) {
                        <span class="badge badge-neutral">{{ item.diagnostics?.fieldsDetected }} fields</span>
                      }
                    </div>
                  </td>

                  <td>
                    @if (item.partialData?.periodLabel || item.partialData?.netPayableInr !== undefined) {
                      <div style="font-size: 0.82rem;">
                        @if (item.partialData?.periodLabel) {
                          <div><strong>Period:</strong> {{ item.partialData?.periodLabel }}</div>
                        }
                        @if (item.partialData?.netPayableInr !== undefined) {
                          <div><strong>Bill:</strong> ₹{{ item.partialData?.netPayableInr }}</div>
                        }
                      </div>
                    } @else {
                      <span style="color: var(--text-muted); font-size: 0.8rem;">None</span>
                    }
                  </td>

                  <td>
                    @if (item.status === 'pending') {
                      <span class="badge badge-warning">Pending Review</span>
                    } @else if (item.status === 'added') {
                      <span class="badge badge-success">Bill Added</span>
                    } @else {
                      <span class="badge badge-neutral">Dismissed</span>
                    }
                  </td>

                  <td>
                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        (click)="openReview(item)"
                      >
                        {{ item.status === 'pending' ? 'Review & Add' : 'Inspect' }}
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        (click)="download(item)"
                      >
                        Download
                      </button>
                      @if (item.status === 'pending') {
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          [disabled]="adminService.mutating()"
                          (click)="setStatus(item.id, 'dismissed')"
                        >
                          Dismiss
                        </button>
                      } @else if (item.status === 'dismissed') {
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          [disabled]="adminService.mutating()"
                          (click)="setStatus(item.id, 'pending')"
                        >
                          Reopen
                        </button>
                      }
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        [disabled]="adminService.mutating()"
                        (click)="deleteItem(item)"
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

    <app-review-pending-bill-modal
      [open]="reviewOpen()"
      [upload]="selectedUpload()"
      (close)="reviewOpen.set(false)"
      (saved)="onSaved()"
    />
  `,
  styles: [`
    .filter-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .tab-btn {
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: #ffffff;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-sub);
      cursor: pointer;
    }

    .tab-btn.active {
      background: var(--primary-light);
      color: var(--primary-dark);
      border-color: var(--primary-border);
    }
  `],
})
export class PendingBillsComponent {
  readonly adminService = inject(SolarAdminService);

  readonly statusFilter = signal<StatusFilter>('pending');
  readonly searchTerm = signal('');
  readonly actionError = signal<string | null>(null);
  readonly reviewOpen = signal(false);
  readonly selectedUpload = signal<PendingBillUpload | null>(null);

  readonly filteredUploads = computed(() => {
    const filter = this.statusFilter();
    const q = this.searchTerm().trim().toLowerCase();
    return this.adminService.pendingUploads().filter((item) => {
      if (filter !== 'all' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.consumerNumber.toLowerCase().includes(q) ||
        (item.consumerName || '').toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.failureReason.toLowerCase().includes(q)
      );
    });
  });

  countByStatus(status: PendingBillStatus): number {
    return this.adminService.pendingUploads().filter((u) => u.status === status).length;
  }

  async refresh(): Promise<void> {
    this.actionError.set(null);
    try {
      await this.adminService.loadPendingUploads();
    } catch (err: unknown) {
      this.actionError.set((err as { message?: string })?.message || 'Could not refresh queue.');
    }
  }

  openReview(item: PendingBillUpload): void {
    this.selectedUpload.set(item);
    this.reviewOpen.set(true);
  }

  async download(item: PendingBillUpload): Promise<void> {
    this.actionError.set(null);
    try {
      await this.adminService.downloadPendingUploadFile(item);
    } catch (err: unknown) {
      this.actionError.set((err as { message?: string })?.message || 'Could not download file.');
    }
  }

  async setStatus(id: string, status: PendingBillStatus): Promise<void> {
    this.actionError.set(null);
    try {
      await this.adminService.updatePendingUploadStatus(id, status);
    } catch (err: unknown) {
      this.actionError.set((err as { message?: string })?.message || 'Could not update status.');
    }
  }

  async deleteItem(item: PendingBillUpload): Promise<void> {
    if (!confirm(`Permanently delete uploaded file "${item.fileName}"?`)) {
      return;
    }
    this.actionError.set(null);
    try {
      await this.adminService.deletePendingUpload(item.id);
    } catch (err: unknown) {
      this.actionError.set((err as { message?: string })?.message || 'Could not delete upload.');
    }
  }

  onSaved(): void {
    this.actionError.set(null);
  }

  formatDate(ms: number): string {
    return new Date(ms).toLocaleDateString();
  }

  formatTime(ms: number): string {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
}
