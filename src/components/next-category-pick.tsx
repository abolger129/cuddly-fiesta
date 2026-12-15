import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { DESCRIPTION_PLACEHOLDER, MAX_DESCRIPTION_LENGTH } from '@/components/category-description';
import { CategoryRoulette } from '@/components/category-roulette';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useNow } from '@/hooks/use-now';
import { formatTimeLeft } from '@/lib/deadlines';
import { alertOnError } from '@/lib/errors';
import { nameOf, type GroupDetails } from '@/lib/group-data';
import { supabase } from '@/lib/supabase';

type Props = { details: GroupDetails; userId: string | undefined; onChanged: () => void };

/**
 * While a round winner picks the next round's category: the winner gets a box
 * to write it (or keep the planned one), everyone else sees who they're
 * waiting on and for how long.
 */
export function NextCategoryPick({ details, userId, onChanged }: Props) {
  const { group, rounds, members } = details;
  const now = useNow();
  const [text, setText] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const nextRound = rounds.find((r) => r.status === 'upcoming');
  const lastFinished = rounds.filter((r) => r.status === 'finished').at(-1);
  if (!group.category_choose_by || group.category_choosers.length === 0 || !nextRound) return null;

  const deadline = new Date(group.category_choose_by);
  const timeLeft = deadline > now ? formatTimeLeft(deadline.getTime() - now.getTime()) : null;
  const isHost = group.created_by === userId;
  const tied = group.category_choosers.length > 1;
  const winners = group.category_choosers.map((id) => (id === userId ? 'you' : nameOf(members, id)));

  async function choose(category: string | null) {
    setSaving(true);
    const { error } = await supabase.rpc('choose_next_category', {
      gid: group.id,
      chosen: category,
      chosen_description: category ? description.trim() || null : null,
    });
    setSaving(false);
    if (!alertOnError('Could not pick the category', error)) onChanged();
  }

  if (userId && group.category_choosers.includes(userId)) {
    return (
      <Card>
        <ThemedText type="label" themeColor="accent">
          {lastFinished ? `You won round ${lastFinished.round_number}` : 'You won the last round'}
          {tied ? ' (tied)' : ''}
        </ThemedText>
        <ThemedText type="subtitle">Pick the category for round {nextRound.round_number}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {tied ? `It's a tie with ${otherNames(winners)}, so whoever picks first decides. ` : ''}
          The round opens as soon as you pick.
          {timeLeft ? ` If nobody picks in the next ${timeLeft}, it opens with "${nextRound.category}".` : ''}
        </ThemedText>
        <TextField
          value={text}
          onChangeText={setText}
          placeholder="Songs about…"
          maxLength={120}
          accessibilityLabel={`Category for round ${nextRound.round_number}`}
        />
        <TextField
          value={description}
          onChangeText={setDescription}
          placeholder={DESCRIPTION_PLACEHOLDER}
          maxLength={MAX_DESCRIPTION_LENGTH}
          multiline
          style={styles.description}
          accessibilityLabel={`Description for round ${nextRound.round_number}`}
        />
        <CategoryRoulette taken={rounds.map((r) => r.category)} onPick={setText} />
        <Button title="Open the round with this category" onPress={() => choose(text)} disabled={!text.trim()} loading={saving} />
        <Button
          title={`Keep "${nextRound.category}"`}
          variant="secondary"
          onPress={() => choose(null)}
          disabled={saving}
        />
      </Card>
    );
  }

  return (
    <Card>
      <ThemedText type="label" themeColor="textSecondary">
        Round {nextRound.round_number}
      </ThemedText>
      <ThemedText type="small">
        Waiting for {joinNames(winners)}, {tied ? 'who tied to win' : 'who won'}
        {lastFinished ? ` round ${lastFinished.round_number}` : ' the last round'}, to pick the next category.
        {timeLeft ? ` They have ${timeLeft} left.` : ''}
      </ThemedText>
      {isHost && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          {`To skip the wait, start the round now with "${nextRound.category}".`}
        </ThemedText>
      )}
    </Card>
  );
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? 'the winner';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function otherNames(names: string[]): string {
  return joinNames(names.filter((n) => n !== 'you'));
}

const styles = StyleSheet.create({
  hint: {
    paddingTop: Spacing.half,
  },
  description: {
    minHeight: 72,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    textAlignVertical: 'top',
  },
});
