import { maskBlocked } from '@/lib/blocking';
import { check } from '@/lib/db';
import { loadPanderingCalls, profilesOf } from '@/lib/group-data';
import type { LeagueRecord } from '@/lib/history';
import { loadBlockedIds } from '@/lib/safety';
import { supabase } from '@/lib/supabase';
import { PROFILE_FIELDS } from '@/lib/types';
import type { Group, Guess, Profile, Ranking, Round, Submission } from '@/lib/types';

export type LeagueHistory = {
  /** Newest first. */
  groups: (Group & { rounds: Pick<Round, 'id' | 'status' | 'round_number' | 'category'>[] })[];
  /** One per group, keyed by group id. */
  records: Map<string, LeagueRecord>;
  /** Leagues waiting on you: a round is open and you haven't picked or ranked yet. */
  yourTurn: Set<string>;
  /** You, for the avatar at the top of the league list. */
  me: Profile | null;
  /** Leagues you're watching as a spectator rather than playing in. */
  watching: Set<string>;
};

/** Every league you're in, with the finished rounds' results, for the league list and stats. */
export async function loadLeagueHistory(): Promise<LeagueHistory> {
  const { data: auth } = await supabase.auth.getSession();
  const userId = auth.session?.user.id ?? '';
  const [groups, memberRows, blockedIds] = await Promise.all([
    supabase
      .from('groups')
      .select('*, rounds (id, status, round_number, category)')
      .order('created_at', { ascending: false })
      .then(check<LeagueHistory['groups']>),
    supabase
      .from('group_members')
      .select(`group_id, profiles (${PROFILE_FIELDS})`)
      .then(check<{ group_id: string; profiles: Profile | null }[]>),
    loadBlockedIds(),
  ]);

  const openRounds = groups.flatMap((g) =>
    g.rounds.filter((r) => r.status === 'submitting' || r.status === 'voting').map((r) => ({ ...r, groupId: g.id }))
  );
  const yourTurn = await findYourTurns(openRounds, userId);

  const finishedRoundIds = groups.flatMap((g) => g.rounds.filter((r) => r.status === 'finished').map((r) => r.id));
  const [submissions, rankings, guesses, pandering] = finishedRoundIds.length
    ? await Promise.all([
        supabase.from('submissions').select('*').in('round_id', finishedRoundIds).then(check<Submission[]>),
        supabase.from('rankings').select('*').in('round_id', finishedRoundIds).then(check<Ranking[]>),
        supabase.from('guesses').select('*').in('round_id', finishedRoundIds).then(check<Guess[]>),
        loadPanderingCalls(finishedRoundIds),
      ])
    : [[], [], [], new Map<string, number>()];

  const records = new Map<string, LeagueRecord>();
  for (const group of groups) {
    const roundIds = new Set(group.rounds.map((r) => r.id));
    records.set(group.id, {
      group,
      members: maskBlocked(
        profilesOf(memberRows.filter((m) => m.group_id === group.id)),
        blockedIds
      ),
      rounds: group.rounds,
      submissions: submissions.filter((s) => roundIds.has(s.round_id)),
      rankings: rankings.filter((r) => roundIds.has(r.round_id)),
      // Guesses only count in leagues with guessing on, as on the league screen.
      guesses: group.guessing_enabled ? guesses.filter((g) => roundIds.has(g.round_id)) : [],
      // Keyed by song id, so other leagues' songs in here never match.
      pandering,
    });
  }
  const me = memberRows.find((m) => m.profiles?.id === userId)?.profiles ?? null;
  // You can see a league you're not playing in only because you're watching it.
  const playing = new Set(memberRows.filter((m) => m.profiles?.id === userId).map((m) => m.group_id));
  const watching = new Set(groups.filter((g) => !playing.has(g.id)).map((g) => g.id));
  return { groups, records, yourTurn, me, watching };
}

/** The leagues whose open round still needs your song or your ranking. */
async function findYourTurns(
  openRounds: (Pick<Round, 'id' | 'status'> & { groupId: string })[],
  userId: string
): Promise<Set<string>> {
  const ranking = openRounds.filter((r) => r.status === 'voting').map((r) => r.id);
  // You only see your own songs and rankings in open rounds, so these are yours.
  const [picked, ranked] = await Promise.all([
    openRounds.length
      ? supabase
          .from('submissions')
          .select('round_id')
          .eq('user_id', userId)
          .in('round_id', openRounds.map((r) => r.id))
          .then(check<{ round_id: string }[]>)
      : [],
    ranking.length
      ? supabase
          .from('rankings')
          .select('round_id')
          .eq('voter_id', userId)
          .in('round_id', ranking)
          .then(check<{ round_id: string }[]>)
      : [],
  ]);
  const pickedIds = new Set(picked.map((r) => r.round_id));
  const rankedIds = new Set(ranked.map((r) => r.round_id));
  // Only players who picked a song can rank, so a ranking round you sat out isn't your turn.
  return new Set(
    openRounds
      .filter((r) => (r.status === 'submitting' ? !pickedIds.has(r.id) : pickedIds.has(r.id) && !rankedIds.has(r.id)))
      .map((r) => r.groupId)
  );
}
