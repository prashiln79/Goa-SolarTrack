import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { SolarAdminService } from '../core/solar-admin.service';
import {
  BillSource,
  PendingBillUpload,
  computeDerivedBillFields,
} from '../core/solar.models';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

@Component({
  selector: 'app-review-pending-bill-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (open && upload) {
      <div class="modal-backdrop" (click)="close.emit()">
        <div class="modal-dialog review-dialog" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div>
              <h3 class="modal-title">Review Unparsed Bill — {{ upload.fileName }}</h3>
              <div class="review-sub">
                Uploaded {{ formatDateTime(upload.createdAt) }} ·
                {{ formatBytes(upload.fileSizeBytes) }} ·
                <span class="mono">{{ upload.mimeType }}</span>
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" (click)="close.emit()">Close</button>
          </div>

          <div class="modal-body review-body">
            <div class="review-split">
              <!-- LEFT: Document Preview + Diagnostics -->
              <div class="preview-pane">
                <div class="alert alert-warning" style="margin-bottom: 12px;">
                  <strong>Why parser failed:</strong> {{ upload.failureReason }}
                  @if (upload.diagnostics) {
                    <div class="diag-pills">
                      <span class="badge" [class.badge-info]="upload.diagnostics.isPdf" [class.badge-warning]="!upload.diagnostics.isPdf">
                        {{ upload.diagnostics.isPdf ? 'PDF' : 'Non-PDF / Image' }}
                      </span>
                      @if (upload.diagnostics.isScannedOrImageOnly) {
                        <span class="badge badge-warning">Scanned / Image-Only</span>
                      }
                      @if (upload.diagnostics.isEncrypted) {
                        <span class="badge badge-danger">Encrypted</span>
                      }
                      @if (upload.diagnostics.fieldsDetected !== undefined) {
                        <span class="badge badge-neutral">
                          {{ upload.diagnostics.fieldsDetected }} fields auto-detected
                        </span>
                      }
                    </div>
                  }
                </div>

                <div class="preview-toolbar">
                  <span style="font-size: 0.82rem; font-weight: 700; color: var(--text-sub);">
                    Original Bill Preview
                  </span>
                  <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    @if (rawObjectUrl()) {
                      <a
                        class="btn btn-secondary btn-sm"
                        [href]="rawObjectUrl()"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in New Tab
                      </a>
                    }
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      [disabled]="loadingFile()"
                      (click)="downloadOriginal()"
                    >
                      Download File
                    </button>
                  </div>
                </div>

                <div class="preview-frame-wrap">
                  @if (loadingFile()) {
                    <div class="preview-placeholder">
                      Loading original bill from Firestore…
                    </div>
                  } @else if (fileError()) {
                    <div class="preview-placeholder" style="color: var(--danger);">
                      {{ fileError() }}
                    </div>
                  } @else if (safePreviewUrl() && isPdf()) {
                    <iframe
                      class="pdf-iframe"
                      [src]="safePreviewUrl()!"
                      title="Uploaded Bill PDF"
                    ></iframe>
                  } @else if (safePreviewUrl() && isImage()) {
                    <div class="img-scroll">
                      <img [src]="safePreviewUrl()!" [alt]="upload.fileName" class="bill-image" />
                    </div>
                  } @else {
                    <div class="preview-placeholder">
                      Inline preview is unavailable for <span class="mono">{{ upload.mimeType }}</span>.
                      Use <strong>Download File</strong> above to open it on your computer.
                    </div>
                  }
                </div>

                @if (upload.extractedTextSample) {
                  <details class="extracted-sample">
                    <summary>View extracted PDF text snippet ({{ upload.diagnostics?.textExtractionLength || upload.extractedTextSample.length }} chars)</summary>
                    <pre class="sample-pre">{{ upload.extractedTextSample }}</pre>
                  </details>
                }
              </div>

              <!-- RIGHT: Pre-filled Bill Entry Form -->
              <form class="entry-pane" (ngSubmit)="submit()">
                @if (errorMsg()) {
                  <div class="alert alert-error" style="margin-bottom: 12px;">{{ errorMsg() }}</div>
                }

                <div class="form-grid">
                  <div class="form-field form-grid-full">
                    <label class="form-label">Consumer Number *</label>
                    <input
                      class="form-input mono"
                      name="consumerNumber"
                      list="known-consumers-list"
                      [(ngModel)]="consumerNumberInput"
                      placeholder="Enter consumer number (e.g. 1234567890)"
                      required
                    />
                    <datalist id="known-consumers-list">
                      @for (c of adminService.consumers(); track c.profile.consumerNumber) {
                        <option [value]="c.profile.consumerNumber">
                          {{ c.profile.systemName }} ({{ c.profile.consumerNumber }})
                        </option>
                      }
                    </datalist>
                    @if (matchedConsumer(); as mc) {
                      <div class="consumer-hint">
                        <span>Matched: <strong>{{ mc.profile.systemName }}</strong> ({{ mc.bills.length }} bills)</span>
                        @if (mc.latestClosingCreditKwh !== null) {
                          <button
                            type="button"
                            class="hint-btn"
                            (click)="applyOpeningCredit(mc.latestClosingCreditKwh!)"
                          >
                            Use latest closing credit ({{ mc.latestClosingCreditKwh }} kWh)
                          </button>
                        }
                      </div>
                    }
                  </div>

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
                    <label class="form-label">Payable Bill Amount (₹) *</label>
                    <input
                      class="form-input"
                      type="number"
                      step="0.01"
                      min="0"
                      name="billAmount"
                      [(ngModel)]="form.billAmount"
                      required
                    />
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
                    <label class="form-label">Tariff Category</label>
                    <input class="form-input" name="tariffCategory" [(ngModel)]="form.tariffCategory" />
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
                    <label class="form-label">Solar Generation (kWh)</label>
                    <input class="form-input" type="number" step="0.1" min="0" name="generationKwh" [(ngModel)]="form.generationKwh" placeholder="Optional" />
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
                    <label class="form-label">Closing Bank Credit (kWh)</label>
                    <input class="form-input" type="number" step="0.1" min="0" name="closingCreditKwh" [(ngModel)]="form.closingCreditKwh" placeholder="Auto if blank" />
                  </div>

                  <div class="form-field">
                    <label class="form-label">Bill Number</label>
                    <input class="form-input" name="billNumber" [(ngModel)]="form.billNumber" placeholder="Optional" />
                  </div>

                  <div class="form-field">
                    <label class="form-label">Due Date</label>
                    <input class="form-input" type="date" name="dueDate" [(ngModel)]="form.dueDate" />
                  </div>

                  <div class="form-field form-grid-full">
                    <label class="form-label">Admin Notes</label>
                    <textarea
                      class="form-textarea"
                      name="notes"
                      rows="2"
                      [(ngModel)]="form.notes"
                      placeholder="Manually verified from uploaded bill"
                    ></textarea>
                  </div>
                </div>

                @if (previewDerived(); as calc) {
                  <div class="preview-strip">
                    <span><strong>Avail. Bank:</strong> {{ calc.availableCreditKwh }} kWh</span>
                    <span><strong>Adjusted:</strong> {{ calc.adjustedCreditKwh }} kWh</span>
                    <span><strong>Closing Bank:</strong> {{ calc.closingCreditKwh }} kWh</span>
                    <span><strong>Net Billed Import:</strong> {{ calc.netBilledImportKwh }} kWh</span>
                  </div>
                }

                <div class="entry-actions">
                  @if (upload.status === 'pending') {
                    <button
                      type="button"
                      class="btn btn-secondary"
                      [disabled]="saving()"
                      (click)="dismiss()"
                    >
                      Dismiss Upload
                    </button>
                  }
                  <div style="display: flex; gap: 10px; margin-left: auto;">
                    <button type="button" class="btn btn-secondary" (click)="close.emit()">Cancel</button>
                    <button type="submit" class="btn btn-primary" [disabled]="saving()">
                      {{ saving() ? 'Saving Bill…' : 'Save Bill & Mark Added' }}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .review-dialog {
      max-width: 1180px;
      width: 96vw;
    }

    .review-sub {
      font-size: 0.8rem;
      color: var(--text-muted);
      margin-top: 3px;
    }

    .review-body {
      padding: 18px 22px;
    }

    .review-split {
      display: grid;
      grid-template-columns: 1.08fr 1fr;
      gap: 20px;
      align-items: start;
    }

    .diag-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }

    .preview-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }

    .preview-frame-wrap {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: #f1f5f9;
      overflow: hidden;
      height: 490px;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .pdf-iframe {
      width: 100%;
      height: 100%;
      border: none;
      background: #ffffff;
    }

    .img-scroll {
      width: 100%;
      height: 100%;
      overflow: auto;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 12px;
    }

    .bill-image {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      box-shadow: var(--shadow-sm);
    }

    .preview-placeholder {
      padding: 24px;
      text-align: center;
      font-size: 0.88rem;
      color: var(--text-sub);
      line-height: 1.5;
    }

    .extracted-sample {
      margin-top: 10px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 8px 12px;
      background: #f8fafc;
      font-size: 0.8rem;
    }

    .extracted-sample summary {
      cursor: pointer;
      font-weight: 700;
      color: var(--text-sub);
    }

    .sample-pre {
      margin: 8px 0 0;
      max-height: 150px;
      overflow: auto;
      font-size: 0.75rem;
      white-space: pre-wrap;
      word-break: break-word;
      color: var(--text-main);
    }

    .consumer-hint {
      margin-top: 6px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      font-size: 0.78rem;
      color: var(--text-sub);
    }

    .hint-btn {
      background: var(--primary-light);
      color: var(--primary-dark);
      border: 1px solid var(--primary-border);
      border-radius: 6px;
      padding: 2px 8px;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
    }

    .preview-strip {
      margin-top: 12px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: #fff7ed;
      border: 1px solid var(--primary-border);
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 0.8rem;
      color: #9a3412;
    }

    .entry-actions {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    @media (max-width: 960px) {
      .review-split {
        grid-template-columns: 1fr;
      }

      .preview-frame-wrap {
        height: 360px;
      }
    }
  `],
})
export class ReviewPendingBillModalComponent implements OnChanges, OnDestroy {
  readonly adminService = inject(SolarAdminService);
  private readonly sanitizer = inject(DomSanitizer);

  @Input() open = false;
  @Input() upload: PendingBillUpload | null = null;
  @Output() close = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  readonly loadingFile = signal(false);
  readonly fileError = signal<string | null>(null);
  readonly rawObjectUrl = signal<string | null>(null);
  readonly safePreviewUrl = signal<SafeResourceUrl | null>(null);

  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);

  consumerNumberInput = '';
  form = this.createEmptyForm();

  private activeLoadToken = 0;

  ngOnChanges(): void {
    this.errorMsg.set(null);
    if (!this.open || !this.upload) {
      this.cleanupObjectUrl();
      return;
    }

    this.prefillFromUpload(this.upload);
    void this.loadFilePreview(this.upload);
  }

  ngOnDestroy(): void {
    this.cleanupObjectUrl();
  }

  private cleanupObjectUrl(): void {
    const prev = this.rawObjectUrl();
    if (prev) {
      URL.revokeObjectURL(prev);
      this.rawObjectUrl.set(null);
      this.safePreviewUrl.set(null);
    }
  }

  private async loadFilePreview(upload: PendingBillUpload): Promise<void> {
    const token = ++this.activeLoadToken;
    this.cleanupObjectUrl();
    this.loadingFile.set(true);
    this.fileError.set(null);
    try {
      const loaded = await this.adminService.loadPendingUploadFile(upload);
      if (token !== this.activeLoadToken || !this.open) {
        URL.revokeObjectURL(loaded.objectUrl);
        return;
      }
      this.rawObjectUrl.set(loaded.objectUrl);
      this.safePreviewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(loaded.objectUrl));
    } catch (err: unknown) {
      if (token === this.activeLoadToken) {
        this.fileError.set((err as { message?: string })?.message || 'Could not load uploaded file.');
      }
    } finally {
      if (token === this.activeLoadToken) {
        this.loadingFile.set(false);
      }
    }
  }

  private prefillFromUpload(u: PendingBillUpload): void {
    const partial = u.partialData;
    const rawConsumer = (partial?.consumerNumber || u.consumerNumber || '').trim();
    this.consumerNumberInput = rawConsumer.toLowerCase() === 'unknown' ? '' : rawConsumer;

    const now = new Date();
    const year = partial?.billingYear ?? now.getFullYear();
    const monthIdx =
      partial?.billingMonth !== undefined && partial.billingMonth >= 0 && partial.billingMonth <= 11
        ? partial.billingMonth
        : now.getMonth();
    const mm = String(monthIdx + 1).padStart(2, '0');
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();

    const period = partial?.periodLabel || `${MONTH_NAMES[monthIdx]} ${year}`;
    this.form = {
      period,
      periodStart: `${year}-${mm}-01`,
      periodEnd: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
      billingDays: lastDay,
      tariffCategory: this.matchedConsumer()?.profile.tariffCategory || 'LTDS-II-SOLAR',
      generationKwh: null as number | null,
      importKwh: partial?.importKwh ?? 0,
      exportKwh: partial?.exportKwh ?? 0,
      openingCreditKwh: this.matchedConsumer()?.latestClosingCreditKwh ?? 0,
      adjustedCreditKwh: 0,
      closingCreditKwh: partial?.bankedUnitsEndOfMonth ?? (null as number | null),
      billAmount: partial?.netPayableInr ?? 0,
      billNumber: '',
      dueDate: partial?.dueDate ?? '',
      demandCharges: partial?.fixedChargesInr ?? (null as number | null),
      fppca: partial?.energyChargesInr ?? (null as number | null),
      source: 'manual' as BillSource,
      notes: `Manually added from uploaded file (${u.fileName})`,
    };
  }

  private createEmptyForm() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
    return {
      period: `${MONTH_NAMES[now.getMonth()]} ${y}`,
      periodStart: `${y}-${m}-01`,
      periodEnd: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
      billingDays: lastDay,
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
      demandCharges: null as number | null,
      fppca: null as number | null,
      source: 'manual' as BillSource,
      notes: '',
    };
  }

  matchedConsumer() {
    const key = this.consumerNumberInput.trim();
    if (!key) return null;
    return this.adminService.consumers().find((c) => c.profile.consumerNumber === key) ?? null;
  }

  applyOpeningCredit(credit: number): void {
    this.form.openingCreditKwh = credit;
  }

  isPdf(): boolean {
    if (!this.upload) return false;
    return (
      this.upload.mimeType === 'application/pdf' ||
      this.upload.fileName.toLowerCase().endsWith('.pdf')
    );
  }

  isImage(): boolean {
    if (!this.upload) return false;
    return (
      this.upload.mimeType.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp)$/i.test(this.upload.fileName)
    );
  }

  previewDerived() {
    return computeDerivedBillFields({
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
    });
  }

  async downloadOriginal(): Promise<void> {
    if (!this.upload) return;
    try {
      await this.adminService.downloadPendingUploadFile(this.upload);
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Could not download file.');
    }
  }

  async dismiss(): Promise<void> {
    if (!this.upload) return;
    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      await this.adminService.updatePendingUploadStatus(this.upload.id, 'dismissed');
      this.saved.emit();
      this.close.emit();
    } catch (err: unknown) {
      this.errorMsg.set((err as { message?: string })?.message || 'Could not dismiss upload.');
    } finally {
      this.saving.set(false);
    }
  }

  async submit(): Promise<void> {
    if (!this.upload) return;
    const cNum = this.consumerNumberInput.trim();
    if (!cNum || cNum.toLowerCase() === 'unknown') {
      this.errorMsg.set('Please enter the valid EDG Consumer Number before saving.');
      return;
    }
    if (!this.form.period.trim()) {
      this.errorMsg.set('Billing period label is required (e.g. November 2026).');
      return;
    }

    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      await this.adminService.resolvePendingUpload(this.upload, cNum, {
        period: this.form.period.trim(),
        periodStart: this.form.periodStart,
        periodEnd: this.form.periodEnd,
        billingDays: Number(this.form.billingDays) || 30,
        tariffCategory: this.form.tariffCategory.trim() || 'LTDS-II-SOLAR',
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
        demandCharges:
          this.form.demandCharges !== null && String(this.form.demandCharges) !== ''
            ? Number(this.form.demandCharges)
            : undefined,
        fppca:
          this.form.fppca !== null && String(this.form.fppca) !== ''
            ? Number(this.form.fppca)
            : undefined,
        source: this.form.source,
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

  formatDateTime(ms: number): string {
    return new Date(ms).toLocaleString();
  }

  formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
}
