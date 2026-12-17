import { describe, expect, it } from 'vitest';
import type {
  AutomationAction,
  AutomationCondition,
  AutomationRule,
  AutomationRun,
  AutomationTrigger,
  Board,
  Card,
  KandoState,
} from '../types';
import {
  AUTOMATION_AUTHOR,
  AUTOMATION_TEMPLATES,
  MAX_CHAINED_RUNS,
  MAX_RUNS_PER_PASS,
  addTemplateRule,
  clearAutomationLog,
  createRuleDraft,
  deleteAutomationRule,
  describeAction,
  describeCondition,
  describeTrigger,
  diffBoardEvents,
  duplicateAutomationRule,
  evaluateCondition,
  evaluateConditions,
  exportAutomationRules,
  importAutomationRules,
  isAdvancedAutomationRule,
  parseAutomationImport,
  runAfterManualChange,
  runAutomationPass,
  runTimedAutomation,
  runsLast24Hours,
  setAutomationRuleEnabled,
  templateIsAdvanced,
  templateUnavailableReason,
  triggerMatches,
  updateAutomationRule,
  validateAutomationRule,
  type AutomationEvent,
} from './automation';
import {
  addCard,
  addChecklist,
  addChecklistItem,
  addComment,
  addLabel,
  addList,
  addMember,
  createBoard,
  getBoard,
  locateCard,
  moveCard,
  toggleChecklistItem,
  updateBoard,
  updateCard,
} from './boardState';
import { shiftISODate } from './date';
import { makeId } from './ids';
import { createEmptyState } from './migration';

const NOW = new Date(2026, 11, 17, 10, 0, 0); // Thursday, Dec 17 2026, local time
const ISO = NOW.toISOString();

function blankState(): KandoState {
  const baseState = createEmptyState();
  return {
    ...baseState,
    workspaces: baseState.workspaces.map((workspace) => ({ ...workspace, members: [] })),
  };
}

function at(day: number, hour = 9, minute = 0): Date {
  return new Date(2026, 11, day, hour, minute, 0);
}

