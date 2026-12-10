import { useEffect, useState } from 'react';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useNow } from '@/hooks/use-now';
import { showAlert } from '@/lib/alert';
import { formatTimeLeft, nextNudgeAt } from '@/lib/deadlines';
import { alertOnError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Round } from '@/lib/types';

/** The old fixed limit, used until the host's setting has loaded. */
const DEFAULT_COOLDOWN_MINUTES = 60;

/**
 * Send a push notification to everyone who hasn't picked or ranked yet, as often as the host allows.
 * Only players who've done their own part can nudge: pass `lockedReason` to show why this one can't.
 */
export function NudgeButton({
  round,
  onChanged,
  lockedReason,
}: {
  round: Round;
  onChanged: () => void;
  lockedReason?: string | null;
}) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState<number | null>(DEFAULT_COOLDOWN_MINUTES);

  // The wait depends on how many are left (the host can speed nudges up near the end),
  // so ask again whenever the round reloads.
  useEffect(() => {
    let live = true;
    supabase
      .rpc('round_nudge_status', { rid: round.id })
      .single<{ players_left: number; cooldown_minutes: number | null }>()
      .then(({ data, error }) => {
        if (!live) return;
        if (data) setCooldown(data.cooldown_minutes);
        else if (error) fallBackToLeagueLimit();
      });
    function fallBackToLeagueLimit() {
      // Before the faster-nudges update reaches the database.
      supabase
        .from('groups')
        .select('nudge_cooldown_minutes')
        .eq('id', round.group_id)
        .single()
        .then(({ data }) => {
          if (live && data) setCooldown(data.nudge_cooldown_minutes);
        });
    }
    return () => {
      live = false;
    };
  }, [round]);

  const nextNudge = nextNudgeAt(round.last_nudged_at, cooldown);
  if (!nextNudge) return null;
  const waiting = nextNudge.getTime() > now.getTime();

  if (lockedReason) {
    return (
      <>
        <Button title="Nudge the others" variant="secondary" onPress={() => {}} disabled />
        <ThemedText type="small" themeColor="textSecondary">
          {lockedReason}
        </ThemedText>
      </>
    );
  }

  async function nudge() {
    setBusy(true);
    const { data, error } = await supabase.rpc('nudge_round', { rid: round.id });
    setBusy(false);
    if (alertOnError('Could not nudge', error)) return;
    showAlert('Nudged', `${data} ${data === 1 ? 'player' : 'players'} got a reminder.`);
    onChanged();
  }

  return (
    <Button
      title={waiting ? `Nudge again in ${formatTimeLeft(nextNudge.getTime() - now.getTime())}` : 'Nudge the others'}
      variant="secondary"
      onPress={nudge}
      loading={busy}
      disabled={waiting}
    />
  );
}
