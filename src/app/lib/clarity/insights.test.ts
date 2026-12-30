import { describe, expect, it } from 'vitest';
import type { Task } from '@/types/task';
import { currentSprint, daysPastDue, marginNotes, ownerTendencies, sprintRecap } from './insights';

const TODAY = new Date('2026-05-24T12:00:00');
const MEMBERS = [
  { id: 'u1', name: 'Mira Cho' },
  { id: 'u2', name: 'Alex Reyes' },
  { id: 'u3', name: 'Kwame Mensah' },
];

let seq = 0;
function task(overrides: Partial<Task> = {}): Task {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `Task ${seq}`,
    description: 'Something to do.',
    status: 'todo',
    priority: 'med',
    labels: [],
    assignees: [],
    subtasks: [],
    ...overrides,
  };
}

describe('daysPastDue', () => {
  it('counts whole days for open tasks past due', () => {
    expect(daysPastDue(task({ due: '2026-05-20' }), TODAY)).toBe(4);
  });
  it('is 0 for done, undated, or future tasks', () => {
    expect(daysPastDue(task({ due: '2026-05-20', status: 'done' }), TODAY)).toBe(0);
    expect(daysPastDue(task(), TODAY)).toBe(0);
    expect(daysPastDue(task({ due: '2026-06-01' }), TODAY)).toBe(0);
  });
});

describe('ownerTendencies', () => {
  it('picks the person with the most tasks per label', () => {
    const tasks = [
      task({ labels: ['frontend'], assignees: ['u3'] }),
      task({ labels: ['frontend'], assignees: ['u3', 'u1'] }),
      task({ labels: ['frontend'], assignees: ['u2'] }),
    ];
    expect(ownerTendencies(tasks)).toEqual([{ label: 'frontend', memberId: 'u3', count: 2 }]);
  });

  it('ignores one-offs and ties', () => {
    const tasks = [
      task({ labels: ['design'], assignees: ['u1'] }),
      task({ labels: ['backend'], assignees: ['u1'] }),
      task({ labels: ['backend'], assignees: ['u2'] }),
      task({ labels: ['backend'], assignees: ['u1'] }),
      task({ labels: ['backend'], assignees: ['u2'] }),
    ];
    expect(ownerTendencies(tasks)).toEqual([]);
  });
});

describe('marginNotes', () => {
  const history = [
    task({ labels: ['frontend'], assignees: ['u3'], status: 'done' }),
    task({ labels: ['frontend'], assignees: ['u3'] }),
  ];

  it('suggests the usual owner for an unassigned task', () => {
    const target = task({ labels: ['frontend', 'bug'] });
    const [note] = marginNotes({ task: target, boardTasks: [...history, target], members: MEMBERS, today: TODAY });
    expect(note.id).toBe('owner');
    expect(note.text).toContain('Kwame usually picks up Frontend work');
    expect(note.action).toEqual({ kind: 'patch', label: 'Assign Kwame', patch: { assignees: ['u3'] } });
  });

  it('does not suggest someone who is not on the team', () => {
    const target = task({ labels: ['frontend'] });
    const [note] = marginNotes({
      task: target,
      boardTasks: [...history, target],
      members: MEMBERS.filter(m => m.id !== 'u3'),
      today: TODAY,
    });
    expect(note.id).toBe('owner');
    expect(note.action).toBeUndefined();
  });

  it('offers a new date for overdue tasks', () => {
    const target = task({ assignees: ['u1'], due: '2026-05-21' });
    const [note] = marginNotes({ task: target, boardTasks: [target], members: MEMBERS, today: TODAY });
    expect(note.text).toBe('3 days past due.');
    expect(note.action).toMatchObject({ kind: 'patch', patch: { due: '2026-05-31' } });
  });

  it('only offers a breakdown action when one is available', () => {
    const target = task({ assignees: ['u1'], priority: 'high' });
    const without = marginNotes({ task: target, boardTasks: [target], members: MEMBERS, today: TODAY });
    const withIt = marginNotes({ task: target, boardTasks: [target], members: MEMBERS, today: TODAY, canBreakdown: true });
    expect(without[0].action).toBeUndefined();
    expect(withIt[0].action).toEqual({ kind: 'breakdown', label: 'Break it down' });
  });

  it('shows at most two notes, and none for done tasks', () => {
    const busy = task({ priority: 'high', due: '2026-05-01', description: '' });
    expect(marginNotes({ task: busy, boardTasks: [busy], members: MEMBERS, today: TODAY })).toHaveLength(2);
    const done = task({ status: 'done', description: '' });
    expect(marginNotes({ task: done, boardTasks: [done], members: MEMBERS, today: TODAY })).toEqual([]);
  });

  it('stays quiet on a well-kept task', () => {
    const tidy = task({ assignees: ['u1'], due: '2026-06-10' });
    expect(marginNotes({ task: tidy, boardTasks: [tidy], members: MEMBERS, today: TODAY })).toEqual([]);
  });
});

describe('sprintRecap', () => {
  it('finds the current sprint from open tasks', () => {
    expect(
      currentSprint([
        task({ sprint: 'Sprint 13', status: 'done' }),
        task({ sprint: 'Sprint 13', status: 'done' }),
        task({ sprint: 'Sprint 14' }),
      ]),
    ).toBe('Sprint 14');
  });

  it('summarises owners, unplanned work and slipping tasks', () => {
    const tasks = [
      task({ sprint: 'Sprint 14', labels: ['backend'], assignees: ['u2'], createdAt: '2026-05-10T09:00:00Z', status: 'done' }),
      task({ sprint: 'Sprint 14', labels: ['backend'], assignees: ['u2'], createdAt: '2026-05-10T10:00:00Z', due: '2026-05-20' }),
      task({ sprint: 'Sprint 14', labels: ['bug'], createdAt: '2026-05-18T10:00:00Z', due: '2026-05-22' }),
      task({ labels: ['bug'], due: '2026-05-23' }),
    ];
    const recap = sprintRecap({ tasks, members: MEMBERS, today: TODAY });

    expect(recap.sprint).toBe('Sprint 14');
    expect(recap.done).toBe(1);
    expect(recap.owners).toEqual([
      { label: 'backend', labelName: 'Backend', memberId: 'u2', name: 'Alex Reyes', count: 2 },
    ]);
    expect(recap.unplanned.notInSprint.map(t => t.id)).toEqual([tasks[3].id]);
    expect(recap.unplanned.addedMidSprint.map(t => t.id)).toEqual([tasks[2].id]);
    expect(recap.slipping.map(s => s.days)).toEqual([4, 2, 1]);
    expect(recap.slippingLabel).toEqual({ label: 'bug', labelName: 'Bug', count: 2 });
  });

  it('handles an empty board', () => {
    const recap = sprintRecap({ tasks: [], members: MEMBERS, today: TODAY });
    expect(recap).toMatchObject({ sprint: null, total: 0, owners: [], slipping: [], slippingLabel: null });
  });
});
