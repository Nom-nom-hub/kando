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
] as const;

export const BACKGROUND_BY_ID: Record<BackgroundId, BoardBackground> = Object.fromEntries(
  BACKGROUNDS.map((bg) => [bg.id, bg]),
) as Record<BackgroundId, BoardBackground>;

export function getBackground(id: BackgroundId): BoardBackground {
  return BACKGROUND_BY_ID[id] ?? BACKGROUNDS[0];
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
