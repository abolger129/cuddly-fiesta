import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { SectionLabel } from '@/components/section-label';
import { SongRow, TrackNumber } from '@/components/song-row';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useLoader } from '@/hooks/use-loader';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { nameOf } from '@/lib/group-data';
import { loadPlayer, type PlayerDetails } from '@/lib/player-data';
import { ordinal, type PastPick } from '@/lib/player-picks';

/** A player's profile: every song they picked in finished rounds of leagues you share. */
export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const load = useCallback(() => loadPlayer(id), [id]);
  const { data, error, loading, reload } = useLoader(load);
  const isYou = id === session?.user.id;
  const name = data?.profile.display_name || 'Someone';

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Stack.Screen options={{ title: data ? (isYou ? 'You' : name) : '' }} />
      {error && <ThemedText>{error}</ThemedText>}
      {data && (
        <>
          <View style={styles.header}>
            <Avatar profile={data.profile} size={72} />
            <View style={styles.grow}>
              <ThemedText type="subtitle">{name}</ThemedText>
              <View style={styles.numbers}>
                <Stat label="Songs" value={data.songs} />
                <Stat label="Points" value={data.points} />
                <Stat label="Round wins" value={data.roundWins} />
              </View>
            </View>
          </View>

          <FansCard data={data} isYou={isYou} name={name} />

          {data.leagues.length === 0 && (
            <ThemedText type="small" themeColor="textSecondary">
              {isYou ? 'Your' : `${name}'s`} songs show up here once a round you&apos;re both in is finished.
            </ThemedText>
          )}

          {data.leagues.map(({ league, picks }) => (
            <View key={league.id}>
              <SectionLabel>{league.name}</SectionLabel>
              {picks.map((pick) => (
                <PickRow key={pick.submission.id} pick={pick} />
              ))}
            </View>
          ))}

          {data.leagues.length > 0 && (
            <ThemedText type="small" themeColor="textSecondary">
              Only leagues you&apos;re both in, and only rounds that are finished.
            </ThemedText>
          )}
        </>
      )}
    </Screen>
  );
}

function FansCard({ data, isYou, name }: { data: PlayerDetails; isYou: boolean; name: string }) {
  const { biggestFan, biggestFanOf, nemesis } = data.fans;
  const who = (userId: string) => nameOf(data.fanProfiles, userId);
  const their = isYou ? 'your' : `${name}'s`;
  const rows = [
    biggestFan && {
      title: 'Biggest fan',
      detail: `${who(biggestFan.userId)}, who gave ${their} songs ${biggestFan.points} pts`,
    },
    biggestFanOf && {
      title: isYou ? 'You were the biggest fan of' : 'Biggest fan of',
      detail: `${who(biggestFanOf.userId)}, whose songs ${isYou ? 'you' : name} gave ${biggestFanOf.points} pts`,
    },
    nemesis && {
      title: 'Nemesis',
      detail: `${who(nemesis.userId)}, who gave ${their} songs only ${nemesis.points} pts`,
    },
  ].filter((r) => !!r);
  if (rows.length === 0) return null;
  return (
    <View>
      <SectionLabel>Fans</SectionLabel>
      <Card>
        {rows.map((r) => (
          <View key={r.title} style={styles.fan}>
            <ThemedText type="label" themeColor="textSecondary">
              {r.title}
            </ThemedText>
            <ThemedText type="small">{r.detail}</ThemedText>
          </View>
        ))}
      </Card>
    </View>
  );
}

function PickRow({ pick }: { pick: PastPick }) {
  const theme = useTheme();
  const { submission, round, points, place, songsInRound } = pick;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${submission.track_name} by ${submission.artist_name}, round ${round.round_number}, ${points} points`}
      onPress={() => router.push(`/round/${round.id}`)}
      style={({ pressed }) => [styles.pick, { borderBottomColor: theme.rule }, pressed && styles.pressed]}>
      <SongRow
        trackName={submission.track_name}
        artistName={submission.artist_name}
        albumArtUrl={submission.album_art_url}
        artSize={44}
        leading={<TrackNumber label={`R${round.round_number}`} />}
        credit={
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {round.category}
          </ThemedText>
        }
        trailing={
          <View style={styles.score}>
            <ThemedText type="mono">{points} pts</ThemedText>
            <ThemedText type="label" themeColor="textSecondary">
              {ordinal(place)} of {songsInRound}
            </ThemedText>
          </View>
        }
      />
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="mono">{value}</ThemedText>
      <ThemedText type="label" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
  },
  numbers: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  stat: {
    flex: 1,
  },
  fan: {
    gap: Spacing.half,
    paddingVertical: Spacing.one,
  },
  pick: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.one,
  },
  score: {
    alignItems: 'flex-end',
  },
  pressed: {
    opacity: 0.6,
  },
});
