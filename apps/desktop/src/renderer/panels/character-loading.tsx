"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { useWorkshopWindow } from "../workshop-context.js";

export function CharacterLoading() {
  const { state, store } = useWorkshopWindow();
  const loading = state.characterLoading;
  const startedAt = loading?.startedAt;
  const [stepStartedFor, setStepStartedFor] = useState<number>();
  useLayoutEffect(() => {
    const current = store.read().characterLoading;
    if (current?.shownAt === null)
      store.set({ characterLoading: { ...current, shownAt: performance.now() } });
  }, [loading?.shownAt, store]);
  useEffect(() => {
    if (startedAt === undefined || !loading?.step) return;
    const timer = setTimeout(
      () => setStepStartedFor(startedAt),
      Math.max(0, 3000 - (performance.now() - startedAt)),
    );
    return () => clearTimeout(timer);
  }, [startedAt, loading?.step]);

  if (loading?.shownAt === undefined || state.stage === "start") return null;
  return (
    <div className="character-loading" data-character-loading>
      <div className="character-loading-content">
        <svg aria-hidden="true" viewBox="0 0 100 144" className="character-loading-shape">
          <path d="M39 22a11 11 0 1 1 22 0 11 11 0 0 1-22 0ZM36 39h28l13 13 14 32-8 5-18-26-2 23 10 43H58l-8-32-8 32H27l10-43-2-23-18 26-8-5 14-32Z" />
        </svg>
        <div className="character-loading-status" role="status">
          <span data-workshop-spinner aria-hidden="true" />
          <span>
            {loading.verb} {loading.label}
          </span>
          <small>{stepStartedFor === startedAt && loading.step}</small>
        </div>
      </div>
    </div>
  );
}
