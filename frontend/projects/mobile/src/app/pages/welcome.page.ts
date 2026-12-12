import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthService, IconComponent, errorMessage } from '@sw/shared';

interface Slide {
  img: string;
  /** CSS object-position, to keep the photo's subject clear of the text. */
  pos: string;
  chip: string;
  /** Small round badges before the chip text: initials (people) or icon names. */
  badges: { text?: string; icon?: string; bg: string }[];
  title: string[];
  text: string;
}

const SEEN_KEY = 'sw.onboarded';

/**
 * First screens of the app: a three-slide intro over full-bleed festival artwork, then the
 * "how do you want to sign in" screen. Returning users skip straight to the second part.
 */
@Component({
  selector: 'sw-welcome',
  imports: [IonContent, RouterLink, IconComponent],
  template: `
    <ion-content [fullscreen]="true" [scrollY]="false">
      <div class="stage" (pointerdown)="down($event)" (pointerup)="up($event)" (pointercancel)="startX = null">
        <div class="bg" aria-hidden="true">
          @for (s of slides; track s.img; let i = $index) {
            <img [src]="s.img" alt="" [style.object-position]="s.pos" [class.on]="step() === i" decoding="async" />
          }
          <img src="img/auth/beach-please-2022-lights.jpg" alt="" style="object-position: 50% 30%" [class.on]="choosing()" decoding="async" />
        </div>
        <div class="shade" [class.deep]="choosing()" aria-hidden="true"></div>

        @if (!choosing()) {
          <button type="button" class="skip" (click)="choose()">Skip</button>
        }

        <div class="content">
          @if (!choosing()) {
            @for (s of [slide()]; track s.img) {
              <div class="copy">
                <span class="chip">
                  <span class="badges">
                    @for (b of s.badges; track $index) {
                      <i [style.background]="b.bg">@if (b.icon) { <sw-icon [name]="b.icon" [size]="11" [stroke]="2.4" /> } @else { {{ b.text }} }</i>
                    }
                  </span>
                  {{ s.chip }}
                </span>
                <h1>@for (l of s.title; track $index) { <span class="ln" [style.--i]="$index">{{ l + ' ' }}</span> }</h1>
                <p class="lead">{{ s.text }}</p>
              </div>
            }
            <div class="dots" role="tablist" aria-label="Intro">
              @for (s of slides; track s.img; let i = $index) {
                <button type="button" role="tab" class="dot" [class.on]="step() === i" [attr.aria-selected]="step() === i"
                        [attr.aria-label]="'Slide ' + (i + 1)" (click)="step.set(i)"></button>
              }
            </div>
            <button type="button" class="cta primary" (click)="next()">Continue</button>
          } @else {
            <div class="copy choice">
              <h1 class="big">@for (l of ['Dance.', 'Explore.', 'Stay safe.']; track $index) { <span class="ln" [style.--i]="$index">{{ l + ' ' }}</span> }</h1>
              <p class="lead">Log in to see the live crowd map, call the right team when you need help and keep your festival on track.</p>
            </div>
            <div class="buttons">
              <a class="cta primary" routerLink="/login"><sw-icon name="mail" [size]="20" /> Log in with Email</a>
              <a class="cta light" routerLink="/register"><sw-icon name="user-plus" [size]="20" /> Create an Account</a>
              <button type="button" class="demo" (click)="demo()" [disabled]="busy()">
                <sw-icon name="play" [size]="14" /> {{ busy() ? 'Opening the demo…' : 'Just looking? Try the demo as Ana' }}
              </button>
              @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
              <p class="fine">Not an emergency service · in an emergency call <b>112</b><br />
                <a href="/legal/terms.html" target="_blank" rel="noopener">Terms</a> · <a href="/legal/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
            </div>
          }
        </div>
      </div>
    </ion-content>
  `,
  styles: [`
    ion-content { --background: #050506; }
    .stage { position: relative; height: 100%; overflow: hidden; overflow: clip; color: #fff; touch-action: pan-y; user-select: none; }
    .bg, .bg img { position: absolute; inset: 0; }
    .bg { overflow: hidden; overflow: clip; }
    .bg img { width: 100%; height: 100%; object-fit: cover; object-position: center; opacity: 0; transform: scale(1.1);
      transition: opacity .9s ease, transform 1.4s var(--sw-ease); }
    .bg img.on { opacity: 1; transform: scale(1); animation: drift 18s ease-in-out 1.4s infinite alternate; }
    @keyframes drift { from { transform: scale(1); } to { transform: scale(1.07) translateY(-1.5%); } }
    .shade { position: absolute; inset: 0; pointer-events: none; transition: opacity .6s;
      background: linear-gradient(180deg, rgba(0,0,0,.4) 0%, rgba(0,0,0,0) 15%, rgba(0,0,0,0) 40%, rgba(5,5,6,.38) 55%, rgba(5,5,6,.72) 72%, rgba(5,5,6,.94) 88%, #050506 100%); }
    .shade.deep { background: linear-gradient(180deg, rgba(0,0,0,.4) 0%, rgba(0,0,0,0) 15%, rgba(0,0,0,0) 30%, rgba(5,5,6,.5) 46%, rgba(5,5,6,.86) 62%, #050506 80%); }

    .skip { position: absolute; z-index: 2; top: calc(env(safe-area-inset-top, 0px) + 12px); right: 12px; padding: 10px 12px; min-height: 44px;
      background: none; border: 0; color: rgba(255,255,255,.82); font: 560 14.5px/1 var(--sw-font); cursor: pointer; animation: sw-fade .6s .4s both; }

    .content { position: absolute; z-index: 1; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; align-items: center;
      padding: 0 22px calc(env(safe-area-inset-bottom, 0px) + 22px); text-align: center; }
    .copy { display: flex; flex-direction: column; align-items: center; gap: 14px; max-width: 360px; }
    .chip { display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px 4px 4px; border-radius: 999px; background: rgba(255,255,255,.13);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); font: 640 10.5px/1 var(--sw-font); letter-spacing: .09em; text-transform: uppercase;
      animation: sw-rise .6s var(--sw-ease) both; }
    .badges { display: inline-flex; }
    .badges i { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font: 700 8.5px/1 var(--sw-font); font-style: normal;
      color: #111; border: 1.5px solid rgba(20,20,22,.9); letter-spacing: 0; }
    .badges i + i { margin-left: -6px; }
    /* Display type: Bricolage Grotesque condensed, black weight, poster optical size. */
    h1 { margin: 0; font-family: 'Bricolage Grotesque Variable', var(--sw-font-display); font-weight: 800; font-stretch: 75%;
      font-variation-settings: 'opsz' 96; font-size: clamp(54px, 17vw, 76px); line-height: .84; letter-spacing: -.012em;
      text-transform: uppercase; text-shadow: 0 2px 4px rgba(0,0,0,.35), 0 10px 36px rgba(0,0,0,.6); }
    h1 .ln:last-child { color: var(--sw-lime); }
    h1 .ln { display: block; animation: line-in .7s var(--sw-ease) both; animation-delay: calc(90ms + var(--i) * 80ms); }
    @keyframes line-in { from { opacity: 0; transform: translateY(34px) scaleY(1.25) skewY(5deg); filter: blur(8px); } to { opacity: 1; transform: none; filter: none; } }
    .lead { margin: 0; font-size: 14.5px; line-height: 1.45; color: rgba(255,255,255,.86); text-shadow: 0 1px 12px rgba(0,0,0,.6); max-width: 310px; animation: sw-rise .6s var(--sw-ease) .34s both; }

    .dots { display: flex; gap: 6px; margin: 26px 0 22px; }
    .dot { width: 9px; height: 6px; padding: 0; border: 0; border-radius: 3px; background: rgba(255,255,255,.32); cursor: pointer; transition: width .4s var(--sw-ease), background .3s; }
    .dot.on { width: 26px; background: var(--sw-lime); }
    .dot { position: relative; } .dot::before { content: ''; position: absolute; inset: -12px -4px; }

    .cta { width: 100%; max-width: 420px; height: 54px; border-radius: 999px; border: 0; display: flex; align-items: center; justify-content: center; gap: 10px;
      font: 800 16px/1 var(--sw-font); letter-spacing: .05em; text-transform: uppercase; text-decoration: none; cursor: pointer; transition: transform .15s var(--sw-ease), box-shadow .25s; }
    .cta:active { transform: scale(.97); }
    .cta.primary { background: var(--sw-lime); color: #141a02; box-shadow: 0 14px 34px -14px rgba(var(--sw-lime-rgb), .75); }
    .cta.light { background: #f3f4ef; color: #0c0c0d; }

    .choice { gap: 16px; margin-bottom: 26px; }
    .choice h1 { font-size: clamp(60px, 19vw, 84px); }
    .buttons { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .buttons > * { animation: sw-rise .6s var(--sw-ease) both; }
    .buttons > :nth-child(1) { animation-delay: .38s; } .buttons > :nth-child(2) { animation-delay: .46s; } .buttons > :nth-child(n+3) { animation-delay: .54s; }
    .demo { background: none; border: 0; color: var(--sw-lime); font: 560 13.5px/1 var(--sw-font); display: inline-flex; align-items: center; gap: 7px;
      padding: 12px; min-height: 44px; cursor: pointer; }
    .demo:disabled { opacity: .7; }
    .err { margin: 0; font-size: 13px; color: #ff98aa; }
    .fine { margin: 0; font-size: 11.5px; line-height: 1.6; color: rgba(255,255,255,.5); }
    .fine a { color: rgba(255,255,255,.72); text-decoration: underline; }

    @media (max-height: 700px) {
      h1 { font-size: clamp(46px, 14vw, 60px); } .choice h1 { font-size: clamp(50px, 15.5vw, 66px); }
      .copy { gap: 10px; } .dots { margin: 18px 0 16px; } .choice { margin-bottom: 18px; } .lead { font-size: 13.5px; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomePage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly slides: Slide[] = [
    {
      img: 'img/auth/splore-2016-aerial.jpg', pos: '50% 40%', chip: 'Live crowd map',
      badges: [{ text: 'AM', bg: '#d6f33c' }, { text: 'IR', bg: '#ff9ec0' }, { text: 'DV', bg: '#8fd8ff' }],
      title: ['Feel the', 'beat, not', 'the crush'],
      text: 'See how busy every stage, bar and gate is right now, and find the calm way through the crowd.',
    },
    {
      img: 'img/auth/tuska-2019-crowd.jpg', pos: '50% 40%', chip: 'Medics · Security · Staff',
      badges: [{ icon: 'heart-pulse', bg: '#ff6b81' }, { icon: 'shield-check', bg: '#8fb8ff' }, { icon: 'hard-hat', bg: '#ffc55c' }],
      title: ['Help is', 'one tap', 'away'],
      text: 'Say what’s wrong, choose who you need and the right team heads to your spot, with live updates.',
    },
    {
      img: 'img/auth/beach-please-2024-main-stage.jpg', pos: '45% 35%', chip: 'Verified ticket perks',
      badges: [{ icon: 'ticket', bg: '#d6f33c' }, { icon: 'droplets', bg: '#8fd8ff' }, { icon: 'music', bg: '#ffb27a' }],
      title: ['Your', 'festival,', 'sorted'],
      text: 'Add your ticket for a personal guide: the shortest queues, the nearest water and what’s on next.',
    },
  ];

  readonly step = signal(this.seen() ? this.slides.length : 0);
  readonly choosing = computed(() => this.step() >= this.slides.length);
  readonly slide = computed(() => this.slides[Math.min(this.step(), this.slides.length - 1)]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  startX: number | null = null;

  next() {
    if (this.step() < this.slides.length - 1) this.step.update((s) => s + 1);
    else this.choose();
  }

  choose() {
    this.step.set(this.slides.length);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: show the intro again next time */ }
  }

  down(e: PointerEvent) { this.startX = e.clientX; }

  up(e: PointerEvent) {
    if (this.startX === null) return;
    const dx = e.clientX - this.startX;
    this.startX = null;
    if (Math.abs(dx) < 50) return;
    if (dx < 0 && !this.choosing()) this.next();
    else if (dx > 0 && this.step() > 0) this.step.update((s) => s - 1);
  }

  async demo() {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.demoLogin('participant');
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  private seen(): boolean {
    try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
  }
}
