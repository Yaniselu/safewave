import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, MyReport, STATUS_LABEL, TimeAgoPipe, ToastService, errorMessage, preparePhoto } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-profile',
  imports: [IonContent, FormsModule, RouterLink, IconComponent, TimeAgoPipe],
  template: `
    <ion-content>
      <div class="page-pad">
        <div class="me">
          <label class="avatar" aria-label="Change profile photo">
            @if (auth.user()?.avatarUrl) { <img [src]="auth.user()!.avatarUrl" alt="" /> } @else { <span>{{ initials() }}</span> }
            <input type="file" accept="image/jpeg,image/png" (change)="avatar($event)" hidden />
            <i><sw-icon name="camera" [size]="13" /></i>
          </label>
          <div class="grow">
            @if (editing()) {
              <div class="edit"><input [ngModel]="name()" (ngModelChange)="name.set($event)" maxlength="60" aria-label="Display name" />
                <button class="btn sm primary" (click)="save()" [disabled]="name().trim().length < 2">Save</button></div>
            } @else {
              <h1>{{ auth.user()?.displayName }} <button class="ghost" (click)="startEdit()" aria-label="Edit name"><sw-icon name="settings" [size]="15" /></button></h1>
            }
            <p class="faint">{{ auth.user()?.email }}</p>
          </div>
        </div>

        <div class="panel fest">
          <div><p class="eyebrow">Your festival</p><b>{{ store.festival()?.name }}</b><small class="faint">{{ store.festival()?.locationName }}</small></div>
          <a class="btn sm" routerLink="/festivals">Change</a>
        </div>

        <nav class="menu panel">
          <a routerLink="/lost-found"><sw-icon name="package-search" /> Lost & found <sw-icon name="chevron-right" class="r" /></a>
          <a routerLink="/feedback"><sw-icon name="star" /> Rate the festival <sw-icon name="chevron-right" class="r" /></a>
          <a routerLink="/emergency"><sw-icon name="siren" /> Emergency info <sw-icon name="chevron-right" class="r" /></a>
        </nav>

        <h2 class="h">My reports</h2>
        @for (r of reports(); track r.id) {
          <a class="rep panel" [routerLink]="['/reports', r.id]">
            <div class="grow"><b>{{ r.categoryLabel }}</b><small class="faint">{{ r.zoneName ?? 'Festival' }} · {{ r.createdAt | ago }}</small></div>
            <span class="chip" [class.yellow]="r.status === 'OPEN'" [class.cyan]="r.status === 'IN_PROGRESS'" [class.green]="r.status === 'RESOLVED'">{{ label[r.status] }}</span>
          </a>
        } @empty { <p class="faint small">You haven't reported anything yet.</p> }

        <div class="panel privacy">
          <sw-icon name="shield-check" />
          <p>Your reports are shared with festival staff only. Photos are stripped of location data, and precise help locations are deleted 24 hours after a request is resolved.</p>
        </div>
        <button class="btn block danger" (click)="logout()"><sw-icon name="log-out" [size]="16" /> Sign out</button>
      </div>
    </ion-content>
  `,
  styles: [`
    .me { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    h1 { font-size: 22px; display: flex; align-items: center; gap: 6px; }
    .ghost { background: none; border: 0; color: var(--sw-text-3); cursor: pointer; padding: 4px; }
    .edit { display: flex; gap: 8px; } .edit input { flex: 1; min-width: 0; background: var(--sw-bg-2); border: 1px solid var(--sw-line-strong); color: var(--sw-text); border-radius: 10px; padding: 8px 10px; font: inherit; }
    .avatar { position: relative; width: 66px; height: 66px; border-radius: 22px; background: linear-gradient(140deg, #2ee6ff, #3d7bff); display: grid; place-items: center; cursor: pointer; flex: none; }
    .avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 22px; } .avatar span { font: 750 22px/1 var(--sw-font-display); color: #00141a; }
    .avatar i { position: absolute; right: -4px; bottom: -4px; width: 24px; height: 24px; border-radius: 8px; background: var(--sw-surface-3); display: grid; place-items: center; border: 2px solid var(--sw-bg); }
    .fest { display: flex; justify-content: space-between; align-items: center; padding: 14px; margin-bottom: 12px; } .fest div { display: flex; flex-direction: column; gap: 2px; }
    .menu { display: flex; flex-direction: column; padding: 4px 14px; } .menu a { display: flex; align-items: center; gap: 12px; padding: 13px 0; color: var(--sw-text); border-bottom: 1px solid var(--sw-line); }
    .menu a:last-child { border-bottom: 0; } .menu .r { margin-left: auto; color: var(--sw-text-3); }
    .h { font-size: 15px; margin: 22px 0 10px; color: var(--sw-text-2); }
    .rep { display: flex; align-items: center; gap: 10px; padding: 12px; margin-bottom: 8px; color: inherit; } .rep small { font-size: 12px; }
    .privacy { display: flex; gap: 12px; padding: 14px; margin: 20px 0 14px; font-size: 13px; color: var(--sw-text-2); } .privacy sw-icon { color: var(--sw-green); }
    .small { font-size: 13px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePage implements OnInit {
  readonly auth = inject(AuthService);
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly reports = signal<MyReport[]>([]);
  readonly editing = signal(false);
  readonly name = signal('');
  readonly label = STATUS_LABEL;

  ngOnInit() {
    firstValueFrom(this.api.myReports()).then((r) => this.reports.set(r)).catch(() => undefined);
  }

  initials() {
    return (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  }

  startEdit() { this.name.set(this.auth.user()?.displayName ?? ''); this.editing.set(true); }

  async save() {
    try {
      this.auth.setUser(await firstValueFrom(this.api.updateProfile(this.name().trim())));
      this.editing.set(false);
    } catch (e) { this.toast.error('Could not save', errorMessage(e)); }
  }

  async avatar(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const blob = await preparePhoto(f, 512);
      this.auth.setUser(await firstValueFrom(this.api.uploadAvatar(blob)));
      this.toast.success('Profile photo updated');
    } catch (e) { this.toast.error('Could not update photo', e instanceof Error && !('status' in e) ? e.message : errorMessage(e)); }
  }

  async logout() {
    await this.auth.logout();
    this.store.reset();
    this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }
}
