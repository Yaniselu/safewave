import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import {
  ApiService, AuthService, IconComponent, NumberTickerComponent, SecureSrcDirective, ShopItem, SpinResult, TimeAgoPipe, ToastService, Voucher, errorMessage,
} from '@sw/shared';
import { FRAMES, RewardsStore } from '../rewards/rewards.store';
import { WheelComponent } from '../rewards/wheel.component';
import { burst } from '../rewards/confetti';

type Tab = 'wheel' | 'missions' | 'badges' | 'shop';

const REASONS: Record<string, string> = {
  CHECK_IN: 'Daily check-in', SPIN: 'Wheel prize', MISSION: 'Mission', ALL_MISSIONS: 'All missions bonus', BADGE: 'Badge bonus', PURCHASE: 'Shop',
};

/**
 * Daily rewards: check in to grow a streak, spin the wheel once a day, finish small missions,
 * collect badges and spend points in the shop. Points are capped (the wallet holds at most
 * `max`), so they are worth spending rather than hoarding.
 */
@Component({
  selector: 'sw-rewards',
  imports: [IonContent, RouterLink, IconComponent, NumberTickerComponent, SecureSrcDirective, TimeAgoPipe, WheelComponent],
  template: `
    <ion-content>
      <div class="page-head">
        <a class="back" routerLink="/home" aria-label="Back"><sw-icon name="arrow-left" /></a>
        <div><p class="eyebrow">Play every day, earn perks</p><h1>Rewards</h1></div>
      </div>

      @if (s(); as st) {
        <div class="body">
          <!-- Wallet + streak -->
          <section class="wallet panel rise">
            <div class="top">
              <div>
                <small>Your points</small>
                <div class="bal"><sw-icon name="coins" [size]="22" /><b><sw-number [value]="st.balance" /></b><span>/ {{ st.max }}</span></div>
              </div>
              <div class="streak" [class.hot]="st.streak > 0" [attr.aria-label]="st.streak + ' day streak'">
                <sw-icon name="flame" [size]="20" /><b>{{ st.streak }}</b><small>day{{ st.streak === 1 ? '' : 's' }}</small>
              </div>
            </div>
            <div class="meter" role="progressbar" [attr.aria-valuenow]="st.balance" aria-valuemin="0" [attr.aria-valuemax]="st.max">
              <i [style.width.%]="(st.balance / st.max) * 100" [class.full]="nearCap()"></i>
            </div>
            @if (goal(); as g) {
              <button class="goal" (click)="tab.set('shop')">
                <span class="gi" [style.--a]="g.item.accent"><sw-icon [name]="g.item.icon" [size]="16" /></span>
                <span class="gt">@if (g.missing > 0) { <b>{{ g.missing }} points to {{ g.item.name }}</b> } @else { <b>You can get {{ g.item.name }} now!</b> }
                  <small>{{ g.item.where }}</small></span>
                <span class="gp"><i [style.width.%]="g.pct"></i></span>
              </button>
            }
            @if (nearCap()) {
              <p class="warn"><sw-icon name="triangle-alert" [size]="14" /> Your wallet is almost full. Points above {{ st.max }} are lost, so treat yourself in the shop.</p>
            }

            <div class="week" aria-label="This week's check-in rewards">
              @for (d of week(); track d.n) {
                <div class="day" [class.done]="d.done" [class.today]="d.today">
                  <span>{{ d.label }}</span><b>+{{ d.pts }}</b>
                  @if (d.done) { <sw-icon name="check" [size]="12" [stroke]="3" /> }
                </div>
              }
            </div>

            @if (st.checkedInToday) {
              <button class="btn block lg checked" disabled><sw-icon name="circle-check" /> Checked in · back in {{ countdown() }}</button>
            } @else {
              <button class="btn primary block lg sheen pulse-glow" (click)="checkIn()" [disabled]="busy()">
                <sw-icon name="calendar-check" /> Check in · +{{ todayPts() }} points
              </button>
            }
            <div class="perks">
              <span><sw-icon name="trophy" [size]="14" /> Best streak {{ st.bestStreak }}</span>
              <span><sw-icon name="gem" [size]="14" /> {{ store.earnedBadges() }}/{{ st.badges.length }} badges</span>
            </div>
          </section>

          <div class="tabs seg" role="tablist">
            @for (t of tabs; track t.id) {
              <button role="tab" [class.on]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)">
                {{ t.label }} @if (t.id === 'wheel' && store.spinsLeft() > 0) { <i class="dot"></i> }
              </button>
            }
          </div>

          @switch (tab()) {
            @case ('wheel') {
              <section class="wheel-box rise">
                <sw-wheel #wheel [slices]="st.wheel" (stopped)="onStopped()" (hubTap)="spin()" />
                @if (result(); as r) {
                  <div class="result pop-in" [class.win]="r.won" role="status">
                    <span class="ri"><sw-icon [name]="r.won ? 'party-popper' : 'waves'" [size]="20" /></span>
                    <div><b>{{ r.won ? 'You won!' : 'No win this time' }}</b><p>{{ r.message }}</p>
                      @if (r.voucher) { <button class="btn sm primary" (click)="openVoucher.set(r.voucher)">Show voucher</button> }</div>
                  </div>
                }
                <button class="btn primary block lg sheen" (click)="spin()" [disabled]="spinning() || store.spinsLeft() === 0">
                  <sw-icon name="rotate-cw" [class.spin]="spinning()" />
                  @if (spinning()) { Spinning… } @else if (store.spinsLeft() > 0) { Spin the wheel } @else { Next free spin in {{ countdown() }} }
                </button>
                <p class="faint small center">
                  {{ st.freeSpinAvailable ? '1 free spin today' : 'Free spin used today' }}@if (st.bonusSpins) { · {{ st.bonusSpins }} bonus spin{{ st.bonusSpins === 1 ? '' : 's' }} }
                  · <button class="link" (click)="showOdds.set(!showOdds())">{{ showOdds() ? 'Hide' : 'See' }} the odds</button>
                </p>
                @if (showOdds()) {
                  <ul class="odds panel pop-in">
                    @for (o of st.wheel; track o.id) {
                      <li><i [style.background]="o.color ?? '#24324a'"></i><span>{{ o.label }}</span><b>{{ o.chance }}%</b></li>
                    }
                    <li class="note">The result is drawn on the server, never in the app. Slices look the same size but have different chances.</li>
                  </ul>
                }
              </section>
            }
            @case ('missions') {
              <section class="list rise">
                <p class="faint small">Resets at midnight · finish them all for +25 bonus points.</p>
                @for (m of st.missions; track m.id) {
                  <a class="mission panel" [class.done]="m.done" (click)="goMission(m.id)">
                    <span class="ico" [class.lime]="m.done"><sw-icon [name]="m.done ? 'check' : m.icon" [size]="16" /></span>
                    <span class="t"><b>{{ m.title }}</b><small>{{ m.description }}</small></span>
                    <span class="pts">{{ m.points ? '+' + m.points : m.id === 'SPIN' ? 'prize' : '' }}</span>
                  </a>
                }
                <div class="progress"><i [style.width.%]="missionPct()"></i></div>
                <p class="faint small center">{{ missionsDone() }} of {{ st.missions.length }} done today</p>

                @if (st.history.length) {
                  <h3 class="h3">Recent points</h3>
                  <ul class="hist panel">
                    @for (h of st.history; track $index) {
                      <li><span>{{ reason(h.reason) }}<small>{{ h.at | ago }}</small></span><b [class.neg]="h.delta < 0">{{ h.delta > 0 ? '+' : '' }}{{ h.delta }}</b></li>
                    }
                  </ul>
                }
              </section>
            }
            @case ('badges') {
              <section class="badges rise">
                @for (b of st.badges; track b.id) {
                  <div class="badge" [class.on]="!!b.earnedAt" [attr.aria-label]="b.title + (b.earnedAt ? ', earned' : ', locked')">
                    <span class="medal"><sw-icon [name]="b.earnedAt ? b.icon : 'lock'" [size]="22" /></span>
                    <b>{{ b.title }}</b>
                    <small>{{ b.earnedAt ? (b.earnedAt | ago) : b.description }}</small>
                  </div>
                }
              </section>
            }
            @case ('shop') {
              <section class="shop rise">
                @if (activeVouchers().length) {
                  <h3 class="h3">My vouchers</h3>
                  @for (v of activeVouchers(); track v.id) {
                    <button class="voucher" [style.--a]="v.accent" (click)="openVoucher.set(v)">
                      <span class="ico"><sw-icon [name]="v.icon" [size]="18" /></span>
                      <span class="t"><b>{{ v.name }}</b><small>{{ v.where }} · tap to show the code</small></span>
                      <code>{{ v.code.slice(0, 4) }}·{{ v.code.slice(4) }}</code>
                    </button>
                  }
                }

                @for (group of shopGroups(); track group.title) {
                  <h3 class="h3">{{ group.title }}</h3>
                  @for (i of group.items; track i.id) {
                    <div class="item panel" [style.--a]="i.accent" [class.can]="st.balance >= i.cost && i.held < i.limit">
                      <span class="ico"><sw-icon [name]="i.icon" [size]="18" /></span>
                      <span class="t"><b>{{ i.name }}</b><small>{{ i.description }}</small>
                        <small class="where"><sw-icon name="map-pin" [size]="11" /> {{ i.where }}</small>
                        @if (i.held) { <small class="held">You have {{ i.held }}{{ i.limit > 1 ? ' of ' + i.limit : '' }}</small> }</span>
                      <button class="btn sm price" [class.primary]="st.balance >= i.cost && i.held < i.limit" (click)="buy(i)"
                              [disabled]="busy() || st.balance < i.cost || i.held >= i.limit"
                              [attr.aria-label]="'Get ' + i.name + ' for ' + i.cost + ' points'">
                        <sw-icon name="coins" [size]="13" /> {{ i.cost }}
                      </button>
                    </div>
                  }
                }

                <h3 class="h3">Profile frames</h3>
                <div class="frames">
                  @for (f of frames(); track f.id) {
                    <div class="frame" [class.eq]="st.equippedFrame === f.id">
                      <span class="ring" [style.background]="ring(f.id)">
                        <span class="av">@if (auth.user()?.avatarUrl; as url) { <img [swSecureSrc]="url" alt="" /> } @else { {{ initials() }} }</span>
                      </span>
                      <b>{{ f.name }}</b>
                      @if (f.held) {
                        <button class="btn sm" [class.primary]="st.equippedFrame !== f.id" (click)="equip(st.equippedFrame === f.id ? null : f.id)">
                          {{ st.equippedFrame === f.id ? 'Remove' : 'Wear' }}
                        </button>
                      } @else {
                        <button class="btn sm" (click)="buy(f)" [disabled]="busy() || st.balance < f.cost"><sw-icon name="coins" [size]="13" /> {{ f.cost }}</button>
                      }
                    </div>
                  }
                </div>

                <p class="faint small center">Vouchers are single-use and checked by festival staff. Points have no cash value.</p>
              </section>
            }
          }
        </div>
      } @else {
        <div class="body"><div class="skeleton" style="height: 260px"></div><div class="skeleton" style="height: 340px; margin-top: 14px"></div></div>
      }

      @if (openVoucher(); as v) {
        <div class="sheet-bg" (click)="openVoucher.set(null)"></div>
        <div class="sheet pop-in" role="dialog" aria-modal="true" [attr.aria-label]="v.name" [style.--a]="v.accent">
          <span class="ico lg"><sw-icon [name]="v.icon" [size]="22" /></span>
          <h2>{{ v.name }}</h2>
          <p class="faint">{{ v.description }}</p>
          <p class="where-big"><sw-icon name="map-pin" [size]="14" /> {{ v.where }}</p>
          <div class="code">{{ v.code.slice(0, 4) }} {{ v.code.slice(4) }}</div>
          <p class="faint small">Show this code to staff. It works once.</p>
          <button class="btn block lg" (click)="openVoucher.set(null)">Close</button>
        </div>
      }
    </ion-content>
  `,
  styles: [`
    .body { padding: 4px 16px 120px; display: flex; flex-direction: column; gap: 14px; }
    .wallet { padding: 18px; display: flex; flex-direction: column; gap: 14px; position: relative; overflow: hidden;
      background: radial-gradient(120% 90% at 100% 0%, rgba(214,243,60,.16), transparent 55%), var(--sw-surface); }
    .top { display: flex; justify-content: space-between; align-items: flex-start; }
    .top small { color: var(--sw-text-3); font-size: 12.5px; }
    .bal { display: flex; align-items: baseline; gap: 8px; margin-top: 4px; color: var(--sw-lime); }
    .bal b { font: 760 40px/1 var(--sw-font-display); letter-spacing: -.03em; color: var(--sw-text); }
    .bal span { color: var(--sw-text-3); font-size: 14px; }
    .bal sw-icon { align-self: center; }
    .streak { display: grid; justify-items: center; padding: 10px 14px; border-radius: 18px; background: var(--sw-surface-2); color: var(--sw-text-3); min-width: 70px; }
    .streak b { font: 760 24px/1.1 var(--sw-font-display); color: var(--sw-text-2); }
    .streak small { font-size: 11px; }
    .streak.hot { background: linear-gradient(160deg, rgba(255,138,61,.28), rgba(255,77,109,.18)); color: #ffb37a; }
    .streak.hot b { color: #fff; }
    .streak.hot sw-icon { animation: sw-flicker 1.6s ease-in-out infinite; }
    @keyframes sw-flicker { 0%,100% { transform: scale(1) rotate(-2deg); } 50% { transform: scale(1.12) rotate(3deg); } }
    .meter { height: 8px; border-radius: 99px; background: var(--sw-surface-2); overflow: hidden; }
    .meter i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #9dff6a, var(--sw-lime)); transition: width .8s var(--sw-ease); }
    .meter i.full { background: linear-gradient(90deg, var(--sw-yellow), var(--sw-orange)); }
    .warn { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; color: #ffd59a; margin-top: -4px; }
    .warn sw-icon { margin-top: 2px; flex: none; }
    .week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
    .day { position: relative; display: grid; justify-items: center; gap: 4px; padding: 8px 0; border-radius: 14px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .day span { font-size: 10.5px; color: var(--sw-text-3); }
    .day b { font: 700 12.5px/1 var(--sw-font-display); color: var(--sw-text-2); }
    .day.done { background: rgba(var(--sw-lime-rgb), .14); border-color: rgba(var(--sw-lime-rgb), .35); }
    .day.done b { color: var(--sw-lime); }
    .day sw-icon { position: absolute; top: -5px; right: -4px; width: 16px; height: 16px; border-radius: 50%; background: var(--sw-lime); color: #151a02; display: grid; place-items: center; }
    .day.today:not(.done) { border-color: var(--sw-lime); box-shadow: 0 0 0 3px rgba(var(--sw-lime-rgb), .15); }
    .checked { color: var(--sw-text-2); }
    .pulse-glow { animation: sw-glowpulse 2.2s ease-in-out infinite; }
    @keyframes sw-glowpulse { 0%,100% { box-shadow: 0 0 0 0 rgba(214,243,60,.0); } 50% { box-shadow: 0 0 0 6px rgba(214,243,60,.18), 0 10px 30px -8px rgba(214,243,60,.6); } }
    .perks { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 12.5px; color: var(--sw-text-2); }
    .perks span { display: inline-flex; gap: 6px; align-items: center; }
    .tabs { width: 100%; display: grid; grid-template-columns: repeat(4, 1fr); }
    .tabs button { position: relative; }
    .tabs .dot { position: absolute; top: 6px; right: 10px; width: 7px; height: 7px; background: var(--sw-red); }
    .wheel-box { display: flex; flex-direction: column; gap: 16px; padding-top: 16px; }
    .goal { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; align-items: center; padding: 10px 12px; border-radius: 16px; text-align: left;
      background: rgba(255,255,255,.04); border: 1px solid var(--sw-line); color: var(--sw-text); font: inherit; cursor: pointer; }
    .goal .gi { grid-row: span 2; width: 36px; height: 36px; border-radius: 12px; display: grid; place-items: center; background: color-mix(in srgb, var(--a) 22%, transparent); color: var(--a); }
    .goal .gt { display: grid; gap: 1px; } .goal .gt b { font-size: 13.5px; font-weight: 620; } .goal .gt small { font-size: 11.5px; color: var(--sw-text-3); }
    .goal .gp { grid-column: 2; height: 5px; border-radius: 99px; background: var(--sw-surface-2); overflow: hidden; }
    .goal .gp i { display: block; height: 100%; background: var(--sw-lime); border-radius: inherit; transition: width .8s var(--sw-ease); }
    .result .ri { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-3); flex: none; }
    .result.win .ri { background: var(--sw-lime); color: #151a02; }
    .result div { display: grid; gap: 4px; justify-items: start; } .result b { font-size: 15px; }
    .where { display: inline-flex !important; align-items: center; gap: 4px; color: var(--sw-text-2) !important; }
    .where-big { display: inline-flex; gap: 6px; align-items: center; color: var(--sw-text); font-weight: 560; }
    .item.can { border-color: color-mix(in srgb, var(--a) 45%, transparent); }
    .price { min-width: 74px; }
    .result { display: flex; gap: 10px; align-items: center; padding: 12px 14px; border-radius: 16px; background: var(--sw-surface-2); border: 1px solid var(--sw-line); }
    .result p { font-size: 14px; }
    .result.win { background: rgba(var(--sw-lime-rgb), .14); border-color: rgba(var(--sw-lime-rgb), .4); color: var(--sw-lime-2); }
    .result.win p { color: var(--sw-text); }
    .small { font-size: 12.5px; } .center { text-align: center; }
    .link { background: none; border: 0; color: var(--sw-lime); font: inherit; text-decoration: underline; cursor: pointer; padding: 0; }
    .odds { list-style: none; margin: 0; padding: 10px 14px; display: grid; gap: 7px; }
    .odds li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
    .odds li i { width: 10px; height: 10px; border-radius: 3px; flex: none; }
    .odds li span { flex: 1; } .odds li b { font-variant-numeric: tabular-nums; }
    .odds .note { color: var(--sw-text-3); font-size: 12px; padding-top: 4px; border-top: 1px solid var(--sw-line); }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .mission { display: flex; align-items: center; gap: 12px; padding: 13px 14px; cursor: pointer; }
    .mission .t, .item .t, .voucher .t { flex: 1; display: grid; gap: 2px; text-align: left; }
    .mission .t b, .item .t b, .voucher .t b { font-size: 14.5px; font-weight: 600; }
    .mission .t small, .item .t small, .voucher .t small { color: var(--sw-text-3); font-size: 12.5px; }
    .mission .pts { font: 700 13px var(--sw-font-display); color: var(--sw-lime); }
    .mission.done { opacity: .62; } .mission.done .t b { text-decoration: line-through; }
    .progress { height: 6px; border-radius: 99px; background: var(--sw-surface-2); overflow: hidden; margin-top: 4px; }
    .progress i { display: block; height: 100%; background: var(--sw-lime); border-radius: inherit; transition: width .6s var(--sw-ease); }
    .h3 { font-size: 15px; font-weight: 600; margin: 10px 2px 0; }
    .hist { list-style: none; margin: 0; padding: 6px 14px; }
    .hist li { display: flex; justify-content: space-between; align-items: center; padding: 9px 0; border-bottom: 1px solid var(--sw-line); font-size: 13.5px; }
    .hist li:last-child { border-bottom: 0; }
    .hist small { display: block; color: var(--sw-text-3); font-size: 11.5px; }
    .hist b { color: var(--sw-lime); font-variant-numeric: tabular-nums; } .hist b.neg { color: var(--sw-text-2); }
    .badges { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .badge { display: grid; justify-items: center; text-align: center; gap: 6px; padding: 14px 8px; border-radius: 18px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .badge .medal { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: var(--sw-surface-2); color: var(--sw-text-3); }
    .badge b { font-size: 12.5px; font-weight: 620; color: var(--sw-text-2); }
    .badge small { font-size: 11px; color: var(--sw-text-3); line-height: 1.3; }
    .badge.on { background: linear-gradient(170deg, rgba(var(--sw-lime-rgb), .12), var(--sw-surface)); border-color: rgba(var(--sw-lime-rgb), .3); }
    .badge.on .medal { background: radial-gradient(circle at 35% 30%, #f4ff9a, var(--sw-lime) 55%, #8fb31b); color: #151a02;
      box-shadow: 0 0 0 4px rgba(var(--sw-lime-rgb), .15), 0 10px 22px -8px rgba(214,243,60,.7); }
    .badge.on b { color: var(--sw-text); }
    .shop { display: flex; flex-direction: column; gap: 10px; }
    .frames { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    .frame { display: grid; justify-items: center; gap: 8px; padding: 14px 10px; border-radius: 18px; background: var(--sw-surface); border: 1px solid var(--sw-line); }
    .frame.eq { border-color: rgba(var(--sw-lime-rgb), .5); }
    .frame b { font-size: 13px; }
    .ring { width: 66px; height: 66px; border-radius: 50%; padding: 4px; display: grid; animation: sw-ringspin 6s linear infinite; }
    .av { border-radius: 50%; background: #1a1b1d; display: grid; place-items: center; overflow: hidden; font: 700 18px var(--sw-font-display); animation: sw-ringspin 6s linear infinite reverse; }
    .av img { width: 100%; height: 100%; object-fit: cover; }
    @keyframes sw-ringspin { to { transform: rotate(360deg); } }
    .item { display: flex; align-items: center; gap: 12px; padding: 13px 14px; }
    .item .ico, .voucher .ico, .sheet .ico { background: color-mix(in srgb, var(--a) 20%, transparent); color: var(--a); }
    .held { color: var(--sw-lime) !important; }
    .voucher { display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 18px; cursor: pointer; color: var(--sw-text);
      border: 1px dashed color-mix(in srgb, var(--a) 60%, transparent); background: color-mix(in srgb, var(--a) 10%, rgba(255,255,255,.04)); font: inherit; }
    .voucher code { font: 700 13px var(--sw-font-code); letter-spacing: .06em; color: var(--a); }
    .sheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,.6); z-index: 50; }
    .sheet { position: fixed; left: 16px; right: 16px; bottom: calc(env(safe-area-inset-bottom, 0px) + 16px); z-index: 51; padding: 24px 20px 18px; border-radius: 28px;
      background: #1a1b1d; border: 1px solid var(--sw-line-strong); display: grid; justify-items: center; gap: 10px; text-align: center; }
    .sheet h2 { font-size: 20px; }
    .sheet .code { font: 760 34px/1 var(--sw-font-code); letter-spacing: .12em; padding: 18px 20px; border-radius: 18px; background: #fff; color: #111; width: 100%; }
    @media (prefers-reduced-motion: reduce) { .ring, .av, .streak.hot sw-icon, .pulse-glow { animation: none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RewardsPage implements OnInit, OnDestroy {
  readonly store = inject(RewardsStore);
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly wheel = viewChild<WheelComponent>('wheel');
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  readonly tabs: { id: Tab; label: string }[] = [
    { id: 'wheel', label: 'Wheel' }, { id: 'missions', label: 'Missions' }, { id: 'badges', label: 'Badges' }, { id: 'shop', label: 'Shop' },
  ];
  readonly tab = signal<Tab>('wheel');
  readonly busy = signal(false);
  readonly spinning = signal(false);
  readonly showOdds = signal(false);
  readonly result = signal<SpinResult | null>(null);
  readonly openVoucher = signal<Voucher | null>(null);
  private pending: SpinResult | null = null;
  private readonly now = signal(Date.now());
  private timer = 0;

  readonly s = this.store.state;
  readonly nearCap = computed(() => { const s = this.s(); return !!s && s.balance >= s.max * 0.85; });
  readonly todayPts = computed(() => this.s()?.missions.find((m) => m.id === 'CHECK_IN')?.points ?? 10);
  readonly missionsDone = computed(() => this.s()?.missions.filter((m) => m.done).length ?? 0);
  readonly missionPct = computed(() => { const s = this.s(); return s ? (this.missionsDone() / s.missions.length) * 100 : 0; });
  readonly activeVouchers = computed(() => this.s()?.vouchers.filter((v) => v.status === 'ACTIVE') ?? []);
  readonly frames = computed(() => this.s()?.shop.filter((i) => i.kind === 'FRAME') ?? []);
  /** Shop sections in server order (Food & drink, Comfort, Experiences, Extras); frames are shown separately. */
  readonly shopGroups = computed(() => {
    const groups = new Map<string, ShopItem[]>();
    for (const i of this.s()?.shop ?? []) {
      if (i.kind === 'FRAME') continue;
      groups.set(i.group, [...(groups.get(i.group) ?? []), i]);
    }
    return [...groups].map(([title, items]) => ({ title, items }));
  });

  /** The cheapest voucher not yet affordable (or the best one you can already get): a clear goal. */
  readonly goal = computed(() => {
    const s = this.s();
    if (!s) return null;
    const v = s.shop.filter((i) => i.kind === 'VOUCHER' && i.held < i.limit).sort((a, b) => a.cost - b.cost);
    const next = v.find((i) => i.cost > s.balance) ?? v[v.length - 1];
    if (!next) return null;
    return { item: next, missing: Math.max(0, next.cost - s.balance), pct: Math.min(100, (s.balance / next.cost) * 100) };
  });

  /** A 7-day strip of the current streak window and what each day pays. */
  readonly week = computed(() => {
    const s = this.s();
    if (!s) return [];
    const today = s.checkedInToday ? s.streak : s.streak + 1; // today's streak day
    const start = today - ((today - 1) % 7);
    return Array.from({ length: 7 }, (_, n) => {
      const day = start + n;
      return { n, label: 'D' + day, pts: 10 + 5 * Math.min(6, day - 1), done: day < today || (day === today && s.checkedInToday), today: day === today };
    });
  });

  readonly countdown = computed(() => {
    const s = this.s();
    if (!s) return '';
    const ms = Math.max(0, new Date(s.nextResetAt).getTime() - this.now());
    const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
    return h ? `${h}h ${m}m` : `${m}m`;
  });

  ngOnInit() {
    this.store.load(true);
    this.timer = window.setInterval(() => this.now.set(Date.now()), 30_000);
  }

  ngOnDestroy() { clearInterval(this.timer); }

  initials() { return (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }
  ring(id: string) { return FRAMES[id]; }
  reason(r: string) { return REASONS[r] ?? r; }

  async checkIn() {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.checkIn());
      this.store.set(r.state);
      this.vibrate(30);
      burst(document.querySelector('.wallet') as HTMLElement | null, 26);
      this.toast.success(`Day ${r.streak} streak!`,
        r.credited < r.points ? `+${r.credited} points (wallet full)` : `+${r.points} points`);
      this.store.announce(r.badges);
    } catch (e) {
      this.toast.error('Could not check in', errorMessage(e));
      this.store.load(true);
    } finally {
      this.busy.set(false);
    }
  }

  async spin() {
    if (this.spinning()) return;
    this.spinning.set(true);
    this.result.set(null);
    try {
      const r = await firstValueFrom(this.api.spin());
      this.pending = r;
      this.vibrate(15);
      const w = this.wheel();
      if (w) w.spinTo(r.index, this.reducedMotion); else this.onStopped();
    } catch (e) {
      this.spinning.set(false);
      this.toast.error('Could not spin', errorMessage(e));
      this.store.load(true);
    }
  }

  onStopped() {
    const r = this.pending;
    this.pending = null;
    this.spinning.set(false);
    if (!r) return;
    this.result.set(r);
    this.store.set(r.state);
    if (r.won) { this.vibrate([30, 40, 60]); burst(document.querySelector('.wheel-box') as HTMLElement | null, r.credited >= 100 ? 70 : 36); }
    this.store.announce(r.badges);
  }

  async buy(i: ShopItem) {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.buyReward(i.id));
      this.store.set(r.state);
      this.vibrate(25);
      this.toast.success(`${i.name} is yours`, i.kind === 'FRAME' ? 'Now on your profile photo.' : i.kind === 'VOUCHER' ? `Show the code at ${i.where}.` : undefined);
      if (r.voucher) this.openVoucher.set(r.voucher);
      this.store.announce(r.badges);
    } catch (e) {
      this.toast.error('Could not buy this', errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async equip(frame: string | null) {
    try { this.store.set(await firstValueFrom(this.api.equipFrame(frame))); }
    catch (e) { this.toast.error('Could not change the frame', errorMessage(e)); }
  }

  goMission(id: string) {
    if (id === 'SPIN') this.tab.set('wheel');
    else if (id === 'VIEW_MAP' || id === 'PLAN_ROUTE') this.router.navigateByUrl('/map');
    else if (id === 'ASK_VELO') this.router.navigateByUrl('/velo');
  }

  private vibrate(p: number | number[]) { try { navigator.vibrate?.(p); } catch { /* not supported */ } }
}
