import { COLOR_NAMES, type Color } from '@/game/constants';

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('fr-FR').format(value);
}

export function colorLabel(color: Color): string {
  return COLOR_NAMES[color];
}

export function placementLabel(place: number): string {
  if (place === 1) return '1er';
  return `${place}e`;
}

export function slotLabel(slot: Color): string {
  return `Salon ${slot + 1}`;
}

export function utcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function shortenName(name: string, max = 14): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}
