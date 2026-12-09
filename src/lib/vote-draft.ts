/**
 * Drafts of a round you haven't finished: your ranking, comments, guesses and pandering calls
 * while voting, and the note on your own song while picking. They're kept on
 * the phone (localStorage, set up by supabase.ts) so leaving the round, or the
 * phone closing the app in the background, doesn't lose them. Nothing here is
 * sent anywhere; the server only gets what you save or lock in.
 */

const PREFIX = 'gauntlet.draft.';
/** Drafts older than this are dropped the next time one is read. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type VotingDraft = {
  /** Song ids in the order you dragged them. */
  order: string[];
  comments: Record<string, string>;
  /** Song id → the player you guessed picked it. */
  guesses: Record<string, string>;
  /** What you're adding to your own song's note. */
  myAddition: string;
  /** Song ids you called pandering. Missing in drafts from before pandering calls. */
  pandering?: string[];
};

type Stored<T> = { savedAt: number; draft: T };

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  readonly length: number;
  key(index: number): string | null;
};

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage as Storage | undefined;
  } catch {
    return undefined;
  }
}

function key(kind: 'voting' | 'pick-note', userId: string, roundId: string) {
  return `${PREFIX}${kind}.${userId}.${roundId}`;
}

function read<T>(k: string, store = storage()): T | null {
  try {
    const raw = store?.getItem(k);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Stored<T>;
    if (!stored || typeof stored.savedAt !== 'number' || Date.now() - stored.savedAt > MAX_AGE_MS) {
      store?.removeItem(k);
      return null;
    }
    return stored.draft;
  } catch {
    return null;
  }
}

function write<T>(k: string, draft: T, store = storage()) {
  try {
    store?.setItem(k, JSON.stringify({ savedAt: Date.now(), draft } satisfies Stored<T>));
  } catch {
    // A full or missing store just means no draft; the round still works.
  }
}

function remove(k: string, store = storage()) {
  try {
    store?.removeItem(k);
  } catch {
    // Nothing to do.
  }
}

/** Drop drafts that are too old, so finished rounds don't pile up on the phone. */
export function pruneDrafts(store = storage()) {
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) read(k, store);
  } catch {
    // Nothing to do.
  }
}

export function loadVotingDraft(userId: string, roundId: string, store = storage()) {
  return read<VotingDraft>(key('voting', userId, roundId), store);
}

export function saveVotingDraft(userId: string, roundId: string, draft: VotingDraft, store = storage()) {
  write(key('voting', userId, roundId), draft, store);
}

export function clearVotingDraft(userId: string, roundId: string, store = storage()) {
  remove(key('voting', userId, roundId), store);
}

export function loadPickNoteDraft(userId: string, roundId: string, store = storage()) {
  return read<string>(key('pick-note', userId, roundId), store);
}

export function savePickNoteDraft(userId: string, roundId: string, note: string, store = storage()) {
  write(key('pick-note', userId, roundId), note, store);
}

export function clearPickNoteDraft(userId: string, roundId: string, store = storage()) {
  remove(key('pick-note', userId, roundId), store);
}

/**
 * Put songs back in the order you left them. Songs that have since left the
 * round are dropped, and any new ones go at the bottom in their usual order.
 */
export function restoreOrder<T extends { id: string }>(songs: T[], savedOrder: string[] | undefined): T[] {
  if (!savedOrder?.length) return songs;
  const byId = new Map(songs.map((s) => [s.id, s]));
  const restored = savedOrder.flatMap((id) => {
    const song = byId.get(id);
    if (!song) return [];
    byId.delete(id);
    return [song];
  });
  return [...restored, ...songs.filter((s) => byId.has(s.id))];
}

/** Keep only the entries for songs still in the round (and, for guesses, players still in it). */
export function keepKnown(
  entries: Record<string, string> | undefined,
  songIds: Set<string>,
  values?: Set<string>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries ?? {}).filter(
      ([songId, value]) => songIds.has(songId) && typeof value === 'string' && (!values || values.has(value))
    )
  );
}