function ruleWith(overrides: Partial<AutomationRule> = {}): AutomationRule {
  return {
    id: 'rule-test',
    name: 'Test rule',
    enabled: true,
    trigger: { type: 'card_created' },
    conditions: [],
    match: 'all',
    actions: [{ id: 'action-1', type: 'add_comment', text: 'Hello' }],
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

function boardOf(state: KandoState, boardId = 'b1'): Board {
  const board = getBoard(state, boardId);
  if (!board) throw new Error(`Board ${boardId} not found`);
  return board;
}

function cardOf(state: KandoState, cardId = 'c1', boardId = 'b1'): Card {
  const location = locateCard(boardOf(state, boardId), cardId);
  if (!location) throw new Error(`Card ${cardId} not found`);
  return location.card;
}

function makeAction(type: AutomationAction['type'], extra: Partial<AutomationAction> = {}): AutomationAction {
  return { id: makeId('action'), type, ...extra };
}

function makeCondition(type: AutomationCondition['type'], extra: Partial<AutomationCondition> = {}): AutomationCondition {
  return { id: makeId('condition'), type, ...extra };
}

let ruleCounter = 0;

function makeRule(input: {
  name: string;
  trigger: AutomationTrigger;
  actions: AutomationAction[];
  conditions?: AutomationCondition[];
  match?: 'all' | 'any';
  enabled?: boolean;
  id?: string;
}): AutomationRule {
  ruleCounter += 1;
  return {
    id: input.id ?? `rule-test-${ruleCounter}`,
    name: input.name,
    enabled: input.enabled ?? true,
    trigger: input.trigger,
    conditions: input.conditions ?? [],
    match: input.match ?? 'all',
    actions: input.actions,
    createdAt: ISO,
    updatedAt: ISO,
  };
}

function withRule(state: KandoState, rule: AutomationRule, now: Date = NOW): KandoState {
  return updateAutomationRule(state, 'b1', rule, now);
}

function base(): KandoState {
  let state = createBoard(blankState(), {
    id: 'b1',
    title: 'Board',
    background: 'sunset',
  });
  state = addList(state, 'b1', 'Backlog', 'l-backlog');
  state = addList(state, 'b1', 'Doing', 'l-doing');
  state = addList(state, 'b1', 'Done', 'l-done');
  state = addMember(state, 'b1', 'Alice', '#2F6B55', 'm-alice');
  state = addMember(state, 'b1', 'Bob', '#C55A83', 'm-bob');
  state = addLabel(state, 'b1', 'Urgent', '#D9482B', 'lbl-urgent');
  state = addLabel(state, 'b1', 'Bug', '#4A86C2', 'lbl-bug');
  state = updateBoard(state, 'b1', (board) => ({
    ...board,
    customFields: [
      { id: 'cf-effort', name: 'Effort', type: 'number', options: [] },
      { id: 'cf-channel', name: 'Channel', type: 'dropdown', options: ['Blog', 'Email'] },
    ],
    lists: board.lists.map((list) => (list.id === 'l-done' ? { ...list, isDoneList: true } : list)),
  }));
  state = addCard(state, 'b1', 'l-backlog', 'Task one', 'c1', 'Alice', at(14));
  state = addCard(state, 'b1', 'l-backlog', 'Task two', 'c2', 'Alice', at(14));
  return state;
}

function event(type: AutomationEvent['type'], extra: Partial<AutomationEvent> = {}): AutomationEvent {
  return { type, cardId: 'c1', ...extra };
}

function runSingleAction(action: AutomationAction, setup?: (state: KandoState) => KandoState) {
  let state = base();
  if (setup) state = setup(state);
  const rule = makeRule({
    name: `Rule ${action.type}`,
    trigger: { type: 'comment_posted' },
    actions: [action],
  });
  state = withRule(state, rule);
  const result = runAutomationPass(state, 'b1', [event('comment_posted', { text: 'trigger' })], NOW);
  return { result, rule, board: boardOf(result.state), card: cardOf(result.state) };
}

describe('automation plan gates', () => {
  it('keeps basic rules free and marks advanced rules', () => {
    expect(isAdvancedAutomationRule(ruleWith())).toBe(false);
    expect(isAdvancedAutomationRule(ruleWith({ trigger: { type: 'label_added', labelId: 'l1' } }))).toBe(false);
    expect(
      isAdvancedAutomationRule(
        ruleWith({ conditions: [{ id: 'c1', type: 'in_list', listId: 'list-1' }] }),
      ),
    ).toBe(true);
    expect(
      isAdvancedAutomationRule(
        ruleWith({
          actions: [
            { id: 'a1', type: 'add_comment', text: 'One' },
            { id: 'a2', type: 'archive_card' },
          ],
        }),
      ),
    ).toBe(true);
    expect(isAdvancedAutomationRule(ruleWith({ trigger: { type: 'due_reached', mode: 'overdue' } }))).toBe(true);
    expect(
      isAdvancedAutomationRule(
        ruleWith({ actions: [{ id: 'a1', type: 'create_card', listId: 'list-1', title: 'New' }] }),
      ),
    ).toBe(true);
  });

  it('marks advanced templates', () => {
    expect(templateIsAdvanced('urgent-label')).toBe(false);
    expect(templateIsAdvanced('assigned-comment')).toBe(false);
    expect(templateIsAdvanced('checklist-review')).toBe(false);
    expect(templateIsAdvanced('done-archive')).toBe(true);
    expect(templateIsAdvanced('due-soon-label')).toBe(true);
    expect(templateIsAdvanced('requests-assign')).toBe(true);
  });
});

describe('automation events and trigger matching', () => {
  it('diffs card creation, moves, labels, members, priority, custom fields, checklists, comments and due dates', () => {
    let state = base();

    let next = addCard(state, 'b1', 'l-backlog', 'Fresh card', 'c-new', 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'card_created', cardId: 'c-new', listId: 'l-backlog' },
    ]);
    state = next;

    next = moveCard(state, 'b1', 'c1', 'l-done', 0, 'Alice', NOW);
    const moveEvents = diffBoardEvents(boardOf(state), boardOf(next));
    expect(moveEvents).toEqual(
      expect.arrayContaining([
        { type: 'card_moved_to_list', cardId: 'c1', listId: 'l-done', fromListId: 'l-backlog' },
        { type: 'card_moved_out_of_list', cardId: 'c1', listId: 'l-backlog', toListId: 'l-done' },
      ]),
    );
    state = next;

    next = updateCard(state, 'b1', 'c1', { labels: ['lbl-urgent', 'lbl-bug'] }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual(
      expect.arrayContaining([
        { type: 'label_added', cardId: 'c1', labelId: 'lbl-urgent' },
        { type: 'label_added', cardId: 'c1', labelId: 'lbl-bug' },
      ]),
    );
    state = next;

    next = updateCard(state, 'b1', 'c1', { labels: ['lbl-urgent'] }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'label_removed', cardId: 'c1', labelId: 'lbl-bug' },
    ]);
    state = next;

    next = updateCard(state, 'b1', 'c1', { members: ['m-alice'] }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'member_assigned', cardId: 'c1', memberId: 'm-alice' },
    ]);
    state = next;

    next = updateCard(state, 'b1', 'c1', { priority: 'high' }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'priority_changed', cardId: 'c1', priority: 'high' },
    ]);
    state = next;

    next = updateCard(state, 'b1', 'c1', { customFields: { 'cf-effort': 5, 'cf-channel': 'Blog' } }, 'Alice', NOW);
    const fieldEvents = diffBoardEvents(boardOf(state), boardOf(next));
    expect(fieldEvents).toEqual(
      expect.arrayContaining([
        { type: 'custom_field_changed', cardId: 'c1', fieldId: 'cf-effort', value: '5' },
        { type: 'custom_field_changed', cardId: 'c1', fieldId: 'cf-channel', value: 'Blog' },
      ]),
    );
    state = next;

    state = addChecklist(state, 'b1', 'c1', 'Steps', 'Alice', 'cl-1', NOW);
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'One', 'i-1', 'Alice', NOW);
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Two', 'i-2', 'Alice', NOW);
    state = toggleChecklistItem(state, 'b1', 'c1', 'cl-1', 'i-1', 'Alice', NOW);
    const beforeComplete = state;
    next = toggleChecklistItem(state, 'b1', 'c1', 'cl-1', 'i-2', 'Alice', NOW);
    expect(diffBoardEvents(boardOf(beforeComplete), boardOf(next))).toEqual([
      { type: 'checklist_completed', cardId: 'c1', text: 'Steps' },
    ]);
    state = next;

    next = addComment(state, 'b1', 'c1', 'A new comment', 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'comment_posted', cardId: 'c1', text: 'A new comment' },
    ]);
    state = next;

    next = updateCard(state, 'b1', 'c1', { dueDate: '2026-12-20' }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([
      { type: 'due_date_changed', cardId: 'c1', value: '2026-12-20' },
    ]);
    state = next;

    next = updateCard(state, 'b1', 'c1', { dueDate: null }, 'Alice', NOW);
    expect(diffBoardEvents(boardOf(state), boardOf(next))).toEqual([]);
  });

  it('returns no events for unchanged boards', () => {
    const state = base();
    expect(diffBoardEvents(boardOf(state), boardOf(state))).toEqual([]);
  });

  it('matches triggers with their optional filters', () => {
    const moved = event('card_moved_to_list', { listId: 'l-done', fromListId: 'l-backlog' });
    expect(triggerMatches({ type: 'card_moved_to_list', listId: 'l-done' }, moved)).toBe(true);
    expect(triggerMatches({ type: 'card_moved_to_list', listId: 'l-doing' }, moved)).toBe(false);
    expect(triggerMatches({ type: 'card_moved_to_list' }, moved)).toBe(true);

    const movedOut = event('card_moved_out_of_list', { listId: 'l-backlog', toListId: 'l-done' });
    expect(triggerMatches({ type: 'card_moved_out_of_list', listId: 'l-backlog' }, movedOut)).toBe(true);
    expect(triggerMatches({ type: 'card_moved_out_of_list', listId: 'l-done' }, movedOut)).toBe(false);

    const labelAdded = event('label_added', { labelId: 'lbl-urgent' });
    expect(triggerMatches({ type: 'label_added', labelId: 'lbl-urgent' }, labelAdded)).toBe(true);
    expect(triggerMatches({ type: 'label_added', labelId: 'lbl-bug' }, labelAdded)).toBe(false);
    expect(triggerMatches({ type: 'label_added' }, labelAdded)).toBe(true);

    const assigned = event('member_assigned', { memberId: 'm-alice' });
    expect(triggerMatches({ type: 'member_assigned', memberId: 'm-alice' }, assigned)).toBe(true);
    expect(triggerMatches({ type: 'member_assigned', memberId: 'm-bob' }, assigned)).toBe(false);
    expect(triggerMatches({ type: 'member_assigned' }, assigned)).toBe(true);

    const priority = event('priority_changed', { priority: 'urgent' });
    expect(triggerMatches({ type: 'priority_changed', priority: 'urgent' }, priority)).toBe(true);
    expect(triggerMatches({ type: 'priority_changed', priority: 'low' }, priority)).toBe(false);
    expect(triggerMatches({ type: 'priority_changed' }, priority)).toBe(true);

    const field = event('custom_field_changed', { fieldId: 'cf-effort' });
    expect(triggerMatches({ type: 'custom_field_changed', fieldId: 'cf-effort' }, field)).toBe(true);
    expect(triggerMatches({ type: 'custom_field_changed', fieldId: 'cf-channel' }, field)).toBe(false);
    expect(triggerMatches({ type: 'custom_field_changed' }, field)).toBe(true);

    expect(triggerMatches({ type: 'comment_posted' }, event('comment_posted'))).toBe(true);
    expect(triggerMatches({ type: 'card_created' }, event('comment_posted'))).toBe(false);
    expect(triggerMatches({ type: 'due_reached' }, event('comment_posted'))).toBe(false);
    expect(triggerMatches({ type: 'scheduled', time: '09:00' }, event('comment_posted'))).toBe(false);
  });
});

