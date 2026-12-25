'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type AskHandler = () => void;

interface AskClarityContextValue {
  /** Opens Clarity for the current page, or null when the page has nothing to ask about (no board open) — callers disable their button. */
  ask: AskHandler | null;
  setHandler: (handler: AskHandler | null) => void;
}

const AskClarityContext = createContext<AskClarityContextValue>({
  ask: null,
  setHandler: () => {},
});

export function AskClarityProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<AskHandler | null>(null);

  // Wrapped so React stores the function rather than calling it as an updater.
  const setHandler = useCallback((handler: AskHandler | null) => setAsk(() => handler), []);

  // ⌘K / Ctrl+K opens Clarity from anywhere in the app.
  useEffect(() => {
    if (!ask) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ask();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ask]);

  const value = useMemo<AskClarityContextValue>(() => ({ ask, setHandler }), [ask, setHandler]);

  return (
    <AskClarityContext.Provider value={value}>
      {children}
    </AskClarityContext.Provider>
  );
}

export function useAskClarity() {
  return useContext(AskClarityContext).ask;
}

/** Registers what "Ask Clarity" does while the calling page is mounted. Pass a stable (memoized) handler. */
export function useRegisterAskClarity(handler: AskHandler | null) {
  const { setHandler } = useContext(AskClarityContext);
  
  useEffect(() => {
    setHandler(handler);
    return () => setHandler(null);
  }, [handler, setHandler]);
}
