/** The festival runs on Bucharest time, whatever the organiser's computer is set to. */
export const FESTIVAL_TZ = 'Europe/Bucharest';

export function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: FESTIVAL_TZ });
}

export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: FESTIVAL_TZ });
}

/** "2026-12-12T21:30" in festival time, for a datetime-local input. */
export function toLocalInput(iso: string): string {
  const p = parts(new Date(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The instant a festival-time "2026-12-12T21:30" stands for, as ISO. */
export function fromLocalInput(local: string): string {
  const [d, t] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  // Offset of the festival zone at that moment (DST-safe: re-check once after correcting).
  let at = guess - offset(guess);
  at = guess - offset(at);
  return new Date(at).toISOString();
}

function offset(ms: number): number {
  const p = parts(new Date(ms));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60_000) * 60_000;
}

function parts(d: Date): Record<'year' | 'month' | 'day' | 'hour' | 'minute', string> {
  const out: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-GB', {
    timeZone: FESTIVAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)) out[x.type] = x.value;
  return out as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
}
