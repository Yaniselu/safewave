import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { ApiService, IconComponent, ToastService, errorMessage } from '@sw/shared';
import { FestivalStore } from '../core/festival.store';

@Component({
  selector: 'sw-feedback',
  imports: [IonContent, FormsModule, RouterLink, IconComponent],
  template: `
    <ion-content>
      <div class="page-pad">
        <div class="page-head"><a routerLink="/tabs/profile" class="back" aria-label="Back"><sw-icon name="arrow-left" /></a><h1>Rate the festival</h1></div>
        <p class="faint lead">Your rating helps organizers improve {{ store.festival()?.name ?? 'the festival' }}. It is shared anonymously in aggregate.</p>

        <div class="panel card">
          <h3>Overall experience</h3>
          <div class="stars" role="radiogroup" aria-label="Overall rating">
            @for (s of five; track s) {
              <button type="button" role="radio" [attr.aria-checked]="rating() === s" [attr.aria-label]="s + ' stars'" [class.on]="s <= rating()" (click)="rating.set(s)"><sw-icon name="star" [size]="30" /></button>
            }
          </div>
          <h3>How safe did you feel?</h3>
          <div class="stars small" role="radiogroup" aria-label="Safety rating">
            @for (s of five; track s) {
              <button type="button" role="radio" [attr.aria-checked]="safety() === s" [attr.aria-label]="s + ' of 5'" [class.on]="s <= (safety() ?? 0)" (click)="safety.set(s)"><sw-icon name="shield-check" [size]="24" /></button>
            }
          </div>
          <label class="field"><span>Anything to add? <small class="faint">(optional)</small></span>
            <textarea rows="4" [ngModel]="comment()" (ngModelChange)="comment.set($event)" maxlength="1000" placeholder="What went well, what should we fix?"></textarea></label>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <button class="btn primary block" (click)="submit()" [disabled]="!rating() || busy()">{{ busy() ? 'Saving…' : existing() ? 'Update rating' : 'Send rating' }}</button>
          @if (existing()) { <p class="faint note">You already rated this festival — sending again updates your rating.</p> }
        </div>
      </div>
    </ion-content>
  `,
  styles: [`
    .lead { font-size: 14px; margin: -4px 0 16px; }
    .card { padding: 18px; display: flex; flex-direction: column; gap: 12px; } h3 { font-size: 15px; }
    .stars { display: flex; gap: 6px; } .stars button { background: none; border: 0; padding: 2px; color: var(--sw-text-3); cursor: pointer; transition: transform .15s, color .15s; }
    .stars button.on { color: #ffc93d; } .stars.small button.on { color: var(--sw-green); } .stars button:active { transform: scale(.9); }
    .err { color: #ff8ca1; font-size: 13px; } .note { font-size: 12.5px; text-align: center; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeedbackPage implements OnInit {
  readonly store = inject(FestivalStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly five = [1, 2, 3, 4, 5];
  readonly rating = signal(0);
  readonly safety = signal<number | null>(null);
  readonly comment = signal('');
  readonly existing = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async ngOnInit() {
    await this.store.ensureLoaded();
    const fid = this.store.festivalId();
    if (!fid) return;
    const mine = await firstValueFrom(this.api.myFeedback(fid)).catch(() => null);
    if (mine) {
      this.existing.set(true);
      this.rating.set(mine.rating);
      this.safety.set(mine.safetyRating);
      this.comment.set(mine.comment ?? '');
    }
  }

  async submit() {
    const fid = this.store.festivalId();
    if (!fid || !this.rating()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.submitFeedback(fid, { rating: this.rating(), safetyRating: this.safety(), comment: this.comment().trim() || null }));
      this.existing.set(true);
      this.toast.success('Thank you!', 'Your rating was saved.');
    } catch (e) { this.error.set(errorMessage(e)); }
    finally { this.busy.set(false); }
  }
}
