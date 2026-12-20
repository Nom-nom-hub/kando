import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyState } from '../lib/migration';
import { HomeView } from './HomeView';

const noop = () => {};

function renderHome(teamMode: boolean): string {
  return renderToStaticMarkup(
    createElement(HomeView, {
      workspace: createEmptyState(),
      onOpenBoard: noop,
      onOpenLearn: noop,
      onNewBoard: noop,
      onNewFromTemplate: noop,
      onOpenTrelloImport: noop,
      onUpdate: noop,
      onChangeCover: noop,
      onRequestDeleteBoard: noop,
      onExportCsv: noop,
      appVersion: '1.2.6',
      teamMode,
    }),
  );
}

describe('HomeView footer', () => {
  it('keeps the local-first line in local mode', () => {
    const html = renderHome(false);
    expect(html).toContain('Local-first. Your boards stay in this browser.');
    expect(html).not.toContain('Your boards sync to your workspace.');
    expect(html).toContain('Saved locally');
    expect(html).not.toContain('Synced to your workspace');
    expect(html).toContain('Kando · v1.2.6');
  });

  it('uses the sync line in hosted team mode', () => {
    const html = renderHome(true);
    expect(html).toContain('Your boards sync to your workspace.');
    expect(html).not.toContain('Local-first. Your boards stay in this browser.');
    expect(html).toContain('Synced to your workspace');
    expect(html).not.toContain('Saved locally');
    expect(html).toContain('Kando · v1.2.6');
  });
});
