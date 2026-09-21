'use client';

import type { KeyboardEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Spark } from '../ui/Spark';
import { useAuthToken } from '../lib/auth/useAuthToken';
import { getAiUsage, generateTasks, type AiUsage, type TaskSuggestion } from '../lib/api/ai';
import type { Priority } from '@/types/task';

export interface GenerateTasksModalProps {
  boardId: string;
  onClose: () => void;
  onAcceptSuggestion: (suggestion: TaskSuggestion) => void;
}

const FOCUSABLE =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),' +
  'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', med: 'Med', low: 'Low' };

export function GenerateTasksModal({ boardId, onClose, onAcceptSuggestion }: GenerateTasksModalProps) {
  const getToken = useAuthToken();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<TaskSuggestion[]>([]);
  const [addedTitles, setAddedTitles] = useState<Set<string>>(new Set());
  const [dismissedTitles, setDismissedTitles] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load current usage up front so the limit is shown (or the upgrade stub
  // is shown) before the user spends any effort typing a prompt.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const result = await getAiUsage(token);
        if (!cancelled) setUsage(result);
      } catch {
        if (!cancelled) setError('Could not check your AI usage. Try again shortly.');
      }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  // Focus management + scroll lock
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    firstFocusable?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      previouslyFocused?.focus();
    };
  }, []);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;

    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  };

  const handleSubmit = async () => {
    if (!input.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const result = await generateTasks(token, boardId, input.trim());
      setSuggestions(result.suggestions);
      setAddedTitles(new Set());
      setDismissedTitles(new Set());
      setUsage(result.usage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate task suggestions.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccept = (suggestion: TaskSuggestion) => {
    onAcceptSuggestion(suggestion);
    setAddedTitles(prev => new Set(prev).add(suggestion.title));
  };

  const handleDismiss = (suggestion: TaskSuggestion) => {
    setDismissedTitles(prev => new Set(prev).add(suggestion.title));
  };

  const visibleSuggestions = suggestions.filter(s => !dismissedTitles.has(s.title));
  const limitReached = usage !== null && usage.remaining <= 0 && suggestions.length === 0;

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(31, 26, 21, 0.4)', backdropFilter: 'blur(2px)' }}
      />

      {/* Dialog positioner */}
      <div
        onClick={onClose}
        className="p-[12px] md:p-[24px]"
        style={{ position: 'fixed', inset: 0, zIndex: 51, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="generate-tasks-title"
          ref={dialogRef}
          onKeyDown={handleKeyDown}
          onClick={e => e.stopPropagation()}
          className="bg-paper rounded-[16px] shadow-[var(--shadow-3)] flex flex-col w-full max-w-[560px] max-h-[85vh] overflow-y-auto outline-none p-[24px] md:p-[32px]"
        >
          <div className="flex items-center justify-between mb-[18px]">
            <h2 id="generate-tasks-title" className="flex items-center gap-[8px] font-display text-[22px] font-normal text-ink m-0">
              <Spark size={16} color="var(--ember)" />
              Generate with AI
              <Badge tone="ai" size="sm">PRO</Badge>
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="text-ash hover:text-ink transition-colors duration-150 shrink-0"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {usage === null && !error && (
            <p className="font-ui text-[13px] text-ash">Checking your AI usage…</p>
          )}

          {limitReached && (
            <div className="flex flex-col items-center text-center gap-[10px] py-[24px]">
              <p className="font-ui text-[14px] text-ink m-0">
                You&rsquo;ve used all {usage?.limit} free AI generations.
              </p>
              <p className="font-ui text-[13px] text-ash m-0">
                Upgrade to Pro for unlimited AI-suggested tasks.
              </p>
              <Link href="/settings?section=billing" onClick={onClose}>
                <Button type="button" variant="solid" tone="ember" size="md">
                  Upgrade to Pro
                </Button>
              </Link>
            </div>
          )}

          {usage !== null && !limitReached && (
            <>
              <label htmlFor="ai-input" className="font-ui text-[12px] text-ash mb-[6px] block">
                What do you want to accomplish?
              </label>
              <textarea
                id="ai-input"
                value={input}
                onChange={e => setInput(e.target.value)}
                disabled={submitting}
                maxLength={1000}
                rows={3}
                placeholder="e.g. Prep the mobile app for a v2 launch"
                className="font-ui text-[13px] text-ink bg-bone border border-chalk rounded-[8px] px-[10px] py-[8px] outline-none w-full resize-none transition-colors duration-150 focus:border-slate mb-[10px]"
              />

              <div className="flex items-center justify-between mb-[16px]">
                <span className="font-ui text-[11px] text-ash">
                  {usage.remaining} of {usage.limit} free generations left
                </span>
                <Button type="button" variant="solid" tone="ember" size="sm" onClick={handleSubmit} disabled={submitting || !input.trim()}>
                  {submitting ? 'Generating…' : 'Generate tasks'}
                </Button>
              </div>

              {error && (
                <p className="font-ui text-[12px] mb-[12px] m-0" style={{ color: 'var(--rose)' }}>{error}</p>
              )}

              {visibleSuggestions.length > 0 && (
                <div className="flex flex-col gap-[10px]">
                  {visibleSuggestions.map(suggestion => {
                    const added = addedTitles.has(suggestion.title);
                    return (
                      <div key={suggestion.title} className="p-[12px] rounded-[10px] border border-chalk bg-bone">
                        <div className="flex items-start justify-between gap-[10px] mb-[4px]">
                          <p className="font-ui font-semibold text-[13px] text-ink m-0">{suggestion.title}</p>
                          <span className="font-mono text-[10px] text-ash uppercase tracking-[0.06em] shrink-0">
                            {PRIORITY_LABEL[suggestion.priority]}
                          </span>
                        </div>
                        {suggestion.description && (
                          <p className="font-ui text-[12px] text-ash italic mb-[10px] m-0">{suggestion.description}</p>
                        )}
                        <div className="flex items-center gap-[8px] mt-[10px]">
                          <Button type="button" variant="solid" size="sm" onClick={() => handleAccept(suggestion)} disabled={added}>
                            {added ? 'Added' : 'Add'}
                          </Button>
                          <Button type="button" variant="ghost" size="sm" onClick={() => handleDismiss(suggestion)} disabled={added}>
                            Dismiss
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
