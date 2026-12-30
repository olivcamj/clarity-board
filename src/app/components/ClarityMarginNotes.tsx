'use client';

import { useState } from 'react';
import type { MarginNote } from '../lib/clarity/insights';
import { Button } from '../ui/Button';
import { Spark } from '../ui/Spark';

interface ClarityMarginNotesProps {
  notes: MarginNote[];
  onApply: (note: MarginNote) => void;
  /** True while an action from these notes is running (e.g. an AI breakdown). */
  busy?: boolean;
}

/**
 * Clarity's notes in the task modal's side panel. Each one is a suggestion:
 * nothing changes on the task until someone presses its action.
 */
export function ClarityMarginNotes({ notes, onApply, busy = false }: ClarityMarginNotesProps) {
  const [dismissed, setDismissed] = useState<MarginNote['id'][]>([]);
  const visible = notes.filter(note => !dismissed.includes(note.id));
  if (visible.length === 0) return null;

  return (
    <section
      aria-label="Clarity notes"
      className="mb-[22px] rounded-[10px] border border-dashed border-ember bg-ember-soft/50 p-[12px]"
    >
      <p className="flex items-center gap-[6px] font-mono text-[10px] uppercase tracking-[0.08em] text-ember-hot m-0 mb-[8px]">
        <Spark size={10} color="var(--ember)" />
        Clarity
      </p>
      <ul className="list-none m-0 p-0 flex flex-col gap-[12px]">
        {visible.map(note => (
          <li key={note.id} className="flex flex-col gap-[8px]">
            <p className="font-ui text-[12.5px] leading-[1.45] text-soot m-0">{note.text}</p>
            <div className="flex items-center gap-[4px]">
              {note.action && (
                <Button
                  type="button"
                  variant="outline"
                  tone="ember"
                  size="sm"
                  disabled={busy}
                  onClick={() => onApply(note)}
                >
                  {note.action.label}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Dismiss note: ${note.text}`}
                onClick={() => setDismissed(prev => [...prev, note.id])}
              >
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
