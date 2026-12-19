import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LEARN_LESSONS,
  LEARN_SECTIONS,
  learnMediaPaths,
  lessonsInSection,
  searchLearnLessons,
} from './learn';

const SECTION_COUNTS = {
  start: 4,
  organise: 7,
  views: 10,
  power: 7,
} as const;

describe('Learn Kando content', () => {
  it('has 28 lessons grouped into four sections', () => {
    expect(LEARN_SECTIONS.map((section) => section.title)).toEqual([
      'Start here',
      'Organise',
      'Views',
      'Power features',
    ]);
    expect(LEARN_LESSONS).toHaveLength(28);
    expect(new Set(LEARN_LESSONS.map((lesson) => lesson.id)).size).toBe(28);
    for (const section of LEARN_SECTIONS) {
      expect(lessonsInSection(section.id)).toHaveLength(SECTION_COUNTS[section.id]);
    }
  });

  it('keeps every lesson short, with a tip, media and an action', () => {
    for (const lesson of LEARN_LESSONS) {
      expect(lesson.title.length).toBeGreaterThan(4);
      expect(lesson.title.length).toBeLessThanOrEqual(48);
      const sentences = lesson.body.split(/(?<=[.!?])\s+/).filter(Boolean);
      expect(sentences.length, `${lesson.id} body sentences`).toBeGreaterThanOrEqual(2);
      expect(sentences.length, `${lesson.id} body sentences`).toBeLessThanOrEqual(4);
      expect(lesson.tip.length, `${lesson.id} tip`).toBeGreaterThan(20);
      expect(lesson.keywords.length, `${lesson.id} keywords`).toBeGreaterThan(5);
      expect(lesson.media.alt.length, `${lesson.id} alt`).toBeGreaterThan(12);
      expect(lesson.media.src.startsWith('/learn/')).toBe(true);
      if (lesson.media.kind === 'video') {
        expect(lesson.media.poster.startsWith('/learn/')).toBe(true);
        expect(lesson.media.src.endsWith('.mp4')).toBe(true);
      } else {
        expect(lesson.media.src.endsWith('.png')).toBe(true);
      }
    }
    expect(LEARN_LESSONS.filter((lesson) => lesson.media.kind === 'video')).toHaveLength(5);
    expect(LEARN_LESSONS.filter((lesson) => lesson.media.kind === 'image')).toHaveLength(23);
  });

  it('ships every media file under public/learn and keeps the total small', () => {
    const paths = learnMediaPaths();
    expect(paths).toHaveLength(33);
    let total = 0;
    for (const mediaPath of paths) {
      const file = join(process.cwd(), 'public', mediaPath);
      expect(existsSync(file), `${mediaPath} exists`).toBe(true);
      const size = statSync(file).size;
      expect(size, `${mediaPath} is not empty`).toBeGreaterThan(500);
      total += size;
    }
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });

  it('searches titles, text, keywords and sections, and needs every term', () => {
    expect(searchLearnLessons('')).toHaveLength(28);
    expect(searchLearnLessons('   ')).toHaveLength(28);
    expect(searchLearnLessons('gantt').map((lesson) => lesson.id)).toEqual(['timeline']);
    expect(searchLearnLessons('MCP').map((lesson) => lesson.id)).toEqual(['ai-access']);
    expect(searchLearnLessons('saved filter').map((lesson) => lesson.id)).toEqual(['saved-filters']);
    expect(searchLearnLessons('Compact mode').map((lesson) => lesson.id)).toEqual(['compact']);
    expect(searchLearnLessons('power features')).toHaveLength(7);
    expect(searchLearnLessons('FILTERS').length).toBeGreaterThan(0);
    expect(searchLearnLessons('zzzz-no-match')).toEqual([]);
  });
});
