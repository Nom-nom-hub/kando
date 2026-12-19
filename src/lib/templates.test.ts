import { describe, expect, it } from 'vitest';
import {
  TEMPLATES,
  TEMPLATE_CATEGORIES,
  createBoardFromTemplate,
  filterTemplates,
  groupTemplates,
} from './templates';

const EXPECTED_IDS = [
  'kanban',
  'sprint',
  'weekly',
  'content',
  'jobhunt',
  'trip',
  'product-roadmap',
  'bug-tracker',
  'hiring-pipeline',
  'onboarding',
  'sales-pipeline',
  'marketing-campaign',
  'social-calendar',
  'event-planning',
  'personal-tasks',
  'habit-tracker',
  'fitness',
  'reading-list',
  'home-renovation',
  'wedding-planning',
  'freelance-clients',
  'okrs',
  'research-project',
  'meal-planning',
  'moving',
  'school-projects',
];

const NOW = new Date(2026, 11, 19, 10, 0, 0);

describe('template gallery data', () => {
  it('ships 26 templates across work and life with unique ids', () => {
    expect(TEMPLATES).toHaveLength(26);
    expect(new Set(TEMPLATES.map((template) => template.id)).size).toBe(26);
    expect(TEMPLATES.map((template) => template.id).sort()).toEqual([...EXPECTED_IDS].sort());
  });

  it('groups every template in a known category with real lists and cards', () => {
    const categoryIds = new Set(TEMPLATE_CATEGORIES.map((category) => category.id));
    for (const template of TEMPLATES) {
      expect(categoryIds.has(template.category), `${template.id} category`).toBe(true);
      expect(template.name.length, `${template.id} name`).toBeGreaterThan(2);
      expect(template.description.length, `${template.id} description`).toBeGreaterThan(30);
      expect(template.lists.length, `${template.id} lists`).toBeGreaterThanOrEqual(3);
      expect(template.lists.every((list) => list.cards.length > 0), `${template.id} empty list`).toBe(
        true,
      );
      const cards = template.lists.flatMap((list) => list.cards);
      expect(cards.length, `${template.id} cards`).toBeGreaterThanOrEqual(5);
      for (const card of cards) {
        expect(card.title.trim().length, `${template.id} card title`).toBeGreaterThan(5);
      }
    }
    for (const category of TEMPLATE_CATEGORIES) {
      expect(
        TEMPLATES.some((template) => template.category === category.id),
        `${category.id} has templates`,
      ).toBe(true);
    }
  });

  it('builds a complete board from every template', () => {
    for (const template of TEMPLATES) {
      const board = createBoardFromTemplate(template.id, NOW);
      expect(board, template.id).not.toBeNull();
      expect(board!.title).toBe(template.name);
      expect(board!.lists.map((list) => list.title)).toEqual(template.lists.map((list) => list.title));
      expect(board!.lists.flatMap((list) => list.cards)).toHaveLength(
        template.lists.flatMap((list) => list.cards).length,
      );
      expect(board!.labels).toHaveLength(8);
      expect(board!.lists.every((list) => list.cards.every((card) => card.id.startsWith('card_')))).toBe(
        true,
      );
    }
  });

  it('searches template names, tasks and categories, and filters by category', () => {
    expect(filterTemplates('wedding').map((template) => template.id)).toEqual(['wedding-planning']);
    expect(filterTemplates('pipeline').map((template) => template.id)).toEqual([
      'hiring-pipeline',
      'sales-pipeline',
    ]);
    expect(filterTemplates('grocery').map((template) => template.id)).toEqual(['meal-planning']);
    expect(filterTemplates('sprint').map((template) => template.id)).toEqual(['sprint']);
    expect(filterTemplates('  ROADMAP  ').map((template) => template.id)).toEqual(['product-roadmap']);
    expect(filterTemplates('zzzz-no-match')).toEqual([]);

    const school = filterTemplates('', 'school');
    expect(school.map((template) => template.id).sort()).toEqual([
      'research-project',
      'school-projects',
    ]);
    expect(filterTemplates('', 'all')).toHaveLength(26);
    expect(filterTemplates('grocery', 'school')).toEqual([]);
  });

  it('groups filtered templates in category order and drops empty groups', () => {
    const allGroups = groupTemplates(TEMPLATES);
    expect(allGroups.map((group) => group.category)).toEqual(
      TEMPLATE_CATEGORIES.map((category) => category.id),
    );
    expect(allGroups.reduce((total, group) => total + group.templates.length, 0)).toBe(26);

    const limited = groupTemplates(filterTemplates('wedding'));
    expect(limited).toHaveLength(1);
    expect(limited[0].label).toBe('Home & events');
    expect(limited[0].templates.map((template) => template.id)).toEqual(['wedding-planning']);
    expect(groupTemplates([])).toEqual([]);
  });
});
