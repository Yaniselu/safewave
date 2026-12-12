import { VenueKind } from '../api/models';

export const VENUE_META: Record<VenueKind, { icon: string; label: string; color: string }> = {
  STAGE: { icon: 'music', label: 'Stage', color: '#a78bfa' },
  MEDICAL: { icon: 'heart-pulse', label: 'Medical', color: '#ff4d6d' },
  INFO: { icon: 'info', label: 'Info point', color: '#2ee6ff' },
  WATER: { icon: 'droplets', label: 'Water refill', color: '#3d9bff' },
  TOILET: { icon: 'toilet', label: 'Toilets', color: '#94a3b8' },
  FOOD: { icon: 'utensils', label: 'Food', color: '#ffb23d' },
  BAR: { icon: 'beer', label: 'Bar', color: '#ffc93d' },
  ENTRANCE: { icon: 'ticket', label: 'Entrance', color: '#2fe09b' },
  EXIT: { icon: 'door-open', label: 'Emergency exit', color: '#2fe09b' },
  CHARGING: { icon: 'battery-charging', label: 'Charging', color: '#7dd3fc' },
  LOCKER: { icon: 'lock', label: 'Lockers', color: '#94a3b8' },
  SECURITY: { icon: 'shield-check', label: 'Security', color: '#60a5fa' },
};
