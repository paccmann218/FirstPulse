import type { Priority } from './api';

export const PRIORITY: Record<Priority, { label: string; long: string; color: string; soft: string; text: string }> = {
  P1: { label: 'P1', long: 'Immediate', color: '#E5372B', soft: '#FDE7E4', text: '#B9241A' },
  P2: { label: 'P2', long: 'Urgent', color: '#F2A33A', soft: '#FDF0DC', text: '#9A5A08' },
  P3: { label: 'P3', long: 'Soon', color: '#2F6FEB', soft: '#E3ECFD', text: '#1F4FB0' },
  P4: { label: 'P4', long: 'Info', color: '#7C8796', soft: '#ECEEF1', text: '#4D5664' },
};

export const PENDING = { color: '#B5AC9C', soft: '#EFEAE1', text: '#6B6355' };

export const CATEGORY: Record<string, { label: string; emoji: string }> = {
  trapped: { label: 'Trapped', emoji: '🆘' },
  medical: { label: 'Medical', emoji: '🩺' },
  fire: { label: 'Fire', emoji: '🔥' },
  rising_water: { label: 'Rising water', emoji: '🌊' },
  structural_collapse: { label: 'Collapse', emoji: '🏚️' },
  missing_person: { label: 'Missing person', emoji: '🔎' },
  downed_power_line: { label: 'Downed line', emoji: '⚡' },
  shelter_needed: { label: 'Shelter', emoji: '🏠' },
  supplies_needed: { label: 'Supplies', emoji: '📦' },
  hazard_report: { label: 'Hazard', emoji: '⚠️' },
  other: { label: 'Report', emoji: '📍' },
};

export const UNIT_LABEL: Record<string, string> = {
  water_rescue: 'Water rescue', ems: 'EMS', fire: 'Fire', search_and_rescue: 'Search & rescue',
  utility: 'Utility crew', shelter_logistics: 'Shelter logistics', none: '—',
};

export const LANGUAGE_LABEL: Record<string, string> = {
  en: 'English', es: 'Spanish', vi: 'Vietnamese', zh: 'Chinese', ar: 'Arabic', hi: 'Hindi', fr: 'French',
  pt: 'Portuguese', tr: 'Turkish', tl: 'Tagalog', ur: 'Urdu', ko: 'Korean', ja: 'Japanese', de: 'German',
};

export function timeAgo(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return `${h}h ago`;
}

export function shortId(id: string) {
  return id.slice(-6);
}

export function uuid() {
  return (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}
