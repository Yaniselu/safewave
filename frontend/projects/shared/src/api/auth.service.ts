import { HttpClient, HttpHeaders } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SW_CLIENT } from './client';
import { AuthResponse, DemoAccount, Role, UserView } from './models';

/**
 * Session handling. The access token lives only in memory (never localStorage), the refresh
 * token is an HttpOnly, SameSite=Strict cookie the browser sends to /api/auth only.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly client = inject(SW_CLIENT);
  private readonly _user = signal<UserView | null>(null);
  private accessToken: string | null = null;
  private expiresAt = 0;
  private refreshing: Promise<boolean> | null = null;

  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);
  readonly isOrganizer = computed(() => {
    const r = this._user()?.role;
    return r === 'STAFF' || r === 'MANAGER' || r === 'ADMIN';
  });

  private headers() {
    return new HttpHeaders({ 'X-SafeWave-Client': this.client });
  }

  token(): string | null {
    return this.accessToken;
  }

  tokenExpiresSoon(): boolean {
    return !this.accessToken || Date.now() > this.expiresAt - 30_000;
  }

  hasRole(...roles: Role[]): boolean {
    const r = this._user()?.role;
    return !!r && roles.includes(r);
  }

  setUser(u: UserView) {
    this._user.set(u);
  }

  async login(email: string, password: string): Promise<UserView> {
    const res = await firstValueFrom(this.http.post<AuthResponse>('/api/auth/login', { email, password }, { headers: this.headers(), withCredentials: true }));
    return this.accept(res);
  }

  async register(email: string, password: string, displayName: string): Promise<UserView> {
    const res = await firstValueFrom(this.http.post<AuthResponse>('/api/auth/register', { email, password, displayName }, { headers: this.headers(), withCredentials: true }));
    return this.accept(res);
  }

  demoAccounts(): Promise<DemoAccount[]> {
    return firstValueFrom(this.http.get<DemoAccount[]>('/api/auth/demo', { headers: this.headers() }));
  }

  async demoLogin(account: string): Promise<UserView> {
    const res = await firstValueFrom(this.http.post<AuthResponse>('/api/auth/demo-login', { account }, { headers: this.headers(), withCredentials: true }));
    return this.accept(res);
  }

  /** Restores the session from the refresh cookie. Single-flight: concurrent callers share one request. */
  refresh(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = firstValueFrom(this.http.post<AuthResponse>('/api/auth/refresh', {}, { headers: this.headers(), withCredentials: true }))
        .then((res) => { this.accept(res); return true; })
        .catch(() => { this.clear(); return false; })
        .finally(() => { this.refreshing = null; });
    }
    return this.refreshing;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}, { headers: this.headers(), withCredentials: true }));
    } catch { /* already logged out */ }
    this.clear();
  }

  clear() {
    this.accessToken = null;
    this.expiresAt = 0;
    this._user.set(null);
  }

  private accept(res: AuthResponse): UserView {
    this.accessToken = res.accessToken;
    this.expiresAt = Date.now() + res.expiresIn * 1000;
    this._user.set(res.user);
    return res.user;
  }
}
