/**
 * Saves your voting draft to your account (the vote_drafts table), so it
 * survives a reinstall, another phone or the web app. Only you can read it,
 * and locking in deletes it. See vote-draft.ts for the copy kept on the phone.
 */
import { supabase } from '@/lib/supabase';
import { isVotingDraft, type DraftCopy, type VotingDraft } from '@/lib/vote-draft';

/** Your draft for a round from your account, or null if there isn't one (or it can't be loaded). */
export async function loadServerVotingDraft(roundId: string, userId: string): Promise<DraftCopy | null> {
  const { data, error } = await supabase
    .from('vote_drafts')
    .select('draft, saved_at')
    .eq('round_id', roundId)
    .eq('voter_id', userId)
    .maybeSingle();
  // Best effort: before the migration runs, or offline, the phone's copy is used.
  if (error || !data || !isVotingDraft(data.draft)) return null;
  const savedAt = Date.parse(data.saved_at as string);
  return Number.isNaN(savedAt) ? null : { draft: data.draft, savedAt };
}

/** Save your draft to your account. Returns the server's saved_at (ms), or an error message. */
export async function saveServerVotingDraft(
  roundId: string,
  draft: VotingDraft
): Promise<{ savedAt: number } | { error: string }> {
  const { data, error } = await supabase.rpc('save_vote_draft', { rid: roundId, body: draft });
  if (error) return { error: error.message };
  const savedAt = Date.parse(data as string);
  return { savedAt: Number.isNaN(savedAt) ? Date.now() : savedAt };
}
