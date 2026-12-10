import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { saveVotingDraft, type VotingDraft } from '@/lib/vote-draft';
import { saveServerVotingDraft } from '@/lib/vote-draft-sync';

/** How long after your last change the draft goes to your account. */
const UPLOAD_DELAY_MS = 3000;

export type DraftSyncStatus =
  | { state: 'idle' }
  | { state: 'pending' }
  | { state: 'saving' }
  | { state: 'saved'; at: number }
  | { state: 'failed'; message: string };

/**
 * Keeps your voting draft on the phone on every change, and on your account a
 * few seconds after you stop changing it, when the app goes to the background,
 * when you leave the screen, and straight away with saveNow (Save progress).
 *
 * syncedAt is the server's saved_at of the copy you started from, if it came
 * from (or already matches) your account; needsUpload says the phone's copy is
 * newer than your account's and should be sent once the screen opens.
 */
export function useVoteDraftSync({
  userId,
  roundId,
  draft,
  syncedAt,
  needsUpload,
}: {
  userId: string;
  roundId: string;
  draft: VotingDraft;
  syncedAt: number | undefined;
  needsUpload: boolean;
}) {
  const [status, setStatus] = useState<DraftSyncStatus>(() =>
    needsUpload ? { state: 'pending' } : syncedAt != null ? { state: 'saved', at: syncedAt } : { state: 'idle' }
  );
  const latest = useRef(draft);
  const syncedAtRef = useRef(syncedAt);
  // True while the latest draft hasn't reached your account yet.
  const dirty = useRef(needsUpload);
  // After locking in there's nothing more to save.
  const stopped = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Uploads run one at a time, in order.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(true);
  const firstRender = useRef(true);

  const upload = useCallback((): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const run = queue.current.then(async () => {
      if (stopped.current || !userId) return false;
      if (!dirty.current) return true;
      const sending = latest.current;
      dirty.current = false;
      if (mounted.current) setStatus({ state: 'saving' });
      const result = await saveServerVotingDraft(roundId, sending);
      if ('error' in result) {
        dirty.current = true;
        if (mounted.current) setStatus({ state: 'failed', message: result.error });
        return false;
      }
      syncedAtRef.current = result.savedAt;
      if (!stopped.current) saveVotingDraft(userId, roundId, latest.current, undefined, result.savedAt);
      if (mounted.current) setStatus(dirty.current ? { state: 'pending' } : { state: 'saved', at: result.savedAt });
      return true;
    });
    queue.current = run.catch(() => undefined);
    return run.catch(() => false);
  }, [userId, roundId]);

  // Every change: keep it on the phone now, send it to your account shortly.
  useEffect(() => {
    latest.current = draft;
    if (!userId || stopped.current) return;
    saveVotingDraft(userId, roundId, draft, undefined, syncedAtRef.current);
    if (firstRender.current) {
      firstRender.current = false;
      if (!dirty.current) return;
    } else {
      dirty.current = true;
      setStatus({ state: 'pending' });
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void upload(), UPLOAD_DELAY_MS);
  }, [userId, roundId, draft, upload]);

  // Don't wait for the timer if the app is being put away or the screen closed.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && dirty.current) void upload();
    });
    return () => subscription.remove();
  }, [upload]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (dirty.current) void upload();
    };
  }, [upload]);

  /** Stop saving: call once the ranking is locked in. */
  const stop = useCallback(() => {
    stopped.current = true;
    dirty.current = false;
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { status, saveNow: upload, stop };
}

/** What to show under Save progress. */
export function describeDraftSync(status: DraftSyncStatus): string {
  switch (status.state) {
    case 'idle':
      return 'Your progress saves to your account as you go, so you can leave and come back.';
    case 'pending':
      return 'Changes not saved to your account yet. Saving in a moment.';
    case 'saving':
      return 'Saving your progress…';
    case 'saved':
      return `Progress saved at ${formatClock(status.at)}. It's here when you come back, on any phone.`;
    case 'failed':
      return `Couldn't save to your account (${status.message}). It's still kept on this phone. Tap Save progress to try again.`;
  }
}

function formatClock(ms: number): string {
  const d = new Date(ms);
  const hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}
