import { fetchAll } from '@/lib/paging';
import { supabase } from '@/lib/supabase';
import type { Guess, Ranking, Submission } from '@/lib/types';

/**
 * Every submission, ranking and guess for these rounds, paged past Supabase's
 * 1,000-row cap. Ordered by each table's key so pages never overlap or skip.
 */
export const allRowsFor = {
  submissions: (roundIds: string[]) =>
    fetchAll<Submission>((from, to) =>
      supabase.from('submissions').select('*').in('round_id', roundIds).order('id').range(from, to)
    ),
  rankings: (roundIds: string[]) =>
    fetchAll<Ranking>((from, to) =>
      supabase
        .from('rankings')
        .select('*')
        .in('round_id', roundIds)
        .order('round_id')
        .order('voter_id')
        .order('submission_id')
        .range(from, to)
    ),
  guesses: (roundIds: string[]) =>
    fetchAll<Guess>((from, to) =>
      supabase
        .from('guesses')
        .select('*')
        .in('round_id', roundIds)
        .order('round_id')
        .order('guesser_id')
        .order('submission_id')
        .range(from, to)
    ),
};
