import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, LostFoundItem, MatchSuggestion, TimeAgoPipe, ToastService, errorMessage , SecureSrcDirective } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

@Component({
  selector: 'sw-lost-found-ops',
  host: { '(document:keydown)': 'onKey($event)' },
  imports: [IconComponent, SecureSrcDirective, TimeAgoPipe],
  template: `
    <div class="page">
      <div class="page-title"><div><p class="eyebrow">Participant items</p><h1>Lost & found</h1>
        <p>AI suggests likely matches between lost and found items. Staff confirm every match before anyone is notified.</p></div></div>

      @if (error()) { <div class="panel empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div> }
      @else {
        @if (suggestions().length) {
          <section class="panel card sugg">
            <div class="card-head"><h2><sw-icon name="sparkles" [size]="16" /> Suggested matches</h2><span class="sub">text similarity, zone and time</span></div>
            @for (s of suggestions(); track s.lostId + s.foundId) {
              @if (byId(s.lostId); as l) { @if (byId(s.foundId); as f) {
                <div class="match">
                  <div class="it" role="button" tabindex="0" (click)="open(l)" (keydown.enter)="open(l)">@if (l.photoUrl) { <img [swSecureSrc]="l.photoUrl" alt="" /> } <div><span class="chip yellow sm">Lost</span><b>{{ l.title }}</b><small class="faint">{{ l.zoneName ?? '—' }} · {{ l.createdAt | ago }}</small></div></div>
                  <div class="score"><span class="mono">{{ (s.score > 1 ? s.score : s.score * 100).toFixed(0) }}%</span><sw-icon name="arrow-right" [size]="14" /></div>
                  <div class="it" role="button" tabindex="0" (click)="open(f)" (keydown.enter)="open(f)">@if (f.photoUrl) { <img [swSecureSrc]="f.photoUrl" alt="" /> } <div><span class="chip green sm">Found</span><b>{{ f.title }}</b><small class="faint">{{ f.zoneName ?? '—' }} · {{ f.createdAt | ago }}</small></div></div>
                  <div class="why">@for (r of s.reasons; track $index) { <span class="chip violet sm">{{ r }}</span> }</div>
                  <button class="btn primary sm" (click)="match(s)" [disabled]="busy()">Confirm match</button>
                </div>
              } }
            }
          </section>
        }
        <div class="grid two">
          @for (col of columns(); track col.kind) {
            <section class="panel card">
              <div class="card-head"><h2>{{ col.kind === 'LOST' ? 'Reported lost' : 'Handed in / found' }}</h2><span class="sub">{{ col.items.length }}</span></div>
              @for (i of col.items; track i.id) {
                <div class="row">
                  <button class="open" (click)="open(i)" [attr.aria-label]="'Open ' + i.title">
                    @if (i.photoUrl) { <img [swSecureSrc]="i.photoUrl" alt="" loading="lazy" /> } @else { <span class="ph"><sw-icon name="package" [size]="16" /></span> }
                    <div class="grow"><b>{{ i.title }}</b><small>{{ i.description || '—' }}</small><small class="faint">{{ i.zoneName ?? 'Unknown zone' }} · {{ i.createdAt | ago }}@if (i.photoUrl) { · <sw-icon name="camera" [size]="11" /> photo }</small></div>
                  </button>
                  <span class="chip sm" [class.green]="i.status === 'CLAIMED'" [class.cyan]="i.status === 'MATCHED'">{{ i.status.toLowerCase() }}</span>
                  @if (i.status === 'MATCHED') { <button class="btn ghost sm" (click)="setStatus(i, 'CLAIMED')">Returned</button> }
                  @if (i.status === 'OPEN') { <button class="btn ghost sm" (click)="setStatus(i, 'CLOSED')">Close</button> }
                </div>
              } @empty { <p class="faint">Nothing here.</p> }
            </section>
          }
        </div>
      }
    </div>

    @if (selected(); as i) {
      <div class="modal-back" (click)="close()">
        <div class="modal lf" role="dialog" aria-modal="true" [attr.aria-label]="i.title" (click)="$event.stopPropagation()">
          <button class="btn round ghost x" (click)="close()" aria-label="Close"><sw-icon name="x" [size]="18" /></button>
          <div class="pic">
            @if (i.photoUrl) { <img [swSecureSrc]="i.photoUrl" [alt]="i.title" /> }
            @else { <div class="nopic"><sw-icon name="package" [size]="34" /><span>No photo</span></div> }
          </div>
          <div class="info">
            <div class="chips"><span class="chip" [class.yellow]="i.kind === 'LOST'" [class.green]="i.kind === 'FOUND'">{{ i.kind === 'LOST' ? 'Lost' : 'Found' }}</span>
              <span class="chip" [class.cyan]="i.status === 'MATCHED'" [class.green]="i.status === 'CLAIMED'">{{ statusLabel[i.status] }}</span></div>
            <h2>{{ i.title }}</h2>
            <p class="desc">{{ i.description || 'No description.' }}</p>
            <dl>
              <dt>Where</dt><dd>{{ i.zoneName ?? 'Not sure' }}</dd>
              <dt>Reported</dt><dd>{{ i.createdAt | ago }} · {{ when(i.createdAt) }}</dd>
              <dt>By</dt><dd>{{ i.reporterName ?? 'Participant' }}</dd>
              @if (i.matchedItemId && byId(i.matchedItemId); as m) {
                <dt>Matched with</dt><dd><button class="link" (click)="open(m)">{{ m.kind === 'LOST' ? 'Lost' : 'Found' }} · {{ m.title }}</button></dd>
              }
            </dl>
            <div class="acts">
              @if (i.status === 'MATCHED') { <button class="btn primary" (click)="setStatus(i, 'CLAIMED')"><sw-icon name="check" [size]="15" /> Returned to owner</button> }
              @if (i.status === 'OPEN') { <button class="btn" (click)="setStatus(i, 'CLOSED')"><sw-icon name="ban" [size]="15" /> Close case</button> }
              @if (i.status === 'CLOSED') { <button class="btn" (click)="setStatus(i, 'OPEN')"><sw-icon name="rotate-ccw" [size]="15" /> Reopen</button> }
              @if (i.photoUrl) { <button class="btn ghost" (click)="zoom.set(!zoom())"><sw-icon name="search" [size]="15" /> {{ zoom() ? 'Fit photo' : 'Full size' }}</button> }
            </div>
          </div>
        </div>
      </div>
      @if (zoom() && i.photoUrl) { <div class="zoom" (click)="zoom.set(false)"><img [swSecureSrc]="i.photoUrl" [alt]="i.title" /></div> }
    }
  `,
  styles: [`
    .sugg { margin-bottom: 16px; border-color: rgba(167,139,250,.3); }
    .match { display: grid; grid-template-columns: 1fr auto 1fr auto auto; gap: 14px; align-items: center; padding: 10px 0; border-top: 1px solid var(--sw-line); }
    .it { display: flex; gap: 10px; align-items: center; min-width: 0; } .it div { display: flex; flex-direction: column; gap: 2px; min-width: 0; } .it b { font-size: 13.5px; } .it small { font-size: 12px; }
    .it img, .row img, .ph { width: 42px; height: 42px; border-radius: 14px; object-fit: cover; flex: none; }
    .ph { display: grid; place-items: center; background: var(--sw-bg-2); color: var(--sw-text-3); }
    .score { display: flex; gap: 6px; align-items: center; color: #cdbdff; }
    .why { display: flex; gap: 4px; flex-wrap: wrap; max-width: 260px; }
    .chip.sm { font-size: 10.5px; padding: 1px 7px; height: auto; align-self: flex-start; }
    .two { grid-template-columns: 1fr 1fr; }
    .row { display: flex; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--sw-line); }
    .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .grow b { font-size: 13.5px; } .grow small { font-size: 12.5px; color: var(--sw-text-2); } .grow small.faint { color: var(--sw-text-3); }
    .open { display: flex; gap: 12px; align-items: center; flex: 1; min-width: 0; text-align: left; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; border-radius: 14px; }
    .open:hover b { text-decoration: underline; } .open:focus-visible { outline: 2px solid var(--sw-lime); outline-offset: 3px; }
    .it[role=button] { cursor: pointer; }
    .modal.lf { width: min(880px, calc(100vw - 32px)); max-width: none; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 22px; padding: 18px; position: relative; }
    .x { position: absolute; top: 12px; right: 12px; z-index: 2; }
    .pic { border-radius: 18px; overflow: hidden; background: var(--sw-bg-2); min-height: 280px; display: grid; place-items: center; }
    .pic img { width: 100%; height: 100%; max-height: 70vh; object-fit: contain; display: block; }
    .nopic { display: grid; justify-items: center; gap: 8px; color: var(--sw-text-3); }
    .info { display: flex; flex-direction: column; gap: 10px; padding: 6px 4px; min-width: 0; }
    .chips { display: flex; gap: 6px; } .info h2 { font-size: 22px; margin: 2px 0 0; padding-right: 40px; }
    .desc { color: var(--sw-text-2); font-size: 14px; white-space: pre-line; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 13.5px; margin: 4px 0; } dt { color: var(--sw-text-3); } dd { margin: 0; }
    .link { background: none; border: 0; padding: 0; color: var(--sw-lime); cursor: pointer; font: inherit; text-decoration: underline; }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
    .zoom { position: fixed; inset: 0; z-index: 70; background: rgba(0,0,0,.92); display: grid; place-items: center; cursor: zoom-out; overflow: auto; }
    .zoom img { max-width: none; max-height: none; }
    @media (max-width: 760px) { .modal.lf { grid-template-columns: 1fr; } }
    @media (max-width: 1100px) { .two { grid-template-columns: 1fr; } .match { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LostFoundOpsPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly items = signal<LostFoundItem[]>([]);
  readonly suggestions = signal<MatchSuggestion[]>([]);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly selected = computed(() => { const id = this.selectedId(); return id ? this.byId(id) : null; });
  readonly zoom = signal(false);
  readonly statusLabel: Record<string, string> = { OPEN: 'Open', MATCHED: 'Matched · waiting for pickup', CLAIMED: 'Returned', CLOSED: 'Closed' };
  readonly columns = computed(() => (['LOST', 'FOUND'] as const).map((kind) => ({ kind, items: this.items().filter((i) => i.kind === kind) })));

  constructor() { effect(() => { this.store.lostFoundVersion(); this.store.festivalId(); untracked(() => this.load()); }); }

  open(i: LostFoundItem) { this.zoom.set(false); this.selectedId.set(i.id); }
  close() { this.zoom.set(false); this.selectedId.set(null); }
  onKey(e: KeyboardEvent) { if (e.key === 'Escape') { if (this.zoom()) this.zoom.set(false); else this.close(); } }
  when(iso: string) { return new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }

  byId(id: string) { return this.items().find((i) => i.id === id) ?? null; }

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    try { const r = await firstValueFrom(this.api.opsLostFound(fid)); this.items.set(r.items); this.suggestions.set(r.suggestions); this.error.set(null); }
    catch (e) { this.error.set(errorMessage(e)); }
  }
  async match(s: MatchSuggestion) {
    this.busy.set(true);
    try { await firstValueFrom(this.api.matchLostFound(s.lostId, s.foundId)); this.toast.success('Match confirmed', 'Both participants were notified.'); this.load(); }
    catch (e) { this.toast.error('Could not confirm', errorMessage(e)); }
    finally { this.busy.set(false); }
  }
  async setStatus(i: LostFoundItem, status: string) {
    try { await firstValueFrom(this.api.setLostFoundStatus(i.id, status)); this.load(); }
    catch (e) { this.toast.error('Could not update', errorMessage(e)); }
  }
}
