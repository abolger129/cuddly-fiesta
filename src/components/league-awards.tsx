import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { fanLinks, fansOf } from '@/lib/fans';
import { nameOf } from '@/lib/group-data';
import { leagueAwards, type LeagueRecord } from '@/lib/history';
import { supabase } from '@/lib/supabase';

type Award = { title: string; detail: string };

const pts = (n: number) => `${n} ${Math.abs(n) === 1 ? 'pt' : 'pts'}`;
const percent = (x: number) => `${Math.round(x * 100)}%`;

/** End-of-league awards, shown once every round is finished. */
export function LeagueAwards({ league, myId }: { league: LeagueRecord; myId?: string }) {
  const chiefNagger = useChiefNagger(league.group.id);
  const a = leagueAwards(league);
  const who = (userId: string) => nameOf(league.members, userId);

  const awards: (Award | null)[] = [
    a.bestSong && {
      title: 'Song of the league',
      detail: `${a.bestSong.submission.track_name} by ${a.bestSong.submission.artist_name}, picked by ${who(a.bestSong.submission.user_id)} (${pts(a.bestSong.points)})`,
    },
    a.mostControversial && {
      title: 'Most controversial',
      detail: `${a.mostControversial.track_name} by ${a.mostControversial.artist_name}, picked by ${who(a.mostControversial.user_id)}. Some loved it, some really didn't.`,
    },
    a.rollercoaster && {
      title: 'Rollercoaster',
      detail: `${who(a.rollercoaster.userId)}, whose songs swung ${pts(Math.round(a.rollercoaster.averageSwing))} a round on average, from ${a.rollercoaster.low} up to ${a.rollercoaster.high}`,
    },
    a.tastemaker && {
      title: 'Tastemaker',
      detail: `${who(a.tastemaker.userId)}, whose rankings matched everyone else's best (${percent(a.tastemaker.agreement)})`,
    },
    a.contrarian && {
      title: 'Contrarian',
      detail: `${who(a.contrarian.userId)}, whose rankings went against the crowd most (${percent(a.contrarian.agreement)})`,
    },
    a.bestGuesser && {
      title: 'Best guesser',
      detail: `${who(a.bestGuesser.userId)}, with ${a.bestGuesser.correct} right ${a.bestGuesser.correct === 1 ? 'guess' : 'guesses'}`,
    },
    a.openBook && {
      title: 'Open book',
      detail: `${who(a.openBook.userId)}, whose songs were guessed right ${a.openBook.correct} of ${a.openBook.guesses} times`,
    },
    a.undercover && {
      title: 'Undercover',
      detail: `${who(a.undercover.userId)}, whose songs were guessed right only ${a.undercover.correct} of ${a.undercover.guesses} times`,
    },
    a.tasteTwins && {
      title: 'Taste twins',
      detail: `${who(a.tasteTwins.userIds[0])} and ${who(a.tasteTwins.userIds[1])}, whose rankings agreed ${percent(a.tasteTwins.agreement)} of the way`,
    },
    a.oppositeEars && {
      title: 'Opposite ears',
      detail: `${who(a.oppositeEars.userIds[0])} and ${who(a.oppositeEars.userIds[1])}, whose rankings agreed only ${percent(a.oppositeEars.agreement)} of the way`,
    },
    a.unrequitedLove && {
      title: 'Unrequited love',
      detail: `${who(a.unrequitedLove.fromId)} gave ${who(a.unrequitedLove.toId)}'s songs ${pts(a.unrequitedLove.given)}, and got ${pts(a.unrequitedLove.gotBack)} back`,
    },
    chiefNagger && {
      title: 'Chief nagger',
      detail: `${who(chiefNagger.userId)}, with ${chiefNagger.nudges} ${chiefNagger.nudges === 1 ? 'nudge' : 'nudges'} sent`,
    },
  ];
  const shown = awards.filter((x): x is Award => !!x);

  const isPlayer = !!myId && league.members.some((m) => m.id === myId);
  const fans = isPlayer ? fansOf(fanLinks(league.rankings, league.submissions, league.group), myId) : null;
  const fanRows: (Award | null)[] = fans
    ? [
        fans.biggestFan && {
          title: 'Your biggest fan',
          detail: `${who(fans.biggestFan.userId)}, who gave your songs ${pts(fans.biggestFan.points)}`,
        },
        fans.biggestFanOf && {
          title: 'You were the biggest fan of',
          detail: `${who(fans.biggestFanOf.userId)}, whose songs you gave ${pts(fans.biggestFanOf.points)}`,
        },
        fans.nemesis && {
          title: 'Your nemesis',
          detail: `${who(fans.nemesis.userId)}, who gave your songs only ${pts(fans.nemesis.points)}`,
        },
      ]
    : [];
  const shownFans = fanRows.filter((x): x is Award => !!x);

  if (shown.length === 0 && shownFans.length === 0) return null;
  return (
    <>
      {shownFans.length > 0 && <AwardList awards={shownFans} />}
      {shown.length > 0 && <AwardList awards={shown} />}
    </>
  );
}

function AwardList({ awards }: { awards: Award[] }) {
  return (
    <Card>
      {awards.map((a) => (
        <View key={a.title} style={styles.award}>
          <ThemedText type="label" themeColor="textSecondary">
            {a.title}
          </ThemedText>
          <ThemedText type="small">{a.detail}</ThemedText>
        </View>
      ))}
    </Card>
  );
}

/** Whoever sent the most nudges. Null until it loads, or if the database can't say yet. */
function useChiefNagger(groupId: string) {
  const [top, setTop] = useState<{ userId: string; nudges: number } | null>(null);
  useEffect(() => {
    let live = true;
    supabase.rpc('league_nudge_counts', { gid: groupId }).then(({ data, error }) => {
      if (!live || error || !Array.isArray(data)) return;
      const rows = (data as { sender_id: string; nudges: number }[]).sort((x, y) => y.nudges - x.nudges);
      // A tie at the top has no chief.
      if (rows[0] && rows[0].nudges > 0 && rows[0].nudges !== rows[1]?.nudges) {
        setTop({ userId: rows[0].sender_id, nudges: rows[0].nudges });
      }
    });
    return () => {
      live = false;
    };
  }, [groupId]);
  return top;
}

const styles = StyleSheet.create({
  award: {
    gap: Spacing.half,
    paddingVertical: Spacing.one,
  },
});
