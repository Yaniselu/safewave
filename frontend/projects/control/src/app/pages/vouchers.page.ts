import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, RedeemResult, TimeAgoPipe, errorMessage } from '@sw/shared';

interface Check extends RedeemResult { code: string; at: string; }

/**
 * Staff at a stand (water point, info desk, merch, Gate A) check the voucher code a participant
 * shows from the app's Rewards shop. Each code works exactly once; the server records who
 * redeemed it and when.
 */
@Component({
  selector: 'sw-vouchers',
  imports: [FormsModule, IconComponent, TimeAgoPipe],
  template: `
    <div class="page">
      <div class="page-title"><div><p class="eyebrow">Participant rewards</p><h1>Vouchers</h1>
        <p>Type the 8-character code from the participant's phone. A valid code is marked as used straight away.</p></div></div>

      <div class="cols">
        <form class="panel card redeem" (ngSubmit)="check()">
          <div class="card-head"><h2><sw-icon name="ticket" [size]="16" /> Check a code</h2></div>
          <input class="code" [ngModel]="code()" (ngModelChange)="code.set(clean($event))" name="code" maxlength="9" autocomplete="off" spellcheck="false"
                 placeholder="ABCD EFGH" aria-label="Voucher code" autofocus />
          <button class="btn primary lg block" type="submit" [disabled]="code().length !== 8 || busy()">
            <sw-icon [name]="busy() ? 'loader' : 'check'" [class.spin]="busy()" /> Redeem
          </button>
          @if (error()) { <p class="err" role="alert"><sw-icon name="circle-alert" [size]="15" /> {{ error() }}</p> }
          @if (last(); as r) {
            <div class="verdict" [class.ok]="r.valid" role="status">
              <span class="big"><sw-icon [name]="r.valid ? 'circle-check' : 'circle-alert'" [size]="28" /></span>
              <div><b>{{ r.valid ? 'Valid' : 'Not valid' }} · {{ r.item }}</b><p>{{ r.message }}</p><small class="faint">Holder: {{ r.holder }}</small></div>
            </div>
          }
        </form>

        <section class="panel card">
          <div class="card-head"><h2><sw-icon name="history" [size]="16" /> This session</h2><span class="sub">{{ checks().length }} checked</span></div>
          @if (checks().length) {
            <ul class="log">
              @for (c of checks(); track c.at) {
                <li><span class="chip sm" [class.green]="c.valid" [class.red]="!c.valid">{{ c.valid ? 'Redeemed' : 'Refused' }}</span>
                  <code>{{ c.code.slice(0, 4) }} {{ c.code.slice(4) }}</code><span class="grow">{{ c.item }} · {{ c.holder }}</span><small class="faint">{{ c.at | ago }}</small></li>
              }
            </ul>
          } @else {
            <div class="empty"><sw-icon name="ticket" [size]="22" /><p>Codes you check appear here.</p></div>
          }
        </section>
      </div>
    </div>
  `,
  styles: [`
    .cols { display: grid; grid-template-columns: minmax(320px, 420px) 1fr; gap: 16px; align-items: start; }
    .redeem { display: flex; flex-direction: column; gap: 14px; }
    .code { width: 100%; height: 64px; border-radius: 16px; border: 1px solid var(--sw-line-strong); background: rgba(255,255,255,.04); color: var(--sw-text);
      font: 700 28px var(--sw-font-code); letter-spacing: .18em; text-align: center; text-transform: uppercase; outline: none; }
    .code:focus { border-color: rgba(var(--sw-lime-rgb), .7); box-shadow: 0 0 0 4px rgba(var(--sw-lime-rgb), .12); }
    .err { display: flex; gap: 6px; align-items: center; color: #ff98aa; font-size: 13.5px; }
    .verdict { display: flex; gap: 14px; align-items: flex-start; padding: 16px; border-radius: 16px; background: rgba(255,77,109,.1); border: 1px solid rgba(255,77,109,.35); }
    .verdict.ok { background: rgba(47,224,155,.1); border-color: rgba(47,224,155,.4); }
    .verdict .big { color: #ff98aa; } .verdict.ok .big { color: var(--sw-green); }
    .verdict b { font-size: 16px; } .verdict p { margin: 4px 0; font-size: 14px; color: var(--sw-text-2); }
    .log { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .log li { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 14px; background: var(--sw-surface); font-size: 13.5px; }
    .log code { font: 600 13px var(--sw-font-code); letter-spacing: .08em; }
    .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (max-width: 900px) { .cols { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VouchersPage {
  private readonly api = inject(ApiService);
  readonly code = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly last = signal<RedeemResult | null>(null);
  readonly checks = signal<Check[]>([]);

  clean(v: string) { return (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }

  async check() {
    const code = this.code();
    if (code.length !== 8) return;
    this.busy.set(true);
    this.error.set(null);
    this.last.set(null);
    try {
      const r = await firstValueFrom(this.api.redeemVoucher(code));
      this.last.set(r);
      this.checks.update((l) => [{ ...r, code, at: new Date().toISOString() }, ...l].slice(0, 50));
      if (r.valid) this.code.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
