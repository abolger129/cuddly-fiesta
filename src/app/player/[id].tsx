import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Screen } from '@/components/screen';
import { SectionLabel } from '@/components/section-label';
import { SongRow, TrackNumber } from '@/components/song-row';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useLoader } from '@/hooks/use-loader';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { loadPlayer } from '@/lib/player-data';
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
