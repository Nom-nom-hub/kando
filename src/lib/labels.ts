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

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Picks white or dark ink for a fill colour, whichever has more contrast. */
export function readableTextOn(hex: string): '#FFFFFF' | '#1C231F' {
  const { r, g, b } = hexToRgb(hex);
  const luminance = 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkLuminance = 0.2126 * channelLuminance(28) + 0.7152 * channelLuminance(35) + 0.0722 * channelLuminance(31);
  const darkContrast = (luminance + 0.05) / (darkLuminance + 0.05);
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#1C231F';
}

/**
 * Avatar fill plus text colour that always reaches 4.5:1. Mid-tone fills are
 * darkened slightly when neither white nor dark ink is readable enough.
 */
export function readableAvatarStyle(hex: string): {
  backgroundColor: string;
  color: '#FFFFFF' | '#1C231F';
} {
  const { r, g, b } = hexToRgb(hex);
  const white = channelLuminance(255) + 0.05;
  const ink = 0.2126 * channelLuminance(28) + 0.7152 * channelLuminance(35) + 0.0722 * channelLuminance(31) + 0.05;
  const relative = (rr: number, gg: number, bb: number) =>
    0.2126 * channelLuminance(rr) + 0.7152 * channelLuminance(gg) + 0.0722 * channelLuminance(bb) + 0.05;
  const withWhite = contrastRatio(white, relative(r, g, b));
  if (withWhite >= 4.5) return { backgroundColor: hex, color: '#FFFFFF' };
  const withInk = contrastRatio(relative(r, g, b), ink);
  if (withInk >= 4.5) return { backgroundColor: hex, color: '#1C231F' };
  for (let factor = 0.88; factor >= 0.35; factor -= 0.04) {
    const rr = clamp(r * factor);
    const gg = clamp(g * factor);
    const bb = clamp(b * factor);
    if (contrastRatio(white, relative(rr, gg, bb)) >= 4.5) {
      return { backgroundColor: `rgb(${rr}, ${gg}, ${bb})`, color: '#FFFFFF' };
    }
  }
  return { backgroundColor: '#1C231F', color: '#FFFFFF' };
}

/** Builds a readable chip style from one hex colour. */
export function getLabelStyle(color: string): LabelStyle {
  const { r, g, b } = hexToRgb(color);
  return {
    dot: color,
    bg: `rgba(${r}, ${g}, ${b}, 0.16)`,
    // Chips sit on a light tint, so theme ink stays readable in light and dark mode.
    text: 'var(--color-ink)',
    border: `rgba(${r}, ${g}, ${b}, 0.55)`,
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
  '#2F649C',
  '#5A48AE',
  '#A23D64',
  '#14707A',
  '#7A5A2E',
  '#4C5B6A',
] as const;

export function nextMemberColor(existingCount: number): string {
  return MEMBER_COLORS[existingCount % MEMBER_COLORS.length];
}

export function clampColorChannel(value: number): number {
  return clamp(value);
}
