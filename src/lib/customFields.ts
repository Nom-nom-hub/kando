import type { CustomField, CustomFieldType, CustomFieldValue } from '../types';

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  dropdown: 'Dropdown',
  checkbox: 'Checkbox',
};

export function hasCustomFieldValue(value: CustomFieldValue | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value);
  return value.trim().length > 0;
}

/** Human-readable value for chips, list view, and card detail. */
export function formatCustomFieldValue(
  field: Pick<CustomField, 'type'>,
  value: CustomFieldValue | undefined,
): string {
  if (!hasCustomFieldValue(value)) return '';
  if (field.type === 'checkbox') return value ? 'Yes' : 'No';
  if (field.type === 'number') return String(value);
  return String(value);
}

/** True when a card value matches a saved filter value for the field. */
export function matchesCustomFieldFilter(
  field: Pick<CustomField, 'type'>,
  value: CustomFieldValue | undefined,
  filterValue: string,
): boolean {
  const needle = filterValue.trim();
  if (!needle) return true;
  if (field.type === 'checkbox') {
    const expected = needle === 'true';
    return Boolean(value) === expected;
  }
  if (!hasCustomFieldValue(value)) return false;
  if (field.type === 'number') {
    const expected = Number(needle);
    if (Number.isFinite(expected)) return Number(value) === expected;
    return String(value).includes(needle);
  }
  if (field.type === 'text') {
    return String(value).toLowerCase().includes(needle.toLowerCase());
  }
  return String(value) === needle;
}

/** Coerces raw input into a stored value for the field type. */
export function coerceCustomFieldValue(
  type: CustomFieldType,
  raw: string | boolean,
): CustomFieldValue {
  if (type === 'checkbox') return Boolean(raw);
  const textValue = String(raw);
  if (type === 'number') {
    if (textValue.trim() === '') return null;
    const parsed = Number(textValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (type === 'date') return textValue || null;
  return textValue;
}
