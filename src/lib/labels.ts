import type { LabelId } from '../types';

export interface LabelDef {
  id: LabelId;
  name: string;
  /** Decorative swatch colour. */
  dot: string;
  /** Tinted chip background. */
  bg: string;
  /** Accessible text colour on the tint. */
  text: string;
  border: string;
}

export const LABELS: readonly LabelDef[] = [
  { id: 'coral', name: 'Coral', dot: '#E0653E', bg: '#FCE7DE', text: '#8A3015', border: '#F5C8B7' },
  { id: 'amber', name: 'Amber', dot: '#D99A1C', bg: '#FBF0D2', text: '#71500A', border: '#F0D79A' },
  { id: 'lime', name: 'Lime', dot: '#86A33A', bg: '#EDF4D6', text: '#465F13', border: '#D4E3AC' },
  { id: 'fern', name: 'Fern', dot: '#2F8061', bg: '#DFF2E9', text: '#195842', border: '#B5DFCE' },
  { id: 'teal', name: 'Teal', dot: '#1F8D97', bg: '#DDF2F3', text: '#0C5961', border: '#B2E1E4' },
  { id: 'sky', name: 'Sky', dot: '#4A86C2', bg: '#E1EEFA', text: '#1F4E7E', border: '#BCD8F0' },
  { id: 'iris', name: 'Iris', dot: '#7462C9', bg: '#EAE6FA', text: '#3E3384', border: '#CFC5F1' },
  { id: 'rose', name: 'Rose', dot: '#C55A83', bg: '#FBE4ED', text: '#842B52', border: '#F2C2D5' },
] as const;

export const LABEL_BY_ID: Record<LabelId, LabelDef> = Object.fromEntries(
  LABELS.map((label) => [label.id, label]),
) as Record<LabelId, LabelDef>;

export function getLabel(id: LabelId): LabelDef {
  return LABEL_BY_ID[id] ?? LABELS[0];
}
