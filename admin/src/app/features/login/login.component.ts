import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="login-page">
      <div class="login-card card">
        <div class="login-brand">
          <img src="icon.png" alt="Goa SolarTrack" class="login-icon" />
          <div>
            <span class="badge badge-primary">Admin Console</span>
            <h1 class="login-title">Goa SolarTrack</h1>
          </div>
        </div>

        <p class="login-desc">
          Sign in with an authorized administrator account to manage solar consumer profiles,
          monthly EDG electricity bills, and maintenance logs in Firestore.
        </p>

        @if (auth.authError()) {
          <div class="alert alert-error" style="margin-bottom: 16px;">
            {{ auth.authError() }}
          </div>
        }

        @if (auth.user() && !auth.isAdmin()) {
          <div class="alert alert-warning" style="margin-bottom: 16px;">
            Currently signed in as <strong>{{ auth.user()?.email }}</strong>, which is not authorized
            as an admin. Sign out to try another account.
          </div>
          <button
            type="button"
            class="btn btn-secondary"
            style="width: 100%;"
            (click)="auth.signOutAdmin()"
            [disabled]="auth.loading()"
          >
            Sign Out & Switch Account
          </button>
        } @else {
          <form (ngSubmit)="submitEmailLogin()" class="login-form">
            <div class="form-field">
              <label class="form-label">Admin Email</label>
              <input
                class="form-input"
                type="email"
                name="email"
                [(ngModel)]="email"
                placeholder="prashiln79@gmail.com"
                required
                autocomplete="email"
              />
            </div>

            <div class="form-field">
              <label class="form-label">Password</label>
              <div class="password-wrap">
                <input
                  class="form-input"
                  [type]="showPassword() ? 'text' : 'password'"
                  name="password"
                  [(ngModel)]="password"
                  placeholder="Enter your password"
                  required
                  autocomplete="current-password"
                />
                <button
                  type="button"
                  class="btn btn-secondary btn-sm toggle-pw"
                  (click)="showPassword.set(!showPassword())"
                >
                  {{ showPassword() ? 'Hide' : 'Show' }}
                </button>
              </div>
            </div>

            <button type="submit" class="btn btn-primary" style="width: 100%;" [disabled]="auth.loading()">
              {{ auth.loading() ? 'Signing in...' : 'Sign In with Email' }}
            </button>
          </form>

          <div class="divider-or"><span>or</span></div>

          <button
            type="button"
            class="btn btn-secondary"
            style="width: 100%;"
            (click)="signInGoogle()"
            [disabled]="auth.loading()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"/>
            </svg>
            Continue with Google
          </button>
        }

        <div class="login-footer">
          Firebase Project: <span class="mono">money-manager-b394e</span> ·
          <a href="../" class="footer-link">Privacy Policy</a>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .login-page {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: linear-gradient(160deg, #fff7ed 0%, #f8fafc 45%, #eff6ff 100%);
    }
    .login-card {
      width: 100%;
      max-width: 440px;
      padding: 32px;
      box-shadow: var(--shadow-lg);
    }
    .login-brand {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 14px;
    }
    .login-icon {
      width: 48px;
      height: 48px;
      border-radius: 12px;
      object-fit: cover;
      border: 1px solid var(--border);
    }
    .login-title {
      font-size: 1.4rem;
      font-weight: 800;
      margin-top: 4px;
    }
    .login-desc {
      font-size: 0.875rem;
      color: var(--text-muted);
      line-height: 1.55;
      margin-bottom: 20px;
    }
    .login-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .password-wrap {
      display: flex;
      gap: 8px;
    }
    .toggle-pw {
      flex-shrink: 0;
    }
    .divider-or {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 18px 0;
      color: var(--text-muted);
      font-size: 0.78rem;
      text-transform: uppercase;
    }
    .divider-or::before,
    .divider-or::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border);
    }
    .login-footer {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      font-size: 0.78rem;
      color: var(--text-muted);
      text-align: center;
    }
    .footer-link {
      color: var(--primary);
      font-weight: 600;
    }
  `],
})
export class LoginComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  email = '';
  password = '';
  readonly showPassword = signal(false);

  async submitEmailLogin(): Promise<void> {
    if (!this.email.trim() || !this.password) return;
    const ok = await this.auth.signInWithEmail(this.email, this.password);
    if (ok) {
      await this.router.navigateByUrl('/');
    }
  }

  async signInGoogle(): Promise<void> {
    const ok = await this.auth.signInWithGoogle();
    if (ok) {
      await this.router.navigateByUrl('/');
    }
  }
}
