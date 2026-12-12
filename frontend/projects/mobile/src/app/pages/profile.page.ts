import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, MyReport, STATUS_LABEL, TimeAgoPipe, ToastService, errorMessage, preparePhoto , SecureSrcDirective } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';
import { RewardsStore } from '../rewards/rewards.store';

const BYSA = { license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
/** Photos used on the sign-in and intro screens (see docs/PHOTO-CREDITS.md). */
const PHOTO_CREDITS = [
  { file: 'beach-please-2022-lights.jpg', title: 'Beach, Please! 2022, stage lights', author: 'PinkBeachPlanet', url: 'https://commons.wikimedia.org/wiki/File:Beach-Please-2022-crowd-stage-lights-night-performance.jpg', ...BYSA },
  { file: 'splore-2016-aerial.jpg', title: 'Splore festival crowd, 2016', author: 'Skyviewphotography', url: 'https://commons.wikimedia.org/wiki/File:Splore_Crowd_2016_.jpg', ...BYSA },
  { file: 'tuska-2019-crowd.jpg', title: 'Crowd at Tuska 2019', author: 'WanderingTrad', url: 'https://commons.wikimedia.org/wiki/File:Crowd_Tuska_2019.jpg', ...BYSA },
  { file: 'beach-please-2024-main-stage.jpg', title: 'Beach, Please! 2024, main stage', author: 'PinkBeachPlanet', url: 'https://commons.wikimedia.org/wiki/File:Beach-Please-2024-main-stage-daytime-crowd.jpg', ...BYSA },
  { file: 'beach-please-2022-night.jpg', title: 'Beach, Please! 2022, main stage at night', author: 'PinkBeachPlanet', url: 'https://commons.wikimedia.org/wiki/File:Beach-Please-2022-crowd-main-stage-indoor-night.jpg', ...BYSA },
  { file: 'osheaga-2010-crowd.jpg', title: 'Osheaga 2010 crowd, Montreal', author: 'tkaravou (Flickr)', url: 'https://commons.wikimedia.org/wiki/File:Arcade_Fire_at_Osheaga_2010-07-31_Montreal_crowd.jpg', license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/' },
];

@Component({
  selector: 'sw-profile',
  imports: [IonContent, FormsModule, RouterLink, IconComponent, SecureSrcDirective, TimeAgoPipe],
  template: `
    <ion-content>
      <div class="page-pad">
        <div class="me">
          <label class="avatar" [class.framed]="!!rewards.frame()" [style.--frame]="rewards.frame()" aria-label="Change profile photo">
            @if (auth.user()?.avatarUrl) { <img [swSecureSrc]="auth.user()!.avatarUrl" alt="" /> } @else { <span>{{ initials() }}</span> }
            <input type="file" accept="image/jpeg,image/png" (change)="avatar($event)" hidden />
            <i>@if (uploading()) { <sw-icon name="loader" class="spin" [size]="13" /> } @else { <sw-icon name="camera" [size]="13" /> }</i>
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

        @if (rewards.state(); as rw) {
          <a class="panel rw" routerLink="/rewards">
            <div class="rw-top">
              <span><small class="faint">Points</small><b>{{ rw.balance }}<i>/ {{ rw.max }}</i></b></span>
              <span><small class="faint">Streak</small><b><sw-icon name="flame" [size]="15" /> {{ rw.streak }}</b></span>
              <span><small class="faint">Badges</small><b>{{ rewards.earnedBadges() }}<i>/ {{ rw.badges.length }}</i></b></span>
              <sw-icon name="chevron-right" class="r" />
            </div>
            @if (earned().length) {
              <div class="medals">@for (b of earned(); track b.id) { <span class="md" [attr.title]="b.title"><sw-icon [name]="b.icon" [size]="15" /></span> }</div>
            } @else {
              <small class="faint">Check in daily, spin the wheel and collect badges.</small>
            }
          </a>
        }

        <a class="panel tk" routerLink="/ticket" [class.ok]="!!store.ticket()">
          <sw-icon [name]="store.ticket() ? 'badge-check' : 'qr-code'" />
          <div class="grow"><b>{{ store.ticket() ? store.ticket()!.ticketType : 'Verify your ticket' }}</b>
            <small class="faint">{{ store.ticket() ? 'Ticket verified' : 'Link your ticket for faster help' }}</small></div>
          <sw-icon name="chevron-right" class="r" />
        </a>

        <nav class="menu panel">
          <a routerLink="/rewards"><sw-icon name="gift" /> Rewards & shop @if (rewards.pending()) { <b class="cnt">1</b> } <sw-icon name="chevron-right" class="r" /></a>
          <a routerLink="/inbox"><sw-icon name="bell" /> Inbox @if (store.unread() > 0) { <b class="cnt">{{ store.unread() }}</b> } <sw-icon name="chevron-right" class="r" /></a>
          @if (staff()) { <a routerLink="/tasks"><sw-icon name="list-todo" /> Field tasks <sw-icon name="chevron-right" class="r" /></a> }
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
        <nav class="menu panel">
          <a href="/legal/privacy.html" target="_blank" rel="noopener"><sw-icon name="shield-check" /> Privacy policy <sw-icon name="arrow-up-right" class="r" /></a>
          <a href="/legal/terms.html" target="_blank" rel="noopener"><sw-icon name="file-text" /> Terms of use <sw-icon name="arrow-up-right" class="r" /></a>
        </nav>
        <details class="panel credits">
          <summary><sw-icon name="info" [size]="17" /> About & photo credits</summary>
          <p>Map data © OpenStreetMap contributors (ODbL). Photos from Wikimedia Commons, resized for the app:</p>
          <ul>
            @for (c of credits; track c.file) {
              <li><a [href]="c.url" target="_blank" rel="noopener">{{ c.title }}</a> · {{ c.author }} · <a [href]="c.licenseUrl" target="_blank" rel="noopener">{{ c.license }}</a></li>
            }
          </ul>
        </details>
        <button class="btn block" (click)="logout()"><sw-icon name="log-out" [size]="16" /> Sign out</button>

        @if (confirmDelete()) {
          <div class="panel delete">
            <b>Delete your account?</b>
            <p>This permanently deletes your profile, reports, help requests and verified ticket. It can't be undone.</p>
            @if (deleteError()) { <p class="err" role="alert">{{ deleteError() }}</p> }
            <div class="row">
              <button class="btn" (click)="confirmDelete.set(false)" [disabled]="deleting()">Cancel</button>
              <button class="btn danger grow" (click)="deleteAccount()" [disabled]="deleting()"><sw-icon name="trash" [size]="16" /> {{ deleting() ? 'Deleting…' : 'Delete permanently' }}</button>
            </div>
          </div>
        } @else {
          <button class="link-danger" (click)="confirmDelete.set(true); deleteError.set(null)">Delete account</button>
        }
        <p class="ver faint">SAFEWAVE · Not an emergency service. In an emergency call 112.</p>
      </div>
    </ion-content>
  `,
  styles: [`
    .cnt { margin-left: 8px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 99px; background: var(--sw-red); color: #fff; font-size: 11px; display: inline-grid; place-items: center; }
    .credits { margin: 12px 0; padding: 14px 16px; font-size: 12.5px; color: var(--sw-text-2);
      summary { display: flex; align-items: center; gap: 10px; cursor: pointer; color: var(--sw-text); font-size: 14px; font-weight: 600; list-style: none; }
      p { margin: 10px 0 6px; } ul { margin: 0; padding-left: 18px; display: grid; gap: 4px; } a { color: var(--sw-text); } }
    .me { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    h1 { font-size: 22px; display: flex; align-items: center; gap: 6px; }
    .ghost { background: none; border: 0; color: var(--sw-text-3); cursor: pointer; padding: 4px; }
    .edit { display: flex; gap: 8px; } .edit input { flex: 1; min-width: 0; background: var(--sw-bg-2); border: 1px solid var(--sw-line-strong); color: var(--sw-text); border-radius: 999px; padding: 9px 14px; font: inherit; }
    .avatar { position: relative; width: 66px; height: 66px; border-radius: 50%; background: var(--sw-lime); display: grid; place-items: center; cursor: pointer; flex: none; }
        .avatar.framed::before { content: ''; position: absolute; inset: -6px; border-radius: 50%; background: var(--frame); pointer-events: none;
      -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 3.5px)); mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 3.5px)); animation: sw-ring-turn 8s linear infinite; }
    @keyframes sw-ring-turn { to { transform: rotate(360deg); } }
    .rw { display: grid; gap: 12px; padding: 14px 16px; color: var(--sw-text); margin-top: 12px; }
    .rw-top { display: flex; align-items: center; gap: 18px; }
    .rw-top > span { display: grid; gap: 2px; }
    .rw-top b { display: inline-flex; align-items: center; gap: 4px; font: 720 18px/1.1 var(--sw-font-display); }
    .rw-top b i { font-style: normal; font-size: 12px; color: var(--sw-text-3); font-weight: 500; }
    .rw-top .r { margin-left: auto; color: var(--sw-text-3); }
    .rw-top sw-icon[name=flame] { color: #ff9a5a; }
    .medals { display: flex; gap: 6px; flex-wrap: wrap; }
    .md { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; color: #151a02;
      background: radial-gradient(circle at 35% 30%, #f4ff9a, var(--sw-lime) 55%, #8fb31b); }
    @media (prefers-reduced-motion: reduce) { .avatar.framed::before { animation: none; } }
    .avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; } .avatar span { font: 750 22px/1 var(--sw-font-display); color: #151a02; }
    .avatar i { position: absolute; right: -4px; bottom: -4px; width: 24px; height: 24px; border-radius: 50%; background: var(--sw-surface-3); display: grid; place-items: center; border: 2px solid #1a1b1d; }
    .fest { display: flex; justify-content: space-between; align-items: center; padding: 14px; margin-bottom: 12px; } .fest div { display: flex; flex-direction: column; gap: 2px; }
    .menu { display: flex; flex-direction: column; padding: 4px 14px; } .menu a { display: flex; align-items: center; gap: 12px; padding: 13px 0; color: var(--sw-text); border-bottom: 1px solid var(--sw-line); }
    .menu a:last-child { border-bottom: 0; } .menu .r { margin-left: auto; color: var(--sw-text-3); }
    .h { font-size: 15px; margin: 22px 0 10px; color: var(--sw-text-2); }
    .rep { display: flex; align-items: center; gap: 10px; padding: 12px; margin-bottom: 8px; color: inherit; } .rep small { font-size: 12px; }
    .privacy { display: flex; gap: 12px; padding: 14px; margin: 20px 0 14px; font-size: 13px; color: var(--sw-text-2); } .privacy sw-icon { color: var(--sw-green); }
    .small { font-size: 13px; }
    .tk { display: flex; align-items: center; gap: 12px; padding: 14px; margin-bottom: 12px; color: var(--sw-text); border-style: dashed; }
    .tk > sw-icon:first-child { color: var(--sw-lime); } .tk small { font-size: 12px; } .tk .r { color: var(--sw-text-3); }
    .tk.ok { border-style: solid; background: linear-gradient(100deg, rgba(214, 243, 60, .16), rgba(214, 243, 60, .03)); }
    .menu + .menu, .privacy + .menu { margin-top: 12px; }
    .menu:has(+ .btn) { margin-bottom: 14px; }
    .link-danger { display: block; margin: 18px auto 0; background: none; border: 0; color: #ff8ca1; font-size: 13.5px; text-decoration: underline; cursor: pointer; padding: 10px; }
    .delete { margin-top: 14px; padding: 16px; display: flex; flex-direction: column; gap: 10px; border-color: rgba(255, 77, 109, .45); animation: sw-rise .35s var(--sw-ease);
      p { font-size: 13px; color: var(--sw-text-2); } .err { color: #ffb3c1; } .row { display: flex; gap: 8px; } .grow { flex: 1; } }
    .ver { text-align: center; font-size: 11.5px; margin-top: 18px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePage implements OnInit {
  readonly credits = PHOTO_CREDITS;
  readonly auth = inject(AuthService);
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly reports = signal<MyReport[]>([]);
  readonly editing = signal(false);
  readonly name = signal('');
  readonly label = STATUS_LABEL;
  readonly staff = computed(() => this.auth.hasRole('STAFF', 'MANAGER', 'ADMIN'));
  readonly confirmDelete = signal(false);
  readonly uploading = signal(false);
  readonly rewards = inject(RewardsStore);
  readonly earned = computed(() => (this.rewards.state()?.badges ?? []).filter((b) => b.earnedAt).slice(0, 8));
  readonly deleting = signal(false);
  readonly deleteError = signal<string | null>(null);

  ngOnInit() {
    this.rewards.load(true);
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
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    // Clear the input so picking the same file again still fires (change) next time.
    input.value = '';
    if (!f) return;
    this.uploading.set(true);
    try {
      const blob = await preparePhoto(f, 512);
      this.auth.setUser(await firstValueFrom(this.api.uploadAvatar(blob)));
      this.toast.success('Profile photo updated');
    } catch (e) { this.toast.error('Could not update photo', e instanceof Error && !('status' in e) ? e.message : errorMessage(e)); }
    finally { this.uploading.set(false); }
  }

  /** In-app account deletion (App Store guideline 5.1.1(v)). */
  async deleteAccount() {
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.auth.deleteAccount();
      this.store.reset();
      this.rewards.reset();
      this.toast.success('Your account was deleted');
      this.router.navigateByUrl('/welcome', { replaceUrl: true });
    } catch (e) {
      this.deleteError.set(errorMessage(e));
    } finally {
      this.deleting.set(false);
    }
  }

  async logout() {
    await this.auth.logout();
    this.store.reset();
    this.rewards.reset();
    this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }
}
