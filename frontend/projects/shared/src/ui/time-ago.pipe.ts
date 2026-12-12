import { Pipe, PipeTransform, inject } from '@angular/core';
import { ClockService } from './clock';
import { timeAgo } from './format';

@Pipe({ name: 'ago', pure: false })
export class TimeAgoPipe implements PipeTransform {
  private readonly clock = inject(ClockService);
  transform(iso: string | null | undefined): string {
    return timeAgo(iso, this.clock.now());
  }
}
