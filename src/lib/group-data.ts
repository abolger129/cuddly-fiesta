import { maskBlocked, withoutBlocked } from '@/lib/blocking';
import { check } from '@/lib/db';
import { isCategoryPickOver, isPastDeadline } from '@/lib/deadlines';
import { logError } from '@/lib/error-log';
import { loadBlockedIds } from '@/lib/safety';
import type { PanderingCalls } from '@/lib/scoring';
import { supabase } from '@/lib/supabase';
import { PROFILE_FIELDS } from '@/lib/types';
import type { CategorySuggestion, Group, Guess, Profile, Ranking, Round, Submission } from '@/lib/types';

export type GroupDetails = {
  group: Group;
  members: Profile[];
  rounds: Round[];
  /** Only rounds that are finished: earlier ones are hidden by the database. */
  submissions: Submission[];
  rankings: Ranking[];
  guesses: Guess[];
  /** Pandering calls per song in finished rounds. */
  pandering: PanderingCalls;
  suggestions: CategorySuggestion[];
  /** Players you blocked. Their names and avatars are already hidden in members. */
  blockedIds: Set<string>;
  /** Friends watching the league. They never count as players. */
  spectators: Profile[];
  /** You're watching this league, not playing in it. */
  spectating: boolean;
};

export async function loadGroupDetails(groupId: string, userId?: string): Promise<GroupDetails> {
  const fetchRounds = () =>
    supabase
      .from('rounds')
      .select('*')
      .eq('group_id', groupId)
      .order('round_number')
      .then(check<Round[]>)
      .then((rows) => rows.map(withRoundDefaults));
  const fetchGroup = () =>
    supabase.from('groups').select('*').eq('id', groupId).single().then(check<Group>).then(withGroupDefaults);
  const [groupAsLoaded, memberRows, roundsAsLoaded, suggestions, blockedIds, spectatorRows] = await Promise.all([
    fetchGroup(),
    supabase
      .from('group_members')
      .select(`profiles (${PROFILE_FIELDS})`)
      .eq('group_id', groupId)
      .order('joined_at')
      .then(check<{ profiles: Profile | null }[]>),
    fetchRounds(),
    supabase
      .from('category_suggestions')
      .select('*')
      .eq('group_id', groupId)
      .order('created_at')
      .then(check<CategorySuggestion[]>),
    loadBlockedIds(),
    loadSpectators(groupId),
  ]);
  const members = profilesOf(memberRows);
  const spectators = profilesOf(spectatorRows);
  const spectating = !!userId && !members.some((m) => m.id === userId) && spectators.some((s) => s.id === userId);

  // Time is up: move rounds on now rather than waiting for the scheduled job.
  let rounds = roundsAsLoaded;
  const now = new Date();
  let group = groupAsLoaded;
  if (
    // Only players can move rounds on; spectators wait for the scheduled job.
    !spectating &&
    (rounds.some((r) => isPastDeadline(r, now)) || isCategoryPickOver(group, now)) &&
    (await closeExpiredRounds(groupId))
  ) {
    [rounds, group] = await Promise.all([fetchRounds(), fetchGroup()]);
  }

  const finishedRoundIds = rounds.filter((r) => r.status === 'finished').map((r) => r.id);
  const [submissions, rankings, guesses, pandering] = finishedRoundIds.length
    ? await Promise.all([
        supabase.from('submissions').select('*').in('round_id', finishedRoundIds).then(check<Submission[]>),
        supabase.from('rankings').select('*').in('round_id', finishedRoundIds).then(check<Ranking[]>),
        group.guessing_enabled
          ? supabase.from('guesses').select('*').in('round_id', finishedRoundIds).then(check<Guess[]>)
          : Promise.resolve([]),
        loadPanderingCalls(finishedRoundIds),
      ])
    : [[], [], [], new Map<string, number>()];

  return {
    group,
    members: maskBlocked(members, blockedIds),
    rounds,
    submissions,
    rankings,
    guesses,
    pandering,
    suggestions: withoutBlocked(suggestions, blockedIds),
    blockedIds,
    spectators: maskBlocked(spectators, blockedIds),
    spectating,
  };
}

/**
 * Who's watching a league. Best effort: before the spectators migration runs
 * there's no such list, so it comes back empty.
 */
export async function loadSpectators(groupId: string): Promise<{ profiles: Profile | null }[]> {
  const { data, error } = await supabase
    .from('group_spectators')
    .select(`profiles (${PROFILE_FIELDS})`)
    .eq('group_id', groupId)
    .order('joined_at');
  if (error) return [];
  return (data ?? []) as unknown as { profiles: Profile | null }[];
}

/**
 * Fill in list columns that an older database doesn't have yet (a migration that
 * hasn't been run), so a screen shows the league instead of crashing on undefined.
 */
export function withGroupDefaults(group: Group): Group {
  return {
    ...group,
    banned_artists: group.banned_artists ?? [],
    winner_picks_category: group.winner_picks_category ?? false,
    one_song_per_artist: group.one_song_per_artist ?? false,
    pandering_calls: group.pandering_calls ?? null,
    category_choosers: group.category_choosers ?? [],
    category_choose_by: group.category_choose_by ?? null,
  };
}

export function withRoundDefaults(round: Round): Round {
  return { ...round, banned_artists: round.banned_artists ?? [] };
}

/**
 * Ask the database to move on rounds whose time is up. Best effort: if it fails
 * (say a hand-run update is missing) the screen still opens with the rounds as
 * they are, and the scheduled job tries again within five minutes.
 * Returns whether anything may have changed.
 */
export async function closeExpiredRounds(groupId: string): Promise<boolean> {
  const { error } = await supabase.rpc('close_expired_rounds', { gid: groupId });
  if (error) {
    logError(new Error(`close_expired_rounds: ${error.message}`), 'closeExpiredRounds');
    return false;
  }
  return true;
}

/** The players from a group_members query, skipping any whose profile didn't come back. */
export function profilesOf<T extends { profiles: Profile | null }>(rows: T[]): Profile[] {
  return rows.map((m) => m.profiles).filter((p): p is Profile => !!p && typeof p.id === 'string');
}

export function nameOf(members: Profile[], userId: string): string {
  return members.find((m) => m.id === userId)?.display_name || 'Someone';
}

/**
 * How many players called each song pandering, for finished rounds. Never who.
 * Best effort: before the pandering migration runs this is empty, so scores
 * show without halving rather than the screen failing.
 */
export async function loadPanderingCalls(roundIds: string[]): Promise<PanderingCalls> {
  if (roundIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc('pandering_tallies', { rids: roundIds });
  if (error || !Array.isArray(data)) return new Map();
  return new Map((data as { submission_id: string; calls: number }[]).map((t) => [t.submission_id, t.calls]));
}
