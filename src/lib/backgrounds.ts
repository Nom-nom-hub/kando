import type { BackgroundId } from '../types';

export type CoverArt = 'sun' | 'peaks' | 'orbit' | 'arch' | 'tide' | 'bloom' | 'grid' | 'dunes';

export interface BoardBackground {
  id: BackgroundId;
  name: string;
  /** CSS background image for the cover and the board canvas. */
  css: string;
  art: CoverArt;
}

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
] as const;

export const BACKGROUND_BY_ID: Record<BackgroundId, BoardBackground> = Object.fromEntries(
  BACKGROUNDS.map((bg) => [bg.id, bg]),
) as Record<BackgroundId, BoardBackground>;

export function getBackground(id: BackgroundId): BoardBackground {
  return BACKGROUND_BY_ID[id] ?? BACKGROUNDS[0];
}
