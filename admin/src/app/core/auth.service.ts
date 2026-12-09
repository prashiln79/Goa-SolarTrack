import { Injectable, signal } from '@angular/core';
import {
  User,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import {
  ADMIN_ALLOWED_EMAILS,
  firebaseAuth,
  firestoreDb,
} from './firebase.config';
import { AdminRecord } from './solar.models';

export type AdminSource = 'claim' | 'allowlist' | 'firestore' | null;

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly user = signal<User | null>(null);
  readonly authReady = signal<boolean>(false);
  readonly isAdmin = signal<boolean>(false);
  readonly adminSource = signal<AdminSource>(null);
  readonly authError = signal<string | null>(null);
  readonly loading = signal<boolean>(false);

  private readyPromise: Promise<void>;
  private resolveReady!: () => void;

  constructor() {
    this.readyPromise = new Promise<void>((resolve) => {
      this.resolveReady = resolve;
    });

    onAuthStateChanged(firebaseAuth, async (currentUser) => {
      this.user.set(currentUser);
      if (currentUser) {
        const result = await this.verifyAdminStatus(currentUser);
        this.isAdmin.set(result.allowed);
        this.adminSource.set(result.source);
        if (!result.allowed) {
          this.authError.set(
            `Signed in as ${currentUser.email ?? currentUser.uid}, which is not listed as a Goa SolarTrack administrator.`
          );
        }
      } else {
        this.isAdmin.set(false);
        this.adminSource.set(null);
      }

      if (!this.authReady()) {
        this.authReady.set(true);
        this.resolveReady();
      }
    });
  }

  async waitForAuthReady(): Promise<void> {
    if (this.authReady()) return;
    return this.readyPromise;
  }

  /**
   * Checks whether an authenticated Firebase user has admin privileges via:
   * 1. Firebase Auth custom claim (`admin: true`)
   * 2. Static allowlist (`ADMIN_ALLOWED_EMAILS`)
   * 3. Firestore `admins/{email}` or `admins/{uid}` document
   */
  async verifyAdminStatus(user: User): Promise<{ allowed: boolean; source: AdminSource }> {
    try {
      const tokenResult = await user.getIdTokenResult();
      if (tokenResult.claims['admin'] === true) {
        return { allowed: true, source: 'claim' };
      }
    } catch {
      // Continue to secondary admin checks
    }

    const email = (user.email ?? '').trim().toLowerCase();
    if (email && ADMIN_ALLOWED_EMAILS.map((e) => e.toLowerCase()).includes(email)) {
      return { allowed: true, source: 'allowlist' };
    }

    try {
      if (email) {
        const emailDoc = await getDoc(doc(firestoreDb, 'admins', email));
        if (emailDoc.exists() && emailDoc.data()?.['active'] !== false) {
          return { allowed: true, source: 'firestore' };
        }
      }
      const uidDoc = await getDoc(doc(firestoreDb, 'admins', user.uid));
      if (uidDoc.exists() && uidDoc.data()?.['active'] !== false) {
        return { allowed: true, source: 'firestore' };
      }
    } catch {
      // Firestore `admins` collection may be locked down or empty
    }

    return { allowed: false, source: null };
  }

  async signInWithEmail(email: string, password: string): Promise<boolean> {
    this.loading.set(true);
    this.authError.set(null);
    try {
      const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
      const check = await this.verifyAdminStatus(cred.user);
      this.isAdmin.set(check.allowed);
      this.adminSource.set(check.source);
      if (!check.allowed) {
        this.authError.set(
          `Account "${cred.user.email}" is authenticated but does not have admin access.`
        );
        return false;
      }
      return true;
    } catch (err: unknown) {
      this.authError.set(this.mapFirebaseAuthError(err));
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  async signInWithGoogle(): Promise<boolean> {
    this.loading.set(true);
    this.authError.set(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(firebaseAuth, provider);
      const check = await this.verifyAdminStatus(cred.user);
      this.isAdmin.set(check.allowed);
      this.adminSource.set(check.source);
      if (!check.allowed) {
        this.authError.set(
          `Google account "${cred.user.email}" is not authorized as a Goa SolarTrack admin.`
        );
        return false;
      }
      return true;
    } catch (err: unknown) {
      this.authError.set(this.mapFirebaseAuthError(err));
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  async signOutAdmin(): Promise<void> {
    this.loading.set(true);
    this.authError.set(null);
    try {
      await signOut(firebaseAuth);
      this.user.set(null);
      this.isAdmin.set(false);
      this.adminSource.set(null);
    } finally {
      this.loading.set(false);
    }
  }

  async listAdminRecords(): Promise<AdminRecord[]> {
    const snap = await getDocs(collection(firestoreDb, 'admins'));
    return snap.docs
      .map((d) => ({
        id: d.id,
        email: (d.data()['email'] as string) || d.id,
        role: 'admin' as const,
        note: d.data()['note'] as string | undefined,
        active: d.data()['active'] !== false,
        addedAt: Number(d.data()['addedAt']) || 0,
        addedBy: d.data()['addedBy'] as string | undefined,
      }))
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  async addAdminRecord(email: string, note: string): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid admin email address.');
    }
    const actor = this.user()?.email || 'admin';
    await setDoc(doc(firestoreDb, 'admins', cleanEmail), {
      email: cleanEmail,
      role: 'admin',
      note: note.trim(),
      active: true,
      addedAt: Date.now(),
      addedBy: actor,
    });
  }

  async removeAdminRecord(id: string): Promise<void> {
    await deleteDoc(doc(firestoreDb, 'admins', id));
  }

  private mapFirebaseAuthError(err: unknown): string {
    const code = (err as { code?: string })?.code ?? '';
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid email or password.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/operation-not-allowed':
        return 'This sign-in provider is not enabled in Firebase Console (Authentication -> Sign-in method).';
      case 'auth/unauthorized-domain':
        return 'This domain is not authorized in Firebase Auth. Add your GitHub Pages domain (prashiln79.github.io) under Firebase Console -> Authentication -> Settings -> Authorized domains.';
      case 'auth/popup-closed-by-user':
        return 'Google sign-in popup was closed before completing.';
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please wait a moment and try again.';
      default:
        return (err as { message?: string })?.message || 'Authentication failed.';
    }
  }
}
