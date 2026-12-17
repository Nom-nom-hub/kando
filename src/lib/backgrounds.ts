import type { CSSProperties } from 'react';
import type { BackgroundId } from '../types';

export type CoverArt = 'sun' | 'peaks' | 'orbit' | 'arch' | 'tide' | 'bloom' | 'grid' | 'dunes';

export interface BoardBackground {
  id: BackgroundId;
  name: string;
  /** CSS background image for the cover and the board canvas. */
  css: string;
  art: CoverArt;
}

const LINEN_TEXTURE =
  'repeating-linear-gradient(0deg, rgba(255,255,255,0.10) 0px, rgba(255,255,255,0.10) 1px, transparent 1px, transparent 5px), repeating-linear-gradient(90deg, rgba(28,35,31,0.06) 0px, rgba(28,35,31,0.06) 1px, transparent 1px, transparent 5px), radial-gradient(120% 100% at 15% 0%, #F4EBDD 0%, #D9C7AE 52%, #A98F72 100%)';

export const BACKGROUNDS: readonly BoardBackground[] = [
  {
    id: 'sunset',
    name: 'Sunset Clay',
    art: 'sun',
    css: 'radial-gradient(110% 90% at 10% 0%, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #F7C6A3 0%, #EC876C 48%, #A84E73 100%)',
  },
  {
    id: 'grove',
    name: 'Quiet Grove',
    art: 'peaks',
    css: 'radial-gradient(110% 90% at 15% 0%, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #C3D7B2 0%, #6F9B7D 48%, #214B3D 100%)',
  },
  {
    id: 'iris',
    name: 'Soft Iris',
    art: 'orbit',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #C8B6F2 0%, #8A70D8 48%, #43337F 100%)',
  },
  {
    id: 'citrus',
    name: 'Golden Hour',
    art: 'arch',
    css: 'radial-gradient(110% 90% at 14% 0%, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #FCE3A0 0%, #F2A83B 48%, #C55F26 100%)',
  },
  {
    id: 'tide',
    name: 'Sea Glass',
    art: 'tide',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #B8E9E1 0%, #45B3AE 48%, #0D5F65 100%)',
  },
  {
    id: 'rose',
    name: 'Rose Quartz',
    art: 'bloom',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #FAD3DD 0%, #EE8CA5 48%, #B2466D 100%)',
  },
  {
    id: 'ink',
    name: 'Midnight Ink',
    art: 'grid',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #5C6672 0%, #2B323B 48%, #13181D 100%)',
  },
  {
    id: 'meadow',
    name: 'Lime Meadow',
    art: 'dunes',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.44) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #E3EFB1 0%, #96BA4C 48%, #456522 100%)',
  },
  {
    id: 'dusk',
    name: 'Violet Dusk',
    art: 'orbit',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.26) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #F0A6B8 0%, #9B5FA8 48%, #3B2A63 100%)',
  },
  {
    id: 'lagoon',
    name: 'Deep Lagoon',
    art: 'tide',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #8ED6D0 0%, #2B7A9B 48%, #173A5E 100%)',
  },
  {
    id: 'sand',
    name: 'Warm Sand',
    art: 'dunes',
    css: 'radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 55%), linear-gradient(132deg, #F6E7C8 0%, #DDB77A 48%, #A8783F 100%)',
  },
  {
    id: 'linen',
    name: 'Linen Texture',
    art: 'grid',
    css: LINEN_TEXTURE,
  },
  {
    id: 'aurora',
    name: 'Aurora Mesh',
    art: 'orbit',
    css: 'radial-gradient(90% 80% at 8% 12%, rgba(255,214,177,0.85) 0%, rgba(255,214,177,0) 55%), radial-gradient(80% 80% at 92% 8%, rgba(150,196,255,0.78) 0%, rgba(150,196,255,0) 58%), radial-gradient(90% 90% at 65% 100%, rgba(202,154,238,0.8) 0%, rgba(202,154,238,0) 62%), linear-gradient(135deg, #1D3658 0%, #4A4A8F 50%, #8B4F87 100%)',
  },
  {
    id: 'terrazzo',
    name: 'Terrazzo Texture',
    art: 'bloom',
    css: 'radial-gradient(circle at 14% 22%, rgba(255,214,170,0.55) 0 2.2%, transparent 2.6%), radial-gradient(circle at 34% 72%, rgba(255,255,255,0.34) 0 1.8%, transparent 2.2%), radial-gradient(circle at 58% 18%, rgba(160,224,214,0.45) 0 2.4%, transparent 2.8%), radial-gradient(circle at 76% 64%, rgba(255,206,196,0.48) 0 1.6%, transparent 2%), radial-gradient(circle at 92% 30%, rgba(255,236,180,0.45) 0 2%, transparent 2.4%), linear-gradient(140deg, #3B6D70 0%, #507F7A 45%, #2D4A5C 100%)',
  },
  {
    id: 'mesh',
    name: 'Paper Weave',
    art: 'grid',
    css: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.10) 0 2px, transparent 2px 9px), repeating-linear-gradient(-45deg, rgba(28,35,31,0.08) 0 2px, transparent 2px 9px), linear-gradient(130deg, #D9BFA2 0%, #AE8A6A 48%, #6E5544 100%)',
  },
] as const;

