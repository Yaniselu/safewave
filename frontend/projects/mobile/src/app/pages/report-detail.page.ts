import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, MyReport, RealtimeService, STATUS_LABEL, TimeAgoPipe, clock, errorMessage , SecureSrcDirective } from '@sw/shared';

@Component({
  selector: 'sw-report-detail',
  imports: [IonContent, RouterLink, IconComponent, SecureSrcDirective, TimeAgoPipe],
  template: `
    <ion-content>
      <div class="page-head">
        <a class="back" routerLink="/home" aria-label="Back"><sw-icon name="arrow-left" /></a>
        <div><p class="eyebrow">Your report</p><h1>{{ report()?.categoryLabel ?? 'Report' }}</h1></div>
      </div>
      <div class="body">
        @if (error()) {
          <div class="empty"><sw-icon name="circle-alert" [size]="28" /><p class="title">{{ error() }}</p><button class="btn" (click)="load()">Retry</button></div>
        } @else if (report(); as r) {
          <div class="panel card">
            <div class="row1">
              <span class="chip" [class.yellow]="r.status === 'OPEN'" [class.cyan]="r.status === 'IN_PROGRESS'" [class.green]="r.status === 'RESOLVED'">{{ label[r.status] }}</span>
              <span class="faint">{{ r.createdAt | ago }}</span>
            </div>
            @if (r.zoneName) { <p class="where"><sw-icon name="map-pin" [size]="15" /> {{ r.zoneName }}</p> }
            @if (r.description) { <p class="desc">“{{ r.description }}”</p> }
            @if (r.photoUrl) { <img class="photo" [swSecureSrc]="r.photoUrl" alt="Photo attached to the report" /> }
          </div>
          <h2 class="h">Updates</h2>
          <ol class="timeline">
            @for (e of r.updates.slice().reverse(); track e.id) {
              <li [class.pub]="e.kind === 'PUBLIC_UPDATE'">
                <span class="dot"></span>
                <div>
                  <p>{{ e.message }}</p>
                  <small class="faint">{{ e.actor }} · {{ clock(e.createdAt) }}</small>
                </div>
              </li>
            }
          </ol>
        } @else {
          <div class="skeleton" style="height:160px"></div>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .body { padding: 4px 18px 40px; }
    .card { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
    .row1 { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; }
    .where { display: flex; gap: 6px; align-items: center; color: var(--sw-text-2); }
    .desc { font-size: 15px; } .photo { width: 100%; border-radius: 16px; max-height: 240px; object-fit: cover; }
    .h { font-size: 16px; margin: 22px 0 12px; }
    .timeline { list-style: none; padding: 0; margin: 0; }
    .timeline li { display: flex; gap: 12px; position: relative; padding-bottom: 18px; }
    .timeline li::before { content: ''; position: absolute; left: 5px; top: 14px; bottom: 0; width: 2px; background: var(--sw-surface-3); }
    .timeline li:last-child::before { display: none; }
    .timeline .dot { width: 12px; height: 12px; border-radius: 50%; background: var(--sw-surface-3); margin-top: 4px; flex: none; }
    .timeline li:first-child .dot { background: var(--sw-cyan); box-shadow: 0 0 0 4px rgba(214, 243, 60, .2); }
    .timeline li.pub p { background: rgba(214, 243, 60, .08); border: 1px solid rgba(214, 243, 60, .25); padding: 9px 11px; border-radius: 16px; }
    .timeline small { font-size: 12px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportDetailPage implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly report = signal<MyReport | null>(null);
  readonly error = signal<string | null>(null);
  readonly label = STATUS_LABEL;
  readonly clock = clock;

  ngOnInit() {
    this.load();
    this.realtime.on<{ refId: string }>('notification').pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => { if (e.data.refId === this.id()) this.load(); });
  }

  async load() {
    this.error.set(null);
    try { this.report.set(await firstValueFrom(this.api.myReport(this.id()))); }
    catch (e) { this.error.set(errorMessage(e)); }
  }
}