describe('automation conditions', () => {
  function conditionState(): KandoState {
    let state = base();
    state = updateCard(
      state,
      'b1',
      'c1',
      {
        labels: ['lbl-urgent'],
        members: ['m-alice'],
        priority: 'high',
        dueDate: '2026-12-19',
        customFields: { 'cf-effort': 3, 'cf-channel': 'Blog' },
      },
      'Alice',
      NOW,
    );
    state = addChecklist(state, 'b1', 'c1', 'Steps', 'Alice', 'cl-1', NOW);
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Open item', 'i-1', 'Alice', NOW);
    state = updateCard(state, 'b1', 'c2', { dueDate: '2026-12-10' }, 'Alice', NOW);
    return state;
  }

  it('evaluates every condition type against a card', () => {
    const state = conditionState();
    const board = boardOf(state);
    const card = cardOf(state, 'c1');
    const other = cardOf(state, 'c2');

    expect(evaluateCondition(makeCondition('has_label', { labelId: 'lbl-urgent' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('has_label', { labelId: 'lbl-bug' }), card, board, NOW)).toBe(false);
    expect(evaluateCondition(makeCondition('not_has_label', { labelId: 'lbl-bug' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('not_has_label', { labelId: 'lbl-urgent' }), card, board, NOW)).toBe(false);

    expect(evaluateCondition(makeCondition('in_list', { listId: 'l-backlog' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('in_list', { listId: 'l-done' }), card, board, NOW)).toBe(false);

    expect(evaluateCondition(makeCondition('assigned_to', { memberId: 'm-alice' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('assigned_to', { memberId: 'm-bob' }), card, board, NOW)).toBe(false);

    expect(evaluateCondition(makeCondition('priority_is', { priority: 'high' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('priority_is', { priority: 'low' }), card, board, NOW)).toBe(false);

    expect(evaluateCondition(makeCondition('due_within', { days: 2 }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('due_within', { days: 1 }), card, board, NOW)).toBe(false);
    expect(evaluateCondition(makeCondition('is_overdue'), card, board, NOW)).toBe(false);
    expect(evaluateCondition(makeCondition('is_overdue'), other, board, NOW)).toBe(true);

    expect(evaluateCondition(makeCondition('has_incomplete_checklist'), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('has_incomplete_checklist'), other, board, NOW)).toBe(false);

    expect(evaluateCondition(makeCondition('field_equals', { fieldId: 'cf-channel', value: 'Blog' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('field_equals', { fieldId: 'cf-channel', value: 'Email' }), card, board, NOW)).toBe(false);
    expect(evaluateCondition(makeCondition('field_equals', { fieldId: 'cf-effort', value: '3' }), card, board, NOW)).toBe(true);

    expect(evaluateCondition(makeCondition('title_contains', { text: 'task' }), card, board, NOW)).toBe(true);
    expect(evaluateCondition(makeCondition('title_contains', { text: 'zzz' }), card, board, NOW)).toBe(false);
  });

  it('matches all conditions by default and supports any plus empty conditions', () => {
    const state = conditionState();
    const board = boardOf(state);
    const card = cardOf(state, 'c1');
    const conditions = [
      makeCondition('has_label', { labelId: 'lbl-urgent' }),
      makeCondition('priority_is', { priority: 'low' }),
    ];
    expect(evaluateConditions({ conditions, match: 'all' }, card, board, NOW)).toBe(false);
    expect(evaluateConditions({ conditions, match: 'any' }, card, board, NOW)).toBe(true);
    expect(evaluateConditions({ conditions: [], match: 'all' }, card, board, NOW)).toBe(true);
    expect(evaluateConditions({ conditions: [], match: 'any' }, card, board, NOW)).toBe(true);
  });

  it('uses due-date rules for dueDone and completed cards', () => {
    let state = base();
    state = updateCard(state, 'b1', 'c1', { dueDate: '2026-12-19', dueDone: true }, 'Alice', NOW);
    const board = boardOf(state);
    expect(evaluateCondition(makeCondition('due_within', { days: 3 }), cardOf(state, 'c1'), board, NOW)).toBe(false);
    expect(evaluateCondition(makeCondition('is_overdue'), cardOf(state, 'c1'), board, NOW)).toBe(false);
  });
});

describe('running automation rules', () => {
  it('runs a moved-to-Done rule end to end after a manual move', () => {
    const start = withRule(
      base(),
      makeRule({
        name: 'Done rule',
        id: 'rule-done',
        trigger: { type: 'card_moved_to_list', listId: 'l-done' },
        actions: [
          makeAction('add_comment', { text: 'Done!' }),
          makeAction('archive_card'),
        ],
      }),
    );
    const manual = moveCard(start, 'b1', 'c1', 'l-done', 0, 'Alice', NOW);
    const next = runAfterManualChange(start, manual, NOW);
    const board = boardOf(next);
    const card = cardOf(next, 'c1');

    expect(card.archived).toBe(true);
    expect(card.comments).toHaveLength(1);
    expect(card.comments[0]).toMatchObject({ author: AUTOMATION_AUTHOR, text: 'Done!' });
    expect(card.activity.some((entry) => entry.type === 'automation' && entry.author === AUTOMATION_AUTHOR && entry.message.includes('Done rule'))).toBe(true);
    expect(board.activity.some((entry) => entry.type === 'automation' && entry.author === AUTOMATION_AUTHOR && entry.message.includes('rule “Done rule” ran on “Task one”'))).toBe(true);
    expect(board.automation.log).toHaveLength(1);
    expect(board.automation.log[0]).toMatchObject({
      ruleId: 'rule-done',
      ruleName: 'Done rule',
      cardId: 'c1',
      cardTitle: 'Task one',
      trigger: 'a card moves to “Done”',
      actions: ['Added a comment', 'Archived card'],
      status: 'ok',
    });
    expect(board.automation.log[0].at).toBe(NOW.toISOString());
    // The original state is untouched.
    expect(cardOf(start, 'c1').archived).toBe(false);
    expect(boardOf(start).automation.log).toHaveLength(0);
  });

  it('ignores boards without rules and disabled rules', () => {
    const state = base();
    const manual = moveCard(state, 'b1', 'c1', 'l-done', 0, 'Alice', NOW);
    expect(runAfterManualChange(state, manual, NOW)).toBe(manual);

    const disabled = withRule(
      base(),
      makeRule({ name: 'Paused', trigger: { type: 'comment_posted' }, actions: [makeAction('archive_card')], enabled: false }),
    );
    const result = runAutomationPass(disabled, 'b1', [event('comment_posted')], NOW);
    expect(result.runs).toHaveLength(0);
    expect(result.changed).toBe(false);
    expect(result.state).toBe(disabled);
  });

  it('executes move_to_list', () => {
    const { card, board } = runSingleAction(makeAction('move_to_list', { listId: 'l-doing' }));
    expect(board.lists.find((list) => list.id === 'l-doing')?.cards.map((item) => item.id)).toContain('c1');
    expect(board.automation.log[0].actions).toEqual(['Moved to “Doing”']);
    expect(card.archived).toBe(false);
  });

  it('executes add_label and remove_label', () => {
    const added = runSingleAction(makeAction('add_label', { labelId: 'lbl-urgent' }));
    expect(added.card.labels).toContain('lbl-urgent');
    expect(added.board.automation.log[0].actions).toEqual(['Added label “Urgent”']);

    const removed = runSingleAction(makeAction('remove_label', { labelId: 'lbl-urgent' }), (state) =>
      updateCard(state, 'b1', 'c1', { labels: ['lbl-urgent', 'lbl-bug'] }, 'Alice', NOW),
    );
    expect(removed.card.labels).toEqual(['lbl-bug']);
    expect(removed.board.automation.log[0].actions).toEqual(['Removed label “Urgent”']);
  });

  it('executes assign_member and unassign_member', () => {
    const assigned = runSingleAction(makeAction('assign_member', { memberId: 'm-bob' }));
    expect(assigned.card.members).toEqual(['m-bob']);
    expect(assigned.board.automation.log[0].actions).toEqual(['Assigned Bob']);

    const unassigned = runSingleAction(makeAction('unassign_member', { memberId: 'm-bob' }), (state) =>
      updateCard(state, 'b1', 'c1', { members: ['m-bob'] }, 'Alice', NOW),
    );
    expect(unassigned.card.members).toEqual([]);
    expect(unassigned.board.automation.log[0].actions).toEqual(['Unassigned Bob']);
  });

  it('executes set_priority and set_due_days', () => {
    const priority = runSingleAction(makeAction('set_priority', { priority: 'urgent' }));
    expect(priority.card.priority).toBe('urgent');
    expect(priority.board.automation.log[0].actions).toEqual(['Set priority to Urgent']);

    const due = runSingleAction(makeAction('set_due_days', { days: 5 }));
    const expected = shiftISODate(NOW, 5);
    expect(due.card.dueDate).toBe(expected);
    expect(due.board.automation.log[0].actions).toEqual([`Set due date to ${expected}`]);
  });

  it('executes add_comment and add_checklist with items', () => {
    const commented = runSingleAction(makeAction('add_comment', { text: 'Automated hello' }));
    expect(commented.card.comments.at(-1)).toMatchObject({ text: 'Automated hello', author: AUTOMATION_AUTHOR });
    expect(commented.board.automation.log[0].actions).toEqual(['Added a comment']);

    const checklist = runSingleAction(
      makeAction('add_checklist', { checklistTitle: 'Launch steps', items: ['One', 'Two'] }),
    );
    const created = checklist.card.checklists.find((entry) => entry.title === 'Launch steps');
    expect(created?.items.map((item) => item.text)).toEqual(['One', 'Two']);
    expect(created?.items.every((item) => !item.done)).toBe(true);
    expect(checklist.board.automation.log[0].actions).toEqual(['Added checklist “Launch steps” with 2 items']);
  });

  it('executes archive_card and duplicate_card', () => {
    const archived = runSingleAction(makeAction('archive_card'));
    expect(archived.card.archived).toBe(true);
    expect(archived.card.archivedAt).toBe(NOW.toISOString());
    expect(archived.board.automation.log[0].actions).toEqual(['Archived card']);

    const duplicated = runSingleAction(makeAction('duplicate_card'));
    const backlog = duplicated.board.lists.find((list) => list.id === 'l-backlog');
    expect(backlog?.cards.map((item) => item.title)).toEqual(['Task one', 'Task one (copy)', 'Task two']);
    expect(duplicated.board.automation.log[0].actions).toEqual(['Duplicated card']);
  });

  it('executes create_card, watch_card and vote_card', () => {
    const created = runSingleAction(makeAction('create_card', { listId: 'l-doing', title: 'Follow up', text: 'Details' }));
    const doing = created.board.lists.find((list) => list.id === 'l-doing');
    const newCard = doing?.cards.find((item) => item.title === 'Follow up');
    expect(newCard).toBeDefined();
    expect(newCard?.description).toBe('Details');
    expect(created.board.automation.log[0].actions).toEqual(['Created card “Follow up” in “Doing”']);

    const watched = runSingleAction(makeAction('watch_card'));
    expect(watched.card.watchers).toContain('automation');
    expect(watched.board.automation.log[0].actions).toEqual(['Started watching card']);

    const voted = runSingleAction(makeAction('vote_card'));
    expect(voted.card.votes).toContain('automation');
    expect(voted.board.automation.log[0].actions).toEqual(['Added a vote']);
  });

  it('creates labels on demand for add_label when a name is provided', () => {
    const { card, board } = runSingleAction(makeAction('add_label', { labelName: 'Fresh', labelColor: '#112233' }));
    const label = board.labels.find((item) => item.name === 'Fresh');
    expect(label).toMatchObject({ name: 'Fresh', color: '#112233' });
    expect(card.labels).toContain(label?.id);
  });

  it('logs an error for a failed action and still runs the next rule', () => {
    let state = base();
    state = withRule(
      state,
      makeRule({
        name: 'Broken rule',
        trigger: { type: 'comment_posted' },
        actions: [
          makeAction('move_to_list', { listId: 'l-doing' }),
          makeAction('add_comment', { text: '' }),
          makeAction('assign_member', { memberId: 'm-bob' }),
        ],
      }),
    );
    state = withRule(
      state,
      makeRule({
        name: 'Healthy rule',
        trigger: { type: 'comment_posted' },
        actions: [makeAction('set_priority', { priority: 'high' })],
      }),
    );
    const result = runAutomationPass(state, 'b1', [event('comment_posted')], NOW);
    const board = boardOf(result.state);
    const card = cardOf(result.state);

    expect(result.runs).toHaveLength(2);
    expect(result.runs[0]).toMatchObject({ ruleName: 'Broken rule', status: 'error' });
    expect(result.runs[0].message).toMatch(/comment text is empty/i);
    expect(result.runs[0].actions).toEqual(['Moved to “Doing”', 'Failed: Add comment “”']);
    expect(result.runs[1]).toMatchObject({ ruleName: 'Healthy rule', status: 'ok', actions: ['Set priority to High'] });
    expect(board.automation.log).toHaveLength(2);
    expect(card.priority).toBe('high');
    expect(card.members).toEqual([]);
    expect(board.lists.find((list) => list.id === 'l-doing')?.cards.map((item) => item.id)).toContain('c1');
    expect(board.activity.some((entry) => entry.type === 'automation' && entry.message.includes('failed on “Task one”'))).toBe(true);
  });
});

describe('automation safety limits', () => {
  it('does not let a rule re-trigger itself on the same card in a loop', () => {
    const state = withRule(
      base(),
      makeRule({
        name: 'Auto reply',
        trigger: { type: 'comment_posted' },
        actions: [makeAction('add_comment', { text: 'Auto reply' })],
      }),
    );
    const result = runAutomationPass(state, 'b1', [event('comment_posted')], NOW);
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0].status).toBe('ok');
    expect(cardOf(result.state).comments).toHaveLength(1);
    expect(boardOf(result.state).automation.log).toHaveLength(1);
  });

  it('caps chained runs per card per event and logs when capped', () => {
    let state = base();
    for (let index = 1; index <= 12; index += 1) {
      state = withRule(
        state,
        makeRule({
          name: `Rule ${index}`,
          id: `rule-cap-${index}`,
          trigger: { type: 'card_created' },
          actions: [makeAction('add_comment', { text: `Rule ${index} ran` })],
        }),
      );
    }
    const result = runAutomationPass(state, 'b1', [event('card_created', { listId: 'l-backlog' })], NOW);
    const okRuns = result.runs.filter((run) => run.status === 'ok');
    const errorRuns = result.runs.filter((run) => run.status === 'error');

    expect(okRuns).toHaveLength(MAX_CHAINED_RUNS);
    expect(errorRuns).toHaveLength(1);
    expect(errorRuns[0].ruleName).toBe('Rule 11');
    expect(errorRuns[0].actions).toEqual([]);
    expect(errorRuns[0].message).toMatch(/run cap reached/i);
    expect(errorRuns[0].message).toContain(String(MAX_CHAINED_RUNS));
    expect(result.runs).toHaveLength(MAX_CHAINED_RUNS + 1);
    expect(cardOf(result.state).comments).toHaveLength(MAX_CHAINED_RUNS);
    expect(boardOf(result.state).automation.log).toHaveLength(MAX_CHAINED_RUNS + 1);
    // Rule 12 never ran.
    expect(okRuns.some((run) => run.ruleName === 'Rule 12')).toBe(false);
  });

  it('caps all rule runs in one automation pass', () => {
    let state = base();
    for (let index = 1; index <= 12; index += 1) {
      state = withRule(
        state,
        makeRule({
          name: `Pass rule ${index}`,
          id: `rule-pass-${index}`,
          trigger: { type: 'card_created' },
          actions: [makeAction('add_comment', { text: 'Touched' })],
        }),
      );
    }
    const events: AutomationEvent[] = [event('card_created', { listId: 'l-backlog' })];
    for (let index = 3; index <= 12; index += 1) {
      const cardId = `c${index}`;
      state = addCard(state, 'b1', 'l-backlog', `Task ${index}`, cardId, 'Alice', at(14));
      events.push({ type: 'card_created', cardId, listId: 'l-backlog' });
    }
    const result = runAutomationPass(state, 'b1', events, NOW);
    const okRuns = result.runs.filter((run) => run.status === 'ok');
    const errorRuns = result.runs.filter((run) => run.status === 'error');

    expect(okRuns).toHaveLength(MAX_RUNS_PER_PASS);
    expect(result.runs).toHaveLength(MAX_RUNS_PER_PASS + 10);
    expect(errorRuns.at(-1)?.message).toMatch(/run cap reached/i);
    expect(errorRuns.at(-1)?.message).toContain(String(MAX_RUNS_PER_PASS));
    expect(errorRuns.at(-1)?.message).toMatch(/automation pass/i);
  });
});

describe('timed automation: due-reached and scheduled rules', () => {
  function timedBase(): KandoState {
    let state = base();
    state = updateCard(state, 'b1', 'c1', { dueDate: '2026-12-15' }, 'Alice', NOW); // 2 days overdue
    state = updateCard(state, 'b1', 'c2', { dueDate: '2026-12-18' }, 'Alice', NOW); // due in 1 day
    state = addCard(state, 'b1', 'l-done', 'Done task', 'c3', 'Alice', at(10));
    state = updateCard(state, 'b1', 'c3', { dueDate: '2026-12-18' }, 'Alice', NOW);
    state = addCard(state, 'b1', 'l-backlog', 'Due done task', 'c4', 'Alice', at(10));
    state = updateCard(state, 'b1', 'c4', { dueDate: '2026-12-18', dueDone: true }, 'Alice', NOW);
    return state;
  }

  it('fires overdue rules once per card and due date', () => {
    const rule = makeRule({
      name: 'Chase overdue',
      id: 'rule-overdue',
      trigger: { type: 'due_reached', mode: 'overdue' },
      actions: [makeAction('add_comment', { text: 'Overdue reminder' })],
    });
    let state = withRule(timedBase(), rule);
    const first = runTimedAutomation(state, NOW);
    expect(first.changed).toBe(true);
    expect(first.runs).toHaveLength(1);
    expect(first.runs[0]).toMatchObject({ ruleId: 'rule-overdue', cardId: 'c1', status: 'ok', actions: ['Added a comment'] });
    const firstBoard = boardOf(first.state);
    expect(firstBoard.automation.fired['rule-overdue:c1']).toBe('due:2026-12-15:overdue:2');
    expect(cardOf(first.state, 'c1').comments).toHaveLength(1);
    expect(cardOf(first.state, 'c2').comments).toHaveLength(0);
    expect(cardOf(first.state, 'c3').comments).toHaveLength(0);
    expect(cardOf(first.state, 'c4').comments).toHaveLength(0);

    const second = runTimedAutomation(first.state, new Date(NOW.getTime() + 60 * 60 * 1000));
    expect(second.changed).toBe(false);
    expect(second.runs).toHaveLength(0);
    expect(second.state).toBe(first.state);
    expect(boardOf(second.state).automation.log).toHaveLength(1);

    state = updateCard(first.state, 'b1', 'c1', { dueDate: '2026-12-14' }, 'Alice', NOW);
    const third = runTimedAutomation(state, new Date(NOW.getTime() + 2 * 60 * 60 * 1000));
    expect(third.runs).toHaveLength(1);
    expect(cardOf(third.state, 'c1').comments).toHaveLength(2);
  });

  it('fires within-N-days rules only for open cards inside the window', () => {
    const rule = makeRule({
      name: 'Due soon',
      id: 'rule-soon',
      trigger: { type: 'due_reached', mode: 'within', days: 2 },
      actions: [makeAction('add_comment', { text: 'Due soon' })],
    });
    const state = withRule(timedBase(), rule);
    const first = runTimedAutomation(state, NOW);
    expect(first.runs).toHaveLength(1);
    expect(first.runs[0].cardId).toBe('c2');
    expect(cardOf(first.state, 'c2').comments).toHaveLength(1);
    expect(boardOf(first.state).automation.fired['rule-soon:c2']).toBe('due:2026-12-18:within:2');
    expect(cardOf(first.state, 'c1').comments).toHaveLength(0);
    expect(cardOf(first.state, 'c3').comments).toHaveLength(0);
    expect(cardOf(first.state, 'c4').comments).toHaveLength(0);
    const second = runTimedAutomation(first.state, new Date(NOW.getTime() + 5 * 60 * 1000));
    expect(second.runs).toHaveLength(0);
    expect(second.state).toBe(first.state);
  });

  it('runs scheduled rules once per local day at or after their time', () => {
    const rule = makeRule({
      name: 'Daily sweep',
      id: 'rule-daily',
      trigger: { type: 'scheduled', time: '09:00' },
      conditions: [makeCondition('in_list', { listId: 'l-backlog' })],
      actions: [makeAction('add_comment', { text: 'Daily check' })],
    });
    const state = withRule(base(), rule);

    const early = runTimedAutomation(state, at(17, 8, 59));
    expect(early.runs).toHaveLength(0);
    expect(early.changed).toBe(false);
    expect(boardOf(early.state).automation.scheduled).toEqual({});

    const due = runTimedAutomation(state, at(17, 9, 0));
    expect(due.runs).toHaveLength(2);
    expect(due.runs.map((run) => run.cardId).sort()).toEqual(['c1', 'c2']);
    expect(boardOf(due.state).automation.scheduled['rule-daily']).toBe('2026-12-17');
    expect(cardOf(due.state, 'c1').comments).toHaveLength(1);
    expect(cardOf(due.state, 'c2').comments).toHaveLength(1);

    const sameDay = runTimedAutomation(due.state, at(17, 15, 30));
    expect(sameDay.runs).toHaveLength(0);
    expect(sameDay.state).toBe(due.state);

    const nextDay = runTimedAutomation(due.state, at(18, 9, 5));
    expect(nextDay.runs).toHaveLength(2);
    expect(boardOf(nextDay.state).automation.scheduled['rule-daily']).toBe('2026-12-18');
    expect(boardOf(nextDay.state).automation.log).toHaveLength(4);
  });

  it('does not run timed rules before a scheduled time and handles enabled toggles', () => {
    let state = base();
    state = withRule(
      state,
      makeRule({
        name: 'Disabled daily',
        trigger: { type: 'scheduled', time: '09:00' },
        actions: [makeAction('add_comment', { text: 'Never' })],
        enabled: false,
      }),
    );
    const result = runTimedAutomation(state, at(17, 12, 0));
    expect(result.runs).toHaveLength(0);
    expect(result.changed).toBe(false);
  });
});

describe('automation templates', () => {
  it('ships at least six one-click templates with names and descriptions', () => {
    expect(AUTOMATION_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    for (const template of AUTOMATION_TEMPLATES) {
      expect(template.id).toBeTruthy();
      expect(template.name.length).toBeGreaterThan(5);
      expect(template.description.length).toBeGreaterThan(10);
    }
    const names = AUTOMATION_TEMPLATES.map((template) => template.name).join(' | ');
    expect(names).toMatch(/Moved to Done/i);
    expect(names).toMatch(/Label Urgent/i);
    expect(names).toMatch(/Assigned to someone/i);
    expect(names).toMatch(/Due in 2 days/i);
    expect(names).toMatch(/Checklist complete/i);
    expect(names).toMatch(/New card in Requests/i);
  });

  it('adds every template to a board in one step and stays idempotent', () => {
    let state = base();
    for (const template of AUTOMATION_TEMPLATES) {
      expect(templateUnavailableReason(boardOf(state), template.id)).toBeNull();
      const before = boardOf(state).automation.rules.length;
      state = addTemplateRule(state, 'b1', template.id, NOW);
      expect(boardOf(state).automation.rules.length).toBe(before + 1);
      const rule = boardOf(state).automation.rules.at(-1)!;
      expect(rule.name).toBe(template.name);
      expect(rule.enabled).toBe(true);
      expect(rule.actions.length).toBeGreaterThan(0);
      const again = addTemplateRule(state, 'b1', template.id, NOW);
      expect(again).toBe(state);
    }
    const board = boardOf(state);
    expect(board.automation.rules).toHaveLength(AUTOMATION_TEMPLATES.length);
    expect(board.labels.some((label) => label.name === 'Due soon')).toBe(true);
    const doneRule = board.automation.rules.find((rule) => rule.name.startsWith('Moved to Done'))!;
    expect(doneRule.trigger).toEqual({ type: 'card_moved_to_list', listId: 'l-done' });
    expect(doneRule.actions.map((action) => action.type)).toEqual(['add_comment', 'archive_card']);
    const urgentRule = board.automation.rules.find((rule) => rule.name.startsWith('Label Urgent'))!;
    const urgentLabel = board.labels.find((label) => label.name === 'Urgent')!;
    expect(urgentRule.trigger).toEqual({ type: 'label_added', labelId: urgentLabel.id });
    expect(urgentRule.actions[0]).toMatchObject({ type: 'set_priority', priority: 'urgent' });
    const requestsRule = board.automation.rules.find((rule) => rule.name.startsWith('New card in Requests'))!;
    expect(requestsRule.conditions[0]).toMatchObject({ type: 'in_list', listId: 'l-backlog' });
    expect(requestsRule.actions[0]).toMatchObject({ type: 'assign_member', memberId: 'm-alice' });
    const reviewRule = board.automation.rules.find((rule) => rule.name.startsWith('Checklist complete'))!;
    expect(reviewRule.actions[0]).toMatchObject({ type: 'move_to_list', listId: 'l-doing' });
  });

  it('creates the Urgent label when the board does not have one', () => {
    let state = createBoard(blankState(), { id: 'b1', title: 'Board', background: 'sunset' });
    state = addList(state, 'b1', 'Todo', 'l-todo');
    state = addMember(state, 'b1', 'Alice', '#2F6B55', 'm-alice');
    state = addTemplateRule(state, 'b1', 'urgent-label', NOW);
    const board = boardOf(state);
    const urgent = board.labels.find((label) => label.name === 'Urgent');
    expect(urgent).toBeDefined();
    expect(board.automation.rules[0].trigger).toEqual({ type: 'label_added', labelId: urgent?.id });
  });

  it('reports unavailable templates for boards without lists or members', () => {
    let emptyBoardState = createBoard(blankState(), { id: 'b-empty', title: 'Empty', background: 'sunset' });
    const emptyBoard = boardOf(emptyBoardState, 'b-empty');
    expect(templateUnavailableReason(emptyBoard, 'done-archive')).toMatch(/list/i);
    expect(addTemplateRule(emptyBoardState, 'b-empty', 'done-archive', NOW)).toBe(emptyBoardState);

    let listOnly = addList(emptyBoardState, 'b-empty', 'Requests', 'l-requests');
    expect(templateUnavailableReason(boardOf(listOnly, 'b-empty'), 'requests-assign')).toMatch(/member/i);
    expect(addTemplateRule(listOnly, 'b-empty', 'requests-assign', NOW)).toBe(listOnly);
    expect(templateUnavailableReason(boardOf(listOnly, 'b-empty'), 'done-archive')).toBeNull();

    listOnly = addMember(listOnly, 'b-empty', 'Dana', '#4A86C2', 'm-dana');
    expect(templateUnavailableReason(boardOf(listOnly, 'b-empty'), 'requests-assign')).toBeNull();
    const withRequests = addTemplateRule(listOnly, 'b-empty', 'requests-assign', NOW);
    const rule = boardOf(withRequests, 'b-empty').automation.rules[0];
    expect(rule.trigger).toEqual({ type: 'card_created' });
    expect(rule.conditions).toEqual([expect.objectContaining({ type: 'in_list', listId: 'l-requests' })]);
    expect(rule.actions).toEqual([expect.objectContaining({ type: 'assign_member', memberId: 'm-dana' })]);
  });
});

describe('rule import, export and validation', () => {
  function richRuleState(): KandoState {
    let state = base();
    state = withRule(
      state,
      makeRule({
        id: 'rule-export',
        name: 'Export me',
        trigger: { type: 'card_moved_to_list', listId: 'l-done' },
        conditions: [makeCondition('has_label', { labelId: 'lbl-urgent' })],
        actions: [makeAction('add_comment', { text: 'Exported' }), makeAction('archive_card')],
      }),
    );
    return state;
  }

  it('exports rules as JSON without runtime ids and round-trips through import', () => {
    const board = boardOf(richRuleState());
    const text = exportAutomationRules(board);
    const parsed = JSON.parse(text) as {
      format: string;
      version: number;
      board: string;
      rules: Array<Record<string, unknown>>;
    };
    expect(parsed.format).toBe('kando-automation-rules');
    expect(parsed.version).toBe(1);
    expect(parsed.board).toBe('Board');
    expect(parsed.rules).toHaveLength(1);
    expect(parsed.rules[0]).toMatchObject({
      name: 'Export me',
      enabled: true,
      match: 'all',
      trigger: { type: 'card_moved_to_list', listId: 'l-done' },
    });
    expect(parsed.rules[0]).not.toHaveProperty('id');
    expect((parsed.rules[0].actions as Array<Record<string, unknown>>)[0]).not.toHaveProperty('id');
    expect((parsed.rules[0].conditions as Array<Record<string, unknown>>)[0]).not.toHaveProperty('id');

    const imported = parseAutomationImport(text, NOW);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.rules).toHaveLength(1);
    expect(imported.rules[0].id).not.toBe('rule-export');
    expect(imported.rules[0].name).toBe('Export me');
    expect(imported.rules[0].trigger).toEqual({ type: 'card_moved_to_list', listId: 'l-done' });
    expect(imported.rules[0].conditions[0]).toMatchObject({ type: 'has_label', labelId: 'lbl-urgent' });
    expect(imported.rules[0].actions.map((action) => action.type)).toEqual(['add_comment', 'archive_card']);
    expect(imported.rules[0].conditions[0].id).toBeTruthy();
    expect(imported.rules[0].actions[0].id).toBeTruthy();
    expect(imported.rules[0].createdAt).toBe(NOW.toISOString());
    expect(validateAutomationRule(imported.rules[0])).toEqual([]);
  });

  it('accepts a raw array of rules', () => {
    const result = parseAutomationImport(
      JSON.stringify([
        { name: 'Raw rule', trigger: { type: 'card_created' }, actions: [{ type: 'archive_card' }] },
      ]),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rules[0].name).toBe('Raw rule');
      expect(result.rules[0].enabled).toBe(true);
      expect(result.rules[0].match).toBe('all');
    }
  });

  it('rejects invalid JSON and bad file shapes', () => {
    const valid = { name: 'Valid', trigger: { type: 'card_created' }, actions: [{ type: 'archive_card' }] };
    const cases: Array<[string, RegExp]> = [
      ['this is not json', /not valid JSON/i],
      [JSON.stringify({ format: 'other-app', version: 1, rules: [valid] }), /not a Kando automation/i],
      [JSON.stringify({ format: 'kando-automation-rules', version: 2, rules: [valid] }), /unsupported/i],
      [JSON.stringify({ format: 'kando-automation-rules', version: 1, rules: [] }), /empty/i],
      [JSON.stringify({ format: 'kando-automation-rules', version: 1 }), /rules list/i],
      [JSON.stringify({ format: 'kando-automation-rules', version: 1, rules: 'nope' }), /rules list/i],
      [JSON.stringify([valid, { ...valid, enabled: 'yes' }]), /enabled must be true or false/i],
      [
        JSON.stringify(
          Array.from({ length: 201 }, (_, index) => ({ ...valid, name: `Rule ${index + 1}` })),
        ),
        /too many rules/i,
      ],
    ];
    for (const [text, pattern] of cases) {
      const result = parseAutomationImport(text, NOW);
      expect(result.ok, text.slice(0, 60)).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    }
  });

  it('rejects invalid triggers, conditions and actions with helpful errors', () => {
    const baseRule = {
      name: 'Bad rule',
      trigger: { type: 'card_created' },
      conditions: [] as unknown[],
      actions: [{ type: 'archive_card' }] as unknown[],
    };
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ ...baseRule, name: '   ' }, /rule name/i],
      [{ ...baseRule, trigger: { type: 'bogus' } }, /valid trigger/i],
      [{ ...baseRule, trigger: { type: 'card_moved_to_list' } }, /choose a list/i],
      [{ ...baseRule, trigger: { type: 'scheduled', time: '25:00' } }, /HH:MM/],
      [
        { ...baseRule, trigger: { type: 'due_reached', mode: 'within', days: -1 } },
        /whole number/i,
      ],
      [{ ...baseRule, conditions: [{ type: 'has_label' }] }, /choose a label/i],
      [{ ...baseRule, conditions: [{ type: 'in_list' }] }, /choose a list/i],
      [{ ...baseRule, conditions: [{ type: 'due_within', days: 1.5 }] }, /whole number/i],
      [{ ...baseRule, conditions: [{ type: 'field_equals', fieldId: 'cf-effort', value: '' }] }, /enter a value/i],
      [{ ...baseRule, conditions: [{ type: 'title_contains', text: '' }] }, /enter text/i],
      [{ ...baseRule, actions: [] }, /at least one action/i],
      [{ ...baseRule, actions: [{ type: 'not_real' }] }, /valid action/i],
      [{ ...baseRule, actions: [{ type: 'add_comment', text: '   ' }] }, /comment text/i],
      [{ ...baseRule, actions: [{ type: 'set_due_days', days: 400 }] }, /whole number/i],
      [{ ...baseRule, actions: [{ type: 'create_card', listId: 'l-backlog' }] }, /title/i],
      [{ ...baseRule, actions: [{ type: 'add_checklist', items: [] }] }, /checklist item/i],
    ];
    for (const [raw, pattern] of cases) {
      const result = parseAutomationImport(JSON.stringify([raw]), NOW);
      expect(result.ok, JSON.stringify(raw)).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    }
  });

  it('merges or replaces rules with fresh ids', () => {
    const parsed = parseAutomationImport(
      JSON.stringify([
        { name: 'Imported one', trigger: { type: 'card_created' }, actions: [{ type: 'watch_card' }] },
        { name: 'Imported two', trigger: { type: 'comment_posted' }, actions: [{ type: 'archive_card' }] },
      ]),
      NOW,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const mergedState = importAutomationRules(richRuleState(), 'b1', parsed.rules, 'merge', NOW);
    const mergedRules = boardOf(mergedState).automation.rules;
    expect(mergedRules).toHaveLength(3);
    expect(mergedRules[0].id).toBe('rule-export');
    expect(mergedRules[1].name).toBe('Imported one');
    expect(mergedRules[1].id).not.toBe(parsed.rules[0].id);
    expect(mergedRules[1].id).not.toBe(mergedRules[0].id);
    expect(mergedRules[2].name).toBe('Imported two');

    let withRuntime = updateBoard(mergedState, 'b1', (board) => ({
      ...board,
      automation: {
        ...board.automation,
        scheduled: { 'rule-export': '2026-12-17' },
        fired: { 'rule-export:c1': 'due:2026-12-20:overdue:2' },
      },
    }));
    withRuntime = updateBoard(withRuntime, 'b1', (board) => ({
      ...board,
      automation: { ...board.automation, log: [{ id: 'run-1', at: ISO, ruleId: 'rule-export', ruleName: 'Export me', cardId: 'c1', cardTitle: 'Task one', trigger: 'x', actions: [], status: 'ok' }] },
    }));
    const replacedState = importAutomationRules(withRuntime, 'b1', parsed.rules, 'replace', NOW);
    const replaced = boardOf(replacedState).automation;
    expect(replaced.rules.map((rule) => rule.name)).toEqual(['Imported one', 'Imported two']);
    expect(replaced.rules[0].id).not.toBe(parsed.rules[0].id);
    expect(replaced.scheduled).toEqual({});
    expect(replaced.fired).toEqual({});
    expect(replaced.log).toHaveLength(1);
  });

  it('validates a builder draft and reports the first problems', () => {
    const draft = createRuleDraft(boardOf(base()), NOW);
    expect(draft.name).toBe('');
    expect(draft.trigger.type).toBe('card_created');
    const errors = validateAutomationRule({
      ...draft,
      name: '   ',
      trigger: { type: 'scheduled' },
      conditions: [makeCondition('has_label')],
      actions: [makeAction('add_comment', { text: '' })],
    });
    const joined = errors.join(' | ');
    expect(joined).toMatch(/enter a rule name/i);
    expect(joined).toMatch(/HH:MM/);
    expect(joined).toMatch(/choose a label/i);
    expect(joined).toMatch(/comment text/i);
    expect(validateAutomationRule({ ...draft, name: 'Good', actions: [] }).join(' ')).toMatch(/at least one action/i);
    expect(validateAutomationRule({ ...draft, name: 'Good' })).toEqual([]);
  });
});

describe('rule CRUD, run counts and descriptions', () => {
  it('updates, toggles, duplicates and deletes rules', () => {
    let state = base();
    const rule = makeRule({
      name: 'First name',
      id: 'rule-1',
      trigger: { type: 'card_created' },
      actions: [makeAction('add_comment', { text: 'Hi' })],
    });
    state = updateAutomationRule(state, 'b1', rule, at(16));
    expect(boardOf(state).automation.rules).toHaveLength(1);
    expect(boardOf(state).automation.rules[0].updatedAt).toBe(at(16).toISOString());

    state = updateAutomationRule(state, 'b1', { ...rule, name: 'Renamed', actions: [makeAction('archive_card')] }, at(17));
    expect(boardOf(state).automation.rules).toHaveLength(1);
    expect(boardOf(state).automation.rules[0]).toMatchObject({ name: 'Renamed', updatedAt: at(17).toISOString() });
    expect(boardOf(state).automation.rules[0].actions[0].type).toBe('archive_card');

    state = setAutomationRuleEnabled(state, 'b1', 'rule-1', false, at(17));
    expect(boardOf(state).automation.rules[0].enabled).toBe(false);

    state = duplicateAutomationRule(state, 'b1', 'rule-1', at(17));
    const rules = boardOf(state).automation.rules;
    expect(rules).toHaveLength(2);
    expect(rules[1].name).toBe('Renamed (copy)');
    expect(rules[1].id).not.toBe('rule-1');
    expect(rules[1].enabled).toBe(false);
    expect(rules[1].actions[0].id).not.toBe(rules[0].actions[0].id);
    expect(rules[1].trigger).not.toBe(rules[0].trigger);
    expect(rules[1].trigger).toEqual(rules[0].trigger);
    const copyId = rules[1].id;

    state = deleteAutomationRule(state, 'b1', 'rule-1');
    expect(boardOf(state).automation.rules.map((item) => item.id)).toEqual([copyId]);
    expect(deleteAutomationRule(state, 'b1', 'missing-rule')).toBe(state);
  });

  it('clears the run log and keeps scheduled/fired maps tidy when rules are deleted', () => {
    const start = withRule(
      base(),
      makeRule({
        name: 'Comment watcher',
        id: 'rule-watch',
        trigger: { type: 'comment_posted' },
        actions: [makeAction('archive_card')],
      }),
    );
    const ran = runAutomationPass(start, 'b1', [event('comment_posted')], NOW).state;
    expect(boardOf(ran).automation.log).toHaveLength(1);
    const cleared = clearAutomationLog(ran, 'b1');
    expect(boardOf(cleared).automation.log).toEqual([]);
    expect(clearAutomationLog(cleared, 'b1')).toBe(cleared);

    let withMaps = updateBoard(start, 'b1', (board) => ({
      ...board,
      automation: {
        ...board.automation,
        scheduled: { 'rule-watch': '2026-12-17', other: '2026-12-16' },
        fired: { 'rule-watch:c1': 'due:2026-12-20:overdue:2', 'other:c1': 'x' },
      },
    }));
    withMaps = deleteAutomationRule(withMaps, 'b1', 'rule-watch');
    expect(boardOf(withMaps).automation.scheduled).toEqual({ other: '2026-12-16' });
    expect(boardOf(withMaps).automation.fired).toEqual({ 'other:c1': 'x' });
  });

  it('counts only runs from the last 24 hours, overall and per rule', () => {
    const run = (id: string, ruleId: string, atDate: Date): AutomationRun => ({
      id,
      at: atDate.toISOString(),
      ruleId,
      ruleName: ruleId,
      cardId: 'c1',
      cardTitle: 'Task one',
      trigger: 'a comment is posted',
      actions: ['Added a comment'],
      status: 'ok',
    });
    const state = updateBoard(base(), 'b1', (board) => ({
      ...board,
      automation: {
        ...board.automation,
        log: [
          run('r1', 'rule-a', new Date(NOW.getTime() - 60 * 60 * 1000)),
          run('r2', 'rule-b', new Date(NOW.getTime() - 20 * 60 * 60 * 1000)),
          run('r3', 'rule-a', new Date(NOW.getTime() - 25 * 60 * 60 * 1000)),
          run('r4', 'rule-b', new Date(NOW.getTime() - 48 * 60 * 60 * 1000)),
        ],
      },
    }));
    const automation = boardOf(state).automation;
    expect(runsLast24Hours(automation, undefined, NOW)).toBe(2);
    expect(runsLast24Hours(automation, 'rule-a', NOW)).toBe(1);
    expect(runsLast24Hours(automation, 'rule-b', NOW)).toBe(1);
    expect(runsLast24Hours(automation, 'missing', NOW)).toBe(0);
    expect(runsLast24Hours(undefined, undefined, NOW)).toBe(0);
  });

  it('describes triggers, conditions and actions in plain sentences', () => {
    const board = boardOf(base());
    expect(describeTrigger({ type: 'card_created' }, board)).toBe('a card is created');
    expect(describeTrigger({ type: 'card_moved_to_list', listId: 'l-done' }, board)).toBe('a card moves to “Done”');
    expect(describeTrigger({ type: 'card_moved_out_of_list', listId: 'l-backlog' }, board)).toBe('a card moves out of “Backlog”');
    expect(describeTrigger({ type: 'label_added', labelId: 'lbl-urgent' }, board)).toBe('label “Urgent” is added');
    expect(describeTrigger({ type: 'priority_changed', priority: 'urgent' }, board)).toBe('priority changes to Urgent');
    expect(describeTrigger({ type: 'due_reached', mode: 'within', days: 2 }, board)).toBe('the due date is within 2 days');
    expect(describeTrigger({ type: 'due_reached', mode: 'overdue' }, board)).toBe('the due date is overdue');
    expect(describeTrigger({ type: 'scheduled', time: '09:30' }, board)).toBe('daily at 09:30');
    expect(describeCondition({ id: 'x', type: 'assigned_to', memberId: 'm-alice' }, board)).toBe('is assigned to Alice');
    expect(describeCondition({ id: 'x', type: 'in_list', listId: 'l-done' }, board)).toBe('is in list “Done”');
    expect(describeAction({ id: 'x', type: 'move_to_list', listId: 'l-done' }, board)).toBe('Move card to list “Done”');
    expect(describeAction({ id: 'x', type: 'set_priority', priority: 'high' }, board)).toBe('Set priority to High');
    expect(describeAction({ id: 'x', type: 'create_card', listId: 'l-done', title: 'New thing' }, board)).toBe(
      'Create card “New thing” in “Done”',
    );
  });
});