export const BACKGROUND_BY_ID: Record<BackgroundId, BoardBackground> = Object.fromEntries(
  BACKGROUNDS.map((bg) => [bg.id, bg]),
) as Record<BackgroundId, BoardBackground>;

export function getBackground(id: BackgroundId): BoardBackground {
  return BACKGROUND_BY_ID[id] ?? BACKGROUNDS[0];
}

export interface ListColorOption {
  id: string;
  name: string;
  value: string;
}

/** Small list panel palette. `null` keeps the default clean panel. */
export const LIST_COLORS: readonly ListColorOption[] = [
  { id: 'ember', name: 'Coral', value: '#D4522D' },
  { id: 'amber', name: 'Amber', value: '#D99A1C' },
  { id: 'lime', name: 'Lime', value: '#86A33A' },
  { id: 'fern', name: 'Fern', value: '#2F8061' },
  { id: 'teal', name: 'Teal', value: '#1F8D97' },
  { id: 'sky', name: 'Sky', value: '#4A86C2' },
  { id: 'iris', name: 'Iris', value: '#7462C9' },
  { id: 'rose', name: 'Rose', value: '#C55A83' },
] as const;

export function normalizeListColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return LIST_COLORS.some((option) => option.value.toUpperCase() === normalized)
    ? LIST_COLORS.find((option) => option.value.toUpperCase() === normalized)!.value
    : null;
}

/** Readable tinted panel style for a list colour. */
export function listPanelStyle(color?: string | null): CSSProperties | undefined {
  const value = normalizeListColor(color);
  if (!value) return undefined;
  return {
    background: `color-mix(in srgb, ${value} 23%, color-mix(in srgb, var(--color-paper) 86%, transparent))`,
    borderColor: `color-mix(in srgb, ${value} 34%, transparent)`,
  };
}

export interface CardCoverPreset {
  id: string;
  name: string;
  type: 'color' | 'gradient';
  value: string;
}

export const CARD_COVER_PRESETS: readonly CardCoverPreset[] = [
  { id: 'ember', name: 'Ember', type: 'color', value: '#D4522D' },
  { id: 'fern', name: 'Fern', type: 'color', value: '#2F6B55' },
  { id: 'sky', name: 'Sky', type: 'color', value: '#4A86C2' },
  { id: 'iris', name: 'Iris', type: 'color', value: '#7462C9' },
  { id: 'amber', name: 'Amber', type: 'color', value: '#D99A1C' },
  { id: 'rose', name: 'Rose', type: 'color', value: '#C55A83' },
  {
    id: 'sunrise',
    name: 'Sunrise',
    type: 'gradient',
    value: 'linear-gradient(120deg, #F7C6A3 0%, #EC876C 52%, #A84E73 100%)',
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    type: 'gradient',
    value: 'linear-gradient(120deg, #B8E9E1 0%, #45B3AE 52%, #0D5F65 100%)',
  },
  {
    id: 'meadow',
    name: 'Meadow',
    type: 'gradient',
    value: 'linear-gradient(120deg, #E3EFB1 0%, #96BA4C 52%, #456522 100%)',
  },
  {
    id: 'dusk',
    name: 'Dusk',
    type: 'gradient',
    value: 'linear-gradient(120deg, #C8B6F2 0%, #8A70D8 52%, #43337F 100%)',
  },
] as const;
