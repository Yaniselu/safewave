import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, LostFoundItem, TimeAgoPipe, ToastService, errorMessage, preparePhoto , SecureSrcDirective } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

const STATUS: Record<LostFoundItem['status'], string> = { OPEN: 'Searching', MATCHED: 'Possible match', CLAIMED: 'Returned', CLOSED: 'Closed' };

@Component({
  selector: 'sw-lost-found',
  imports: [IonContent, FormsModule, RouterLink, IconComponent, SecureSrcDirective, TimeAgoPipe],
  template: `
    <ion-content>
      <div class="page-pad">
        <div class="page-head"><a routerLink="/tabs/profile" class="back" aria-label="Back"><sw-icon name="arrow-left" /></a><h1>Lost & found</h1></div>

        <div class="seg" role="tablist">
          <button role="tab" [class.on]="kind() === 'LOST'" (click)="kind.set('LOST')">I lost something</button>
          <button role="tab" [class.on]="kind() === 'FOUND'" (click)="kind.set('FOUND')">I found something</button>
        </div>

        <form class="panel form" (ngSubmit)="submit()">
          <label class="field"><span>What is it?</span>
            <input name="title" [ngModel]="title()" (ngModelChange)="title.set($event)" maxlength="80" required placeholder="e.g. Black backpack, blue keychain" /></label>
          <label class="field"><span>Details <small class="faint">(colour, brand, contents)</small></span>
            <textarea name="desc" rows="3" [ngModel]="description()" (ngModelChange)="description.set($event)" maxlength="1000"></textarea></label>
          <label class="field"><span>Where?</span>
            <select name="zone" [ngModel]="zoneId()" (ngModelChange)="zoneId.set($event)">
              <option [ngValue]="null">Not sure</option>
              @for (z of store.zones(); track z.id) { <option [ngValue]="z.id">{{ z.name }}</option> }
            </select></label>
          <label class="photo">
            @if (preview()) { <img [src]="preview()" alt="Selected photo" /> } @else { <sw-icon name="camera" /> <span>Add a photo (optional)</span> }
            <input type="file" accept="image/*" (change)="pick($event)" hidden />
          </label>
          @if (kind() === 'FOUND') { <p class="hint"><sw-icon name="info" [size]="14" /> Please hand found items to the nearest Info Point too.</p> }
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn primary block" type="submit" [disabled]="!valid() || busy()">{{ busy() ? 'Sending…' : 'Submit' }}</button>
        </form>

        <h2 class="section-title">My items</h2>
        @for (i of items(); track i.id) {
          <div class="item panel">
            @if (i.photoUrl) { <img [swSecureSrc]="i.photoUrl" alt="" /> } @else { <span class="ph"><sw-icon name="package-search" /></span> }
            <div class="grow"><b>{{ i.title }}</b><small class="faint">{{ i.kind === 'LOST' ? 'Lost' : 'Found' }}@if (i.zoneName) { · {{ i.zoneName }} } · {{ i.createdAt | ago }}</small></div>
            <span class="chip" [class.green]="i.status === 'MATCHED' || i.status === 'CLAIMED'">{{ status[i.status] }}</span>
          </div>
        } @empty { <p class="faint small">Nothing yet. Staff compare lost and found items and will notify you about possible matches.</p> }
      </div>
    </ion-content>
  `,
  styles: [`
    .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 999px; background: var(--sw-surface); border: 1px solid var(--sw-line); margin-bottom: 14px; }
    .seg button { padding: 10px; border-radius: 999px; border: 0; background: none; color: var(--sw-text-2); font: 600 13.5px var(--sw-font); cursor: pointer; }
    .seg button.on { background: var(--sw-pill); color: var(--sw-pill-ink); }
    .form { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .photo { display: flex; align-items: center; justify-content: center; gap: 8px; height: 96px; border: 1.5px dashed var(--sw-line-strong); border-radius: 18px; color: var(--sw-text-2); cursor: pointer; overflow: hidden; }
    .photo img { width: 100%; height: 100%; object-fit: cover; }
    .hint { display: flex; gap: 6px; align-items: center; font-size: 12.5px; color: var(--sw-text-2); }
    .err { color: #ff8ca1; font-size: 13px; }
    .item { display: flex; align-items: center; gap: 12px; padding: 10px; margin-bottom: 8px; }
    .item img, .ph { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; flex: none; }
    .ph { display: grid; place-items: center; background: var(--sw-bg-2); color: var(--sw-text-3); }
    .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .grow small { font-size: 12px; } .small { font-size: 13px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LostFoundPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly status = STATUS;
  readonly kind = signal<'LOST' | 'FOUND'>('LOST');
  readonly title = signal('');
  readonly description = signal('');
  readonly zoneId = signal<string | null>(null);
  readonly photo = signal<Blob | null>(null);
  readonly preview = signal<string | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly items = signal<LostFoundItem[]>([]);
  readonly valid = computed(() => this.title().trim().length >= 3);

  ngOnInit() {
    this.store.ensureLoaded();
    this.load();
  }

  load() { firstValueFrom(this.api.myLostFound()).then((l) => this.items.set(l)).catch(() => undefined); }

  async pick(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const b = await preparePhoto(f);
      this.photo.set(b);
      const old = this.preview();
      if (old) URL.revokeObjectURL(old);
      this.preview.set(URL.createObjectURL(b));
    } catch (e) { this.error.set(e instanceof Error ? e.message : 'Could not use this photo.'); }
  }

  async submit() {
    const fid = this.store.festivalId();
    if (!fid || !this.valid()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.createLostFound(fid, {
        kind: this.kind(), title: this.title().trim(), description: this.description().trim() || undefined,
        zoneId: this.zoneId(), photo: this.photo(),
      }));
      this.toast.success('Submitted', 'Staff will notify you if there is a possible match.');
      this.title.set(''); this.description.set(''); this.photo.set(null); this.preview.set(null);
      this.load();
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.busy.set(false); }
  }
}
