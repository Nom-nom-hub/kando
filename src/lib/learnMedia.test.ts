import { describe, expect, it } from 'vitest';
import { learnMediaPaths } from './learn';
import { resolveLearnMediaUrl } from './learnMedia';

describe('Learn media URL resolver', () => {
  it('resolves lesson media against both root and relative base URLs', () => {
    expect(resolveLearnMediaUrl('/learn/home.png', '/')).toBe('/learn/home.png');
    expect(resolveLearnMediaUrl('/learn/drag-card-poster.png', '/')).toBe(
      '/learn/drag-card-poster.png',
    );
    expect(resolveLearnMediaUrl('/learn/planner.mp4', './')).toBe('./learn/planner.mp4');
    expect(resolveLearnMediaUrl('/learn/filters.mp4', '.')).toBe('./learn/filters.mp4');
    expect(resolveLearnMediaUrl('/learn/admin.png', '/demo/')).toBe('/demo/learn/admin.png');
    expect(resolveLearnMediaUrl('/learn/admin.png', '/demo')).toBe('/demo/learn/admin.png');
    expect(resolveLearnMediaUrl('/learn/admin.png', '')).toBe('/learn/admin.png');
    expect(resolveLearnMediaUrl('https://example.test/a.png', './')).toBe(
      'https://example.test/a.png',
    );
    for (const mediaPath of learnMediaPaths()) {
      expect(resolveLearnMediaUrl(mediaPath, '/')).toBe(mediaPath);
      expect(resolveLearnMediaUrl(mediaPath, './')).toBe(`.${mediaPath}`);
    }
  });
});
