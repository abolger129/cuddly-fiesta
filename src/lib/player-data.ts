import { maskBlocked } from '@/lib/blocking';
import { allRowsFor } from '@/lib/all-rows';
import { check } from '@/lib/db';
import { fanLinks, fansOf, mergeLinks, type Fans } from '@/lib/fans';
import { pastPicks, type PickLeague, type PickRound, type PlayerPicks } from '@/lib/player-picks';
import { loadBlockedIds } from '@/lib/safety';
import { supabase } from '@/lib/supabase';
import { PROFILE_FIELDS } from '@/lib/types';
import type { Profile } from '@/lib/types';

export type PlayerDetails = PlayerPicks & {
  profile: Profile;
  blocked: boolean;
  /** Biggest fan, nemesis and who they're the biggest fan of, across the leagues you share. */
  fans: Fans;
  /** Names of everyone who appears in fans, with blocked players hidden. */
  fanProfiles: Profile[];
};

/**
 * A player's profile and every song they picked in finished rounds of leagues
 * you share with them. The database already hides other leagues and rounds
 * still being picked or ranked; pastPicks drops open rounds again to be safe.
 */
export async function loadPlayer(playerId: string): Promise<PlayerDetails> {
  const [profileRow, mine, blockedIds] = await Promise.all([
    supabase.from('profiles').select(PROFILE_FIELDS).eq('id', playerId).maybeSingle().then(check<Profile | null>),
    supabase
      .from('submissions')
      // Named foreign key: pandering_calls also links submissions to rounds, which makes a plain embed ambiguous.
      .select('round_id, rounds!submissions_round_id_fkey!inner (id, group_id, round_number, category, status)')
      .eq('user_id', playerId)
      .eq('rounds.status', 'finished')
      .then(check<{ round_id: string; rounds: PickRound }[]>),
    loadBlockedIds(),
  ]);

  const rounds = mine.map((m) => m.rounds);
  const roundIds = [...new Set(rounds.map((r) => r.id))];
  const groupIds = [...new Set(rounds.map((r) => r.group_id))];
  const [leagues, submissions, rankings] = roundIds.length
    ? await Promise.all([
        supabase.from('groups').select('*').in('id', groupIds).then(check<PickLeague[]>),
        allRowsFor.submissions(roundIds),
        allRowsFor.rankings(roundIds),
      ])
    : [[], [], []];

  const blocked = blockedIds.has(playerId);
  const profile = maskBlocked([profileRow ?? { id: playerId, display_name: '' }], blockedIds)[0];
  const fans = fansOf(
    mergeLinks(
      leagues.map((league) => {
        const ids = new Set(rounds.filter((r) => r.group_id === league.id).map((r) => r.id));
        return fanLinks(
          rankings.filter((r) => ids.has(r.round_id)),
          submissions.filter((s) => ids.has(s.round_id)),
          league
        );
      })
    ),
    playerId
  );
  const fanIds = [fans.biggestFan, fans.biggestFanOf, fans.nemesis].flatMap((f) => (f ? [f.userId] : []));
  const fanRows = fanIds.length
    ? await supabase.from('profiles').select(PROFILE_FIELDS).in('id', fanIds).then(check<Profile[]>)
    : [];
  const fanProfiles = maskBlocked(fanRows, blockedIds);
  return { ...pastPicks(playerId, leagues, rounds, submissions, rankings), profile, blocked, fans, fanProfiles };
}
