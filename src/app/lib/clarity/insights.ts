// Clarity's board insights: pure functions over a board's tasks, no network
// calls. They power the margin notes in the task modal and the sprint recap,
// and run the same way on the public demo (which can't spend AI calls).

import type { LabelKey, Task } from '@/types/task';
import { LABELS, personName } from '../../data/labels';

export interface Member {
  id: string;
  name: string;
}

const DAY_MS = 86_400_000;
/** A sprint task created this long after the sprint's first task counts as added mid-sprint. */
const MID_SPRINT_GRACE_DAYS = 2;
/** A label needs at least this many tasks with one person before we call it a pattern. */
const MIN_TASKS_FOR_TENDENCY = 2;

// ─── Dates ───────────────────────────────────────────────────

/** Parses YYYY-MM-DD as local midnight (not UTC) and full timestamps as-is. */
export function parseDay(value: string): Date {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole days a task is past due, or 0 if it's done, undated, or not late. */
export function daysPastDue(task: Task, today: Date): number {
  if (!task.due || task.status === 'done') return 0;
  const diff = Math.round((startOfDay(today).getTime() - parseDay(task.due).getTime()) / DAY_MS);
  return Math.max(0, diff);
}

const isOpen = (task: Task) => task.status !== 'done';
const firstName = (name: string) => name.split(' ')[0] ?? name;
const labelName = (label: LabelKey) => LABELS[label]?.name ?? label;

function memberName(id: string, members: Member[]): string {
  return members.find(member => member.id === id)?.name ?? personName(id);
}

// ─── Who picks what up ───────────────────────────────────────

export interface OwnerTendency {
  label: LabelKey;
  memberId: string;
  count: number;
}

/**
 * For each label, the person who has taken the most tasks with it on this
 * board. Ties and one-offs aren't patterns, so they're left out.
 */
export function ownerTendencies(tasks: Task[]): OwnerTendency[] {
  const counts = new Map<LabelKey, Map<string, number>>();
  for (const task of tasks) {
    for (const label of task.labels ?? []) {
      const byMember = counts.get(label) ?? new Map<string, number>();
      for (const memberId of task.assignees ?? []) {
        byMember.set(memberId, (byMember.get(memberId) ?? 0) + 1);
      }
      counts.set(label, byMember);
    }
  }

  const tendencies: OwnerTendency[] = [];
  for (const [label, byMember] of counts) {
    const ranked = [...byMember.entries()].sort((a, b) => b[1] - a[1]);
    const [top, runnerUp] = ranked;
    if (!top || top[1] < MIN_TASKS_FOR_TENDENCY) continue;
    if (runnerUp && runnerUp[1] === top[1]) continue;
    tendencies.push({ label, memberId: top[0], count: top[1] });
  }
  return tendencies.sort((a, b) => b.count - a.count);
}

// ─── Margin notes (task modal) ───────────────────────────────

export type MarginNoteAction =
  | { kind: 'patch'; label: string; patch: Partial<Task> }
  | { kind: 'breakdown'; label: string };

export interface MarginNote {
  id: 'owner' | 'overdue' | 'breakdown' | 'description';
  text: string;
  action?: MarginNoteAction;
}

const MAX_MARGIN_NOTES = 2;

export function marginNotes({
  task,
  boardTasks,
  members,
  today,
  canBreakdown = false,
}: {
  task: Task;
  boardTasks: Task[];
  members: Member[];
  today: Date;
  canBreakdown?: boolean;
}): MarginNote[] {
  if (!isOpen(task)) return [];
  const notes: MarginNote[] = [];

  // 1. No owner → suggest whoever usually takes this kind of work.
  if ((task.assignees ?? []).length === 0) {
    const taskLabels = new Set(task.labels ?? []);
    const teamIds = new Set(members.map(member => member.id));
    const match = ownerTendencies(boardTasks).find(
      t => taskLabels.has(t.label) && (teamIds.size === 0 || teamIds.has(t.memberId)),
    );
    if (match) {
      const name = firstName(memberName(match.memberId, members));
      notes.push({
        id: 'owner',
        text: `No owner yet. ${name} usually picks up ${labelName(match.label)} work on this board.`,
        action: { kind: 'patch', label: `Assign ${name}`, patch: { assignees: [match.memberId] } },
      });
    } else {
      notes.push({ id: 'owner', text: 'No owner yet. Tasks with an owner are far less likely to stall.' });
    }
  }

  // 2. Past due → offer a realistic new date.
  const late = daysPastDue(task, today);
  if (late > 0) {
    const nextWeek = new Date(startOfDay(today).getTime() + 7 * DAY_MS);
    notes.push({
      id: 'overdue',
      text: `${late} ${late === 1 ? 'day' : 'days'} past due.`,
      action: {
        kind: 'patch',
        label: `Move to ${nextWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
        patch: { due: toISODate(nextWeek) },
      },
    });
  }

  // 3. High priority with no steps.
  if (task.priority === 'high' && (task.subtasks ?? []).length === 0) {
    notes.push({
      id: 'breakdown',
      text: 'High priority with no steps yet. A breakdown makes progress visible.',
      action: canBreakdown ? { kind: 'breakdown', label: 'Break it down' } : undefined,
    });
  }

  // 4. Nothing written down.
  if (!task.description?.trim()) {
    notes.push({
      id: 'description',
      text: 'No description yet. A line on what “done” means helps whoever picks this up.',
    });
  }

  return notes.slice(0, MAX_MARGIN_NOTES);
}

// ─── Sprint recap (board) ────────────────────────────────────

export interface SprintRecap {
  sprint: string | null;
  total: number;
  done: number;
  owners: { label: LabelKey; labelName: string; memberId: string; name: string; count: number }[];
  /** Open tasks that sit outside the sprint plan. */
  unplanned: { notInSprint: Task[]; addedMidSprint: Task[] };
  /** Open tasks past due, most overdue first. */
  slipping: { task: Task; days: number }[];
  /** The label that shows up most among slipping tasks, if any shows up twice. */
  slippingLabel: { label: LabelKey; labelName: string; count: number } | null;
}

/** The sprint most open tasks belong to, falling back to all tasks. */
export function currentSprint(tasks: Task[]): string | null {
  const tally = (list: Task[]) => {
    const counts = new Map<string, number>();
    for (const task of list) if (task.sprint) counts.set(task.sprint, (counts.get(task.sprint) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  return tally(tasks.filter(isOpen)) ?? tally(tasks);
}

export function sprintRecap({
  tasks,
  members,
  today,
  sprint,
}: {
  tasks: Task[];
  members: Member[];
  today: Date;
  sprint?: string | null;
}): SprintRecap {
  const activeSprint = sprint ?? currentSprint(tasks);
  const open = tasks.filter(isOpen);

  const owners = ownerTendencies(tasks)
    .slice(0, 3)
    .map(t => ({ ...t, labelName: labelName(t.label), name: memberName(t.memberId, members) }));

  let notInSprint: Task[] = [];
  let addedMidSprint: Task[] = [];
  if (activeSprint) {
    notInSprint = open.filter(task => task.sprint !== activeSprint);
    const sprintTasks = tasks.filter(task => task.sprint === activeSprint && task.createdAt);
    if (sprintTasks.length > 1) {
      const start = Math.min(...sprintTasks.map(task => new Date(task.createdAt!).getTime()));
      const cutoff = start + MID_SPRINT_GRACE_DAYS * DAY_MS;
      addedMidSprint = sprintTasks.filter(task => new Date(task.createdAt!).getTime() > cutoff);
    }
  }

  const slipping = open
    .map(task => ({ task, days: daysPastDue(task, today) }))
    .filter(entry => entry.days > 0)
    .sort((a, b) => b.days - a.days);

  const labelCounts = new Map<LabelKey, number>();
  for (const { task } of slipping) {
    for (const label of task.labels ?? []) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  const [topLabel] = [...labelCounts.entries()].sort((a, b) => b[1] - a[1]);
  const slippingLabel =
    topLabel && topLabel[1] >= 2 ? { label: topLabel[0], labelName: labelName(topLabel[0]), count: topLabel[1] } : null;

  return {
    sprint: activeSprint,
    total: tasks.length,
    done: tasks.length - open.length,
    owners,
    unplanned: { notInSprint, addedMidSprint },
    slipping,
    slippingLabel,
  };
}
