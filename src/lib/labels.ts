import type { LabelDef } from '../types';

export interface LabelStyle {
  dot: string;
  bg: string;
  text: string;
  border: string;
}

/** Starting label set for every board. Existing 8 labels keep their ids. */
export const DEFAULT_LABELS: readonly LabelDef[] = [
  { id: 'coral', name: 'Coral', color: '#E0653E' },
  { id: 'amber', name: 'Amber', color: '#D99A1C' },
  { id: 'lime', name: 'Lime', color: '#86A33A' },
  { id: 'fern', name: 'Fern', color: '#2F8061' },
  { id: 'teal', name: 'Teal', color: '#1F8D97' },
  { id: 'sky', name: 'Sky', color: '#4A86C2' },
  { id: 'iris', name: 'Iris', color: '#7462C9' },
  { id: 'rose', name: 'Rose', color: '#C55A83' },
] as const;

export const LABEL_COLORS: readonly string[] = [
  '#E0653E',
  '#D99A1C',
  '#86A33A',
  '#2F8061',
  '#1F8D97',
  '#4A86C2',
  '#7462C9',
  '#C55A83',
  '#B4532A',
  '#5B6B7A',
  '#8A6A3B',
  '#3F7A8C',
] as const;

export function defaultLabels(): LabelDef[] {
  return DEFAULT_LABELS.map((label) => ({ ...label }));
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((char) => char + char)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return { r: 224, g: 101, b: 62 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Builds a readable chip style from one hex colour. */
export function getLabelStyle(color: string): LabelStyle {
  const { r, g, b } = hexToRgb(color);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const text = luminance > 0.62 ? '#2B2418' : '#FFFFFF';
  return {
    dot: color,
    bg: `rgba(${r}, ${g}, ${b}, 0.16)`,
    text,
    border: `rgba(${r}, ${g}, ${b}, 0.42)`,
  };
}

export function findLabel(labels: readonly LabelDef[], id: string): LabelDef | null {
  return labels.find((label) => label.id === id) ?? null;
}

export function getLabel(labels: readonly LabelDef[], id: string): LabelDef {
  return findLabel(labels, id) ?? { id, name: 'Label', color: '#8A8F8B' };
}

export function labelStyleFor(labels: readonly LabelDef[], id: string): LabelStyle {
  return getLabelStyle(getLabel(labels, id).color);
}

export function makeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const MEMBER_COLORS: readonly string[] = [
  '#2F6B55',
  '#B94120',
  '#4A86C2',
  '#7462C9',
  '#C55A83',
  '#1F8D97',
  '#8A6A3B',
  '#5B6B7A',
] as const;

export function nextMemberColor(existingCount: number): string {
  return MEMBER_COLORS[existingCount % MEMBER_COLORS.length];
}

export function clampColorChannel(value: number): number {
  return clamp(value);
}
