import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { Observable, Subject, filter, map } from 'rxjs';
import { AuthService } from '../api/auth.service';

export interface Envelope<T = unknown> { type: string; data: T; at: string; }
export type ConnectionState = 'connecting' | 'online' | 'offline';

/**
 * One STOMP connection per app. Authenticates on CONNECT with the current access token and
 * re-subscribes after reconnects. The server decides which topics a user may subscribe to.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly auth = inject(AuthService);
  private readonly events = new Subject<Envelope>();
  private client: Client | null = null;
  private readonly wanted = new Set<string>();
  private readonly active = new Map<string, StompSubscription>();
  readonly state = signal<ConnectionState>('offline');
  private readonly resync = new Subject<void>();
  private readonly recent = new Set<string>();
  private connectedOnce = false;
  /**
   * Fires after every reconnect (not the first connect). Events sent while the socket was down are
   * lost, so stores reload their state from the API when this fires.
   */
  readonly reconnected: Observable<void> = this.resync.asObservable();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  connect() {
    if (this.client) return;
    // Same origin by default; a deployment can point the socket elsewhere (see <meta name="sw-realtime-url">).
    const configured = document.querySelector<HTMLMetaElement>('meta[name="sw-realtime-url"]')?.content.trim();
    const url = configured || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.client = new Client({
      brokerURL: url,
      reconnectDelay: 3000,
      heartbeatIncoming: 20000,
      heartbeatOutgoing: 20000,
      beforeConnect: async (c) => {
        this.state.set('connecting');
        if (this.auth.tokenExpiresSoon()) await this.auth.refresh();
        c.connectHeaders = { Authorization: `Bearer ${this.auth.token() ?? ''}` };
      },
      onConnect: () => {
        this.state.set('online');
        this.active.clear();
        this.wanted.forEach((d) => this.doSubscribe(d));
        if (this.connectedOnce) this.resync.next();
        this.connectedOnce = true;
      },
      onWebSocketClose: () => this.state.set('offline'),
      onStompError: () => this.state.set('offline'),
    });
    this.client.activate();
  }

  disconnect() {
    this.client?.deactivate();
    this.client = null;
    this.connectedOnce = false;
    this.active.clear();
    this.wanted.clear();
    this.state.set('offline');
  }

  /**
   * `opsTopics`: the organizer topics the server said this person may receive (management gets the
   * whole festival, field staff only their own team's topic). Participants pass none.
   */
  watchFestival(festivalId: string, opsTopics: string[] = []) {
    this.subscribe(`/topic/festival.${festivalId}.public`);
    const prefix = `/topic/festival.${festivalId}.ops`;
    opsTopics.filter((t) => t === prefix || t.startsWith(prefix + '.')).forEach((t) => this.subscribe(t));
    this.subscribe('/user/queue/notifications');
  }

  unwatchAll() {
    this.active.forEach((s) => s.unsubscribe());
    this.active.clear();
    this.wanted.clear();
  }

  on<T = unknown>(...types: string[]): Observable<Envelope<T>> {
    return this.events.pipe(filter((e) => types.includes(e.type)), map((e) => e as Envelope<T>));
  }

  all(): Observable<Envelope> {
    return this.events.asObservable();
  }

  private subscribe(destination: string) {
    this.wanted.add(destination);
    if (this.client?.connected) this.doSubscribe(destination);
  }

  private doSubscribe(destination: string) {
    if (!this.client || this.active.has(destination)) return;
    const sub = this.client.subscribe(destination, (msg: IMessage) => {
      // Someone on two teams gets an event shared by both teams twice: deliver it once.
      if (this.recent.has(msg.body)) return;
      this.recent.add(msg.body);
      if (this.recent.size > 64) this.recent.delete(this.recent.values().next().value as string);
      try {
        this.events.next(JSON.parse(msg.body) as Envelope);
      } catch { /* ignore malformed frames */ }
    });
    this.active.set(destination, sub);
  }
}
