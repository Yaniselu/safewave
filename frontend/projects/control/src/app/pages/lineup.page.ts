import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AuthService, IconComponent, NoticeLevel, PerformanceView, StageView, ToastService, errorMessage } from '@sw/shared';
import { OpsStore } from '../core/ops.store';
import { dayLabel, fromLocalInput, hhmm, toLocalInput } from '../core/festival-time';

interface Draft { id: string | null; stageId: string; artist: string; genre: string; start: string; duration: number; }

@Component({
  selector: 'sw-lineup-admin',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page">
      <div class="page-title">
        <div><p class="eyebrow">Programme</p><h1>Line-up</h1>
          <p>Delays and cancellations reach every phone instantly; fans who saved a set get a notification.</p></div>
        @if (manager()) {
          <div class="actions"><button class="btn primary" (click)="openNew()"><sw-icon name="plus" [size]="16" /> Add set</button></div>
        }
      </div>

      <!-- Live now -->
      <div class="live">
        @for (s of live(); track s.stage.id) {
          <div class="panel lc" [class.on]="!!s.now">
            <span class="eyebrow">{{ s.stage.name }}</span>
            @if (s.now; as p) {
              <b>{{ p.artist }}</b><small class="faint">{{ t(p.startsAt) }}–{{ t(p.endsAt) }}@if (p.delayMinutes) { · <span class="late">+{{ p.delayMinutes }} min</span> }</small>
              <div class="pb"><i [style.width.%]="s.progress * 100"></i></div>
            } @else { <b class="faint">Break</b> }
            @if (s.next; as n) { <small class="nx">Next: {{ n.artist }} · {{ t(n.startsAt) }}</small> }
          </div>
        }
      </div>

      <div class="layout">
        <section class="panel card">
          <div class="card-head">
            <h2><sw-icon name="list-music" [size]="16" /> Schedule</h2>
            <span class="sub">{{ visible().length }} sets · festival time (Bucharest)</span>
          </div>
          <div class="filters">
            <div class="seg">
              @for (d of days(); track d) { <button [class.on]="day() === d" (click)="day.set(d)">{{ d }}</button> }
            </div>
            <select class="sel" [ngModel]="stage()" (ngModelChange)="stage.set($event)" aria-label="Stage">
              <option value="">All stages</option>
              @for (s of stages(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }
            </select>
            <label class="chk"><input type="checkbox" [ngModel]="showDone()" (ngModelChange)="showDone.set($event)" /> Show finished sets</label>
            @if (manager()) {
              <label class="chk"><input type="checkbox" [ngModel]="cascade()" (ngModelChange)="cascade.set($event)" /> Delays also shift later sets on the same stage</label>
            }
          </div>

          @if (loading() && !sets().length) {
            <div class="skeleton" style="height: 240px"></div>
          } @else if (error()) {
            <div class="empty"><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
          } @else {
            <table class="table">
              <thead><tr><th>Time</th><th>Artist</th><th>Stage</th><th>Status</th><th class="num">Fans</th>@if (manager()) { <th class="num">Actions</th> }</tr></thead>
              <tbody>
                @for (p of visible(); track p.id) {
                  <tr [class.past]="isPast(p)" [class.now]="isLive(p)">
                    <td class="mono tm"><b>{{ t(p.startsAt) }}</b>–{{ t(p.endsAt) }}
                      @if (p.delayMinutes && p.status !== 'CANCELLED') { <s class="faint">{{ t(p.originalStartsAt) }}</s> }</td>
                    <td class="art"><b>{{ p.artist }}</b>@if (p.genre) { <small class="faint">{{ p.genre }}</small> }</td>
                    <td>{{ p.stage }}</td>
                    <td>
                      @if (p.status === 'CANCELLED') { <span class="chip red">Cancelled</span> }
                      @else if (p.status === 'DELAYED') { <span class="chip yellow">+{{ p.delayMinutes }} min</span> }
                      @else if (isLive(p)) { <span class="chip lime">On stage</span> }
                      @else if (isPast(p)) { <span class="chip">Done</span> }
                      @else { <span class="chip green">On time</span> }
                      @if (p.note) { <small class="note">{{ p.note }}</small> }
                    </td>
                    <td class="num mono">{{ p.fans }}</td>
                    @if (manager()) {
                      <td class="num acts">
                        @if (p.status !== 'CANCELLED' && !isPast(p)) {
                          @for (m of [5, 15, 30]; track m) { <button class="btn sm" (click)="delay(p, m, null)" [disabled]="busy()" [title]="'Delay ' + m + ' min'">+{{ m }}</button> }
                          <button class="btn sm ghost round" (click)="openDelay(p)" title="Delay with a note" aria-label="Delay with a note"><sw-icon name="hourglass" [size]="14" /></button>
                          <button class="btn sm ghost round" (click)="askCancel(p)" title="Cancel set" aria-label="Cancel set"><sw-icon name="ban" [size]="14" /></button>
                        }
                        @if (p.status !== 'SCHEDULED') {
                          <button class="btn sm ghost round" (click)="restore(p)" [disabled]="busy()" title="Back to the original time" aria-label="Restore"><sw-icon name="rotate-ccw" [size]="14" /></button>
                        }
                        <button class="btn sm ghost round" (click)="openEdit(p)" title="Edit" aria-label="Edit"><sw-icon name="pencil" [size]="14" /></button>
                        <button class="btn sm ghost round" (click)="remove(p)" [disabled]="busy()" title="Delete" aria-label="Delete"><sw-icon name="trash" [size]="14" /></button>
                      </td>
                    }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="manager() ? 6 : 5"><div class="empty"><p class="title">No sets for this filter</p></div></td></tr>
                }
              </tbody>
            </table>
          }
        </section>

        <aside class="side">
          <section class="panel card notice">
            <div class="card-head"><h2><sw-icon name="megaphone" [size]="16" /> Festival banner</h2></div>
            <p class="muted small">A short line on top of every phone: gates opening late, the whole programme shifting, weather.</p>
            @if (store.notice(); as n) {
              <div class="cur" [class.warn]="n.level === 'WARNING'" [class.delay]="n.level === 'DELAY'"><b>Live now</b>{{ n.text }}</div>
            }
            @if (manager()) {
              <textarea class="ta" rows="3" maxlength="200" [ngModel]="noticeText()" (ngModelChange)="noticeText.set($event)" placeholder="e.g. Gates open 30 min late because of the storm."></textarea>
              <div class="seg">
                @for (l of levels; track l) { <button [class.on]="noticeLevel() === l" (click)="noticeLevel.set(l)">{{ l === 'INFO' ? 'Info' : l === 'DELAY' ? 'Delay' : 'Warning' }}</button> }
              </div>
              <div class="row2">
                <button class="btn primary" (click)="publishNotice()" [disabled]="busy() || noticeText().trim().length < 3">Publish</button>
                @if (store.notice()) { <button class="btn" (click)="clearNotice()" [disabled]="busy()">Remove</button> }
              </div>
            }
          </section>
          <section class="panel card">
            <div class="card-head"><h2><sw-icon name="star" [size]="16" /> Most saved</h2></div>
            @for (p of topFans(); track p.id) {
              <div class="fan"><span class="grow"><b>{{ p.artist }}</b><small class="faint">{{ p.stage }} · {{ t(p.startsAt) }}</small></span><span class="mono">{{ p.fans }}</span></div>
            } @empty { <p class="faint small">No favourites yet.</p> }
            <p class="faint small">Use it to plan staff at busy stages before the set starts.</p>
          </section>
        </aside>
      </div>
    </div>

    @if (draft(); as d) {
      <div class="modal-back" (click)="draft.set(null)">
        <form class="modal" (click)="$event.stopPropagation()" (ngSubmit)="save()">
          <h2><sw-icon [name]="d.id ? 'pencil' : 'plus'" [size]="18" /> {{ d.id ? 'Edit set' : 'Add set' }}</h2>
          <label class="field"><span>Artist</span><input name="artist" [(ngModel)]="d.artist" maxlength="80" required /></label>
          <label class="field"><span>Genre</span><input name="genre" [(ngModel)]="d.genre" maxlength="40" placeholder="optional" /></label>
          <label class="field"><span>Stage</span>
            <select name="stage" [(ngModel)]="d.stageId" required>@for (s of stages(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }</select></label>
          <div class="two">
            <label class="field"><span>Starts (festival time)</span><input name="start" type="datetime-local" [(ngModel)]="d.start" required /></label>
            <label class="field"><span>Length (min)</span><input name="dur" type="number" min="10" max="360" step="5" [(ngModel)]="d.duration" required /></label>
          </div>
          @if (formError()) { <p class="err" role="alert">{{ formError() }}</p> }
          <div class="acts"><button type="button" class="btn" (click)="draft.set(null)">Cancel</button>
            <button class="btn primary" type="submit" [disabled]="busy() || !d.artist.trim() || !d.start">{{ busy() ? 'Saving…' : 'Save' }}</button></div>
        </form>
      </div>
    }

    @if (delaying(); as p) {
      <div class="modal-back" (click)="delaying.set(null)">
        <form class="modal" (click)="$event.stopPropagation()" (ngSubmit)="delay(p, delayMin(), delayNote()); delaying.set(null)">
          <h2><sw-icon name="hourglass" [size]="18" /> Delay {{ p.artist }}</h2>
          <label class="field"><span>Minutes</span><input name="m" type="number" min="5" max="180" step="5" [ngModel]="delayMin()" (ngModelChange)="delayMin.set(+$event)" /></label>
          <label class="field"><span>Reason shown to fans</span><input name="n" maxlength="200" [ngModel]="delayNote()" (ngModelChange)="delayNote.set($event)" placeholder="e.g. Technical check on stage" /></label>
          <p class="faint small">@if (cascade()) { Later sets on {{ p.stage }} move by the same amount. } @else { Only this set moves. }</p>
          <div class="acts"><button type="button" class="btn" (click)="delaying.set(null)">Cancel</button><button class="btn primary" type="submit">Delay {{ delayMin() }} min</button></div>
        </form>
      </div>
    }

    @if (cancelling(); as p) {
      <div class="modal-back" (click)="cancelling.set(null)">
        <form class="modal danger" (click)="$event.stopPropagation()" (ngSubmit)="cancel(p)">
          <h2><sw-icon name="ban" [size]="18" /> Cancel {{ p.artist }}?</h2>
          <p class="muted small">{{ p.fans }} fans saved this set and will be notified.</p>
          <label class="field"><span>Reason shown to fans</span><input name="n" maxlength="200" [ngModel]="delayNote()" (ngModelChange)="delayNote.set($event)" placeholder="e.g. Artist illness" /></label>
          <div class="acts"><button type="button" class="btn" (click)="cancelling.set(null)">Keep it</button><button class="btn danger" type="submit" [disabled]="busy()">Cancel set</button></div>
        </form>
      </div>
    }
  `,
  styles: [`
    .live { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .lc { padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
    .lc.on { background: radial-gradient(120% 100% at 100% 0%, rgba(var(--sw-lime-rgb), .14), transparent 60%), var(--sw-surface); border-color: rgba(var(--sw-lime-rgb), .3); }
    .lc b { font-size: 16px; } .lc small { font-size: 12px; } .nx { color: var(--sw-text-2); margin-top: 4px; }
    .late { color: var(--sw-yellow); font-weight: 600; }
    .pb { height: 4px; border-radius: 99px; background: rgba(255,255,255,.1); overflow: hidden; margin-top: 4px; } .pb i { display: block; height: 100%; background: var(--sw-lime); }
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; }
    .filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
    .sel { height: 40px; border-radius: 14px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); padding: 0 12px; font: inherit; }
    .sel option { background: var(--sw-solid); }
    .chk { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; color: var(--sw-text-2); }
    .art b { display: block; } .art small { font-size: 12px; }
    .tm b { font-size: 14px; } .tm s { display: block; font-size: 11.5px; }
    tr.past td { opacity: .5; } tr.now td { background: rgba(var(--sw-lime-rgb), .07); border-color: rgba(var(--sw-lime-rgb), .3); }
    .note { display: block; font-size: 11.5px; color: var(--sw-text-3); margin-top: 3px; max-width: 220px; }
    .acts { white-space: nowrap; } .acts .btn { margin-left: 4px; } .acts .btn.sm:not(.round) { padding: 0 9px; }
    .side { display: flex; flex-direction: column; gap: 16px; }
    .notice { display: flex; flex-direction: column; gap: 10px; }
    .small { font-size: 12.5px; }
    .cur { padding: 10px 12px; border-radius: 14px; font-size: 13px; background: rgba(143,179,255,.1); border: 1px solid rgba(143,179,255,.3); display: flex; flex-direction: column; gap: 2px; }
    .cur b { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--sw-text-3); }
    .cur.delay { background: rgba(255,201,61,.1); border-color: rgba(255,201,61,.35); } .cur.warn { background: rgba(255,77,109,.12); border-color: rgba(255,77,109,.4); }
    .ta { width: 100%; border-radius: 14px; border: 1px solid var(--sw-line-strong); background: var(--sw-bg-2); color: var(--sw-text); padding: 10px 12px; font: inherit; resize: vertical; }
    .row2 { display: flex; gap: 8px; } .row2 .btn { flex: 1; }
    .fan { display: flex; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sw-line); }
    .fan .grow { flex: 1; display: flex; flex-direction: column; } .fan small { font-size: 12px; }
    .two { display: grid; grid-template-columns: 1fr 140px; gap: 10px; }
    .err { color: #ff98aa; font-size: 13px; }
    @media (max-width: 1200px) { .layout { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineupAdminPage {
  readonly store = inject(OpsStore);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly manager = computed(() => this.auth.hasRole('MANAGER', 'ADMIN'));
  readonly levels: NoticeLevel[] = ['INFO', 'DELAY', 'WARNING'];

  readonly stages = signal<StageView[]>([]);
  readonly sets = signal<PerformanceView[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly now = signal(Date.now());
  readonly day = signal('');
  readonly stage = signal('');
  readonly cascade = signal(true);
  readonly showDone = signal(false);
  readonly noticeText = signal('');
  readonly noticeLevel = signal<NoticeLevel>('INFO');
  readonly draft = signal<Draft | null>(null);
  readonly formError = signal<string | null>(null);
  readonly delaying = signal<PerformanceView | null>(null);
  readonly cancelling = signal<PerformanceView | null>(null);
  readonly delayMin = signal(10);
  readonly delayNote = signal('');

  constructor() {
    effect(() => { this.store.lineupVersion(); const fid = this.store.festivalId(); if (fid) untracked(() => this.load()); });
    const timer = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  readonly days = computed(() => [...new Set(this.sets().map((p) => dayLabel(p.startsAt)))]);
  readonly visible = computed(() => this.sets()
    .filter((p) => (!this.day() || dayLabel(p.startsAt) === this.day()) && (!this.stage() || p.stageId === this.stage()) && (this.showDone() || !this.isPast(p)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.stage.localeCompare(b.stage)));
  readonly topFans = computed(() => [...this.sets()].filter((p) => p.fans > 0 && Date.parse(p.endsAt) > this.now()).sort((a, b) => b.fans - a.fans).slice(0, 6));
  readonly live = computed(() => {
    const t = this.now();
    return this.stages().map((stage) => {
      const l = this.sets().filter((p) => p.stageId === stage.id && p.status !== 'CANCELLED').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const now = l.find((p) => Date.parse(p.startsAt) <= t && Date.parse(p.endsAt) > t) ?? null;
      const next = l.find((p) => Date.parse(p.startsAt) > t) ?? null;
      const progress = now ? (t - Date.parse(now.startsAt)) / (Date.parse(now.endsAt) - Date.parse(now.startsAt)) : 0;
      return { stage, now, next, progress };
    });
  });

  async load() {
    const fid = this.store.festivalId();
    if (!fid) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const l = await firstValueFrom(this.api.opsLineup(fid));
      this.stages.set(l.stages);
      this.sets.set(l.performances);
      if (!this.day() || !this.days().includes(this.day())) {
        const today = dayLabel(new Date().toISOString());
        this.day.set(this.days().includes(today) ? today : this.days()[0] ?? '');
      }
    } catch (e) {
      this.error.set(errorMessage(e, 'Could not load the line-up.'));
    } finally {
      this.loading.set(false);
    }
  }

  t(iso: string) { return hhmm(iso); }
  isPast(p: PerformanceView) { return Date.parse(p.endsAt) <= this.now(); }
  isLive(p: PerformanceView) { return p.status !== 'CANCELLED' && Date.parse(p.startsAt) <= this.now() && Date.parse(p.endsAt) > this.now(); }

  async delay(p: PerformanceView, minutes: number, note: string | null) {
    await this.run(async () => {
      const changed = await firstValueFrom(this.api.delayPerformance(p.id, minutes, note?.trim() || null, this.cascade()));
      this.merge(changed);
      this.toast.success(`${p.artist} delayed ${minutes} min`, changed.length > 1 ? `${changed.length - 1} later sets moved too. Fans notified.` : 'Fans notified.');
    });
    this.delayNote.set('');
  }

  openDelay(p: PerformanceView) { this.delayMin.set(10); this.delayNote.set(''); this.delaying.set(p); }
  askCancel(p: PerformanceView) { this.delayNote.set(''); this.cancelling.set(p); }

  async cancel(p: PerformanceView) {
    await this.run(async () => {
      this.merge([await firstValueFrom(this.api.cancelPerformance(p.id, this.delayNote().trim() || null))]);
      this.toast.success(`${p.artist} cancelled`, 'Fans were notified.');
    });
    this.cancelling.set(null);
  }

  async restore(p: PerformanceView) {
    await this.run(async () => {
      this.merge([await firstValueFrom(this.api.restorePerformance(p.id))]);
      this.toast.success(`${p.artist} is back on schedule`);
    });
  }

  async remove(p: PerformanceView) {
    if (!confirm(`Delete ${p.artist} from the line-up? Use Cancel instead if fans should be told.`)) return;
    await this.run(async () => {
      await firstValueFrom(this.api.deletePerformance(p.id));
      this.sets.update((l) => l.filter((x) => x.id !== p.id));
    });
  }

  openNew() {
    const stageId = this.stage() || this.stages()[0]?.id || '';
    const start = new Date(Math.ceil((Date.now() + 3_600_000) / 900_000) * 900_000).toISOString();
    this.formError.set(null);
    this.draft.set({ id: null, stageId, artist: '', genre: '', start: toLocalInput(start), duration: 60 });
  }

  openEdit(p: PerformanceView) {
    this.formError.set(null);
    this.draft.set({ id: p.id, stageId: p.stageId, artist: p.artist, genre: p.genre ?? '', start: toLocalInput(p.startsAt),
      duration: Math.round((Date.parse(p.endsAt) - Date.parse(p.startsAt)) / 60_000) });
  }

  async save() {
    const d = this.draft(), fid = this.store.festivalId();
    if (!d || !fid) return;
    const startsAt = fromLocalInput(d.start);
    const body = { stageId: d.stageId, artist: d.artist.trim(), genre: d.genre.trim() || null, startsAt,
      endsAt: new Date(Date.parse(startsAt) + Math.max(10, d.duration) * 60_000).toISOString() };
    this.busy.set(true);
    this.formError.set(null);
    try {
      const saved = await firstValueFrom(d.id ? this.api.updatePerformance(d.id, body) : this.api.createPerformance(fid, body));
      this.merge([saved]);
      this.toast.success(d.id ? 'Set updated' : 'Set added', 'Phones update right away.');
      this.draft.set(null);
    } catch (e) {
      this.formError.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async publishNotice() {
    const fid = this.store.festivalId();
    if (!fid) return;
    await this.run(async () => {
      await firstValueFrom(this.api.setNotice(fid, this.noticeText().trim(), this.noticeLevel()));
      this.store.notice.set({ text: this.noticeText().trim(), level: this.noticeLevel() });
      this.noticeText.set('');
      this.toast.success('Banner published', 'It is on every phone now.');
    });
  }

  async clearNotice() {
    const fid = this.store.festivalId();
    if (!fid) return;
    await this.run(async () => {
      await firstValueFrom(this.api.setNotice(fid, null, 'INFO'));
      this.store.notice.set(null);
    });
  }

  private merge(changed: PerformanceView[]) {
    const m = new Map(changed.map((p) => [p.id, p]));
    this.sets.update((l) => {
      const out = l.map((p) => m.get(p.id) ?? p);
      for (const p of changed) if (!l.some((x) => x.id === p.id)) out.push(p);
      return out;
    });
  }

  private async run(fn: () => Promise<void>) {
    this.busy.set(true);
    try { await fn(); } catch (e) { this.toast.error('Action failed', errorMessage(e)); } finally { this.busy.set(false); }
  }
}
