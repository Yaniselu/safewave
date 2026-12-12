import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, LostFoundItem, MatchSuggestion, TimeAgoPipe, ToastService, errorMessage , SecureSrcDirective } from '@sw/shared';
import { OpsStore } from '../core/ops.store';

@Component({
  selector: 'sw-lost-found-ops',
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
                  <div class="it">@if (l.photoUrl) { <img [swSecureSrc]="l.photoUrl" alt="" /> } <div><span class="chip yellow sm">Lost</span><b>{{ l.title }}</b><small class="faint">{{ l.zoneName ?? '—' }} · {{ l.createdAt | ago }}</small></div></div>
                  <div class="score"><span class="mono">{{ (s.score > 1 ? s.score : s.score * 100).toFixed(0) }}%</span><sw-icon name="arrow-right" [size]="14" /></div>
                  <div class="it">@if (f.photoUrl) { <img [swSecureSrc]="f.photoUrl" alt="" /> } <div><span class="chip green sm">Found</span><b>{{ f.title }}</b><small class="faint">{{ f.zoneName ?? '—' }} · {{ f.createdAt | ago }}</small></div></div>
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
                  @if (i.photoUrl) { <img [swSecureSrc]="i.photoUrl" alt="" loading="lazy" /> } @else { <span class="ph"><sw-icon name="package" [size]="16" /></span> }
                  <div class="grow"><b>{{ i.title }}</b><small>{{ i.description || '—' }}</small><small class="faint">{{ i.zoneName ?? 'Unknown zone' }} · {{ i.createdAt | ago }}</small></div>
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
  readonly columns = computed(() => (['LOST', 'FOUND'] as const).map((kind) => ({ kind, items: this.items().filter((i) => i.kind === kind) })));

  constructor() { effect(() => { this.store.lostFoundVersion(); this.store.festivalId(); untracked(() => this.load()); }); }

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
