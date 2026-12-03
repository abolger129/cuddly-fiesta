import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, playerColor, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Profile } from '@/lib/types';

type GuessChipProps = {
  /** Who you guessed for this song, if anyone. */
  guessed: Profile | undefined;
  color: string | undefined;
  trackName: string;
  onPress: () => void;
};

/** The "Who picked it?" chip on a song you're ranking. Shows your guess once you've made one. */
export function GuessChip({ guessed, color, trackName, onPress }: GuessChipProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={Spacing.two}
      accessibilityRole="button"
      accessibilityLabel={
        guessed ? `You guessed ${guessed.display_name || 'someone'} picked ${trackName}. Change guess` : `Guess who picked ${trackName}`
      }
      style={({ pressed }) => [
        styles.chip,
        guessed
          ? { backgroundColor: theme.accent, borderColor: theme.accent }
          : { borderColor: theme.accent },
        pressed && styles.pressed,
      ]}>
      {guessed ? (
        <Avatar profile={guessed} size={22} color={color} />
      ) : (
        <View style={[styles.unknown, { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.unknownText}>
            ?
          </ThemedText>
        </View>
      )}
      <ThemedText
        type="smallBold"
        numberOfLines={1}
        style={[styles.chipText, { color: guessed ? theme.onAccent : theme.accent }]}>
        {guessed ? guessed.display_name || 'Someone' : 'Who picked it?'}
      </ThemedText>
    </Pressable>
  );
}

type GuessSheetProps = {
  /** The song being guessed, or null when the sheet is closed. */
  song: { id: string; trackName: string } | null;
  players: Profile[];
  /** Every player in the league, for steady avatar colors. */
  allPlayerIds: string[];
  /** Your guesses so far: song id to player id. */
  guesses: Map<string, string>;
  /** Short labels such as A2 for each song, to say where a player is already guessed. */
  songLabels: Map<string, string>;
  onSelect: (songId: string, userId: string | undefined) => void;
  onClose: () => void;
};

/**
 * Slides up from the bottom with everyone's avatar in a grid. Players you've
 * already guessed for another song are faded and say which one; picking them
 * moves the guess here.
 */
export function GuessSheet({ song, players, allPlayerIds, guesses, songLabels, onSelect, onClose }: GuessSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const current = song ? guesses.get(song.id) : undefined;
  // Who's guessed on which other song.
  const usedOn = new Map<string, string>();
  for (const [songId, userId] of guesses) {
    if (songId !== song?.id) usedOn.set(userId, songLabels.get(songId) ?? 'another song');
  }
  // Names still free first, then the ones you've used, each in name order.
  const sorted = [...players].sort(
    (a, b) =>
      Number(usedOn.has(a.id)) - Number(usedOn.has(b.id)) ||
      (a.display_name || '').localeCompare(b.display_name || '')
  );

  function pick(userId: string) {
    if (!song) return;
    onSelect(song.id, userId === current ? undefined : userId);
    onClose();
  }

  return (
    <Modal visible={song !== null} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.background, paddingBottom: Spacing.four + insets.bottom },
          ]}>
          <View style={[styles.grabber, { backgroundColor: theme.backgroundSelected }]} />
          <View style={styles.sheetHeader}>
            <View style={styles.grow}>
              <ThemedText type="subtitle" numberOfLines={2}>
                Who picked {song?.trackName ?? 'it'}?
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {usedOn.size > 0 ? 'Faded names are already a guess on another song. Tap one to move it here.' : 'Tap a name to guess.'}
              </ThemedText>
            </View>
            <Pressable onPress={onClose} hitSlop={Spacing.three} accessibilityRole="button" accessibilityLabel="Close">
              <ThemedText type="smallBold" themeColor="accent">
                Done
              </ThemedText>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.grid}>
            {sorted.map((p) => {
              const selected = p.id === current;
              const used = usedOn.get(p.id);
              return (
                <Pressable
                  key={p.id}
                  onPress={() => pick(p.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${p.display_name || 'Someone'}${used ? `, already guessed for ${used}` : ''}`}
                  style={({ pressed }) => [styles.player, pressed && styles.pressed]}>
                  <View style={[styles.ring, { borderColor: selected ? theme.accent : 'transparent' }, used && !selected && styles.faded]}>
                    <Avatar profile={p} size={52} color={playerColor(p.id, allPlayerIds, 'light')} />
                  </View>
                  <ThemedText
                    type={selected ? 'smallBold' : 'small'}
                    numberOfLines={1}
                    themeColor={selected ? 'accent' : used ? 'textSecondary' : 'text'}
                    style={styles.name}>
                    {p.display_name || 'Someone'}
                  </ThemedText>
                  {used && !selected && (
                    <ThemedText type="mono" themeColor="textSecondary" style={styles.usedOn}>
                      on {used}
                    </ThemedText>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
          {current && song && (
            <Pressable
              onPress={() => {
                onSelect(song.id, undefined);
                onClose();
              }}
              hitSlop={Spacing.two}
              accessibilityRole="button"
              style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                Clear my guess
              </ThemedText>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    maxWidth: 200,
    paddingVertical: Spacing.half,
    paddingLeft: Spacing.half,
    paddingRight: Spacing.three,
    borderWidth: 1,
    borderRadius: 999,
  },
  chipText: {
    flexShrink: 1,
  },
  unknown: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unknownText: {
    lineHeight: 16,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(10, 10, 14, 0.45)',
  },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    maxHeight: '80%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.three,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    marginBottom: Spacing.three,
  },
  grow: {
    flex: 1,
    gap: Spacing.one,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: Spacing.three,
  },
  player: {
    width: '25%',
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
  },
  ring: {
    padding: 3,
    borderWidth: 3,
    borderRadius: 999,
  },
  faded: {
    opacity: 0.35,
  },
  name: {
    marginTop: Spacing.one,
    textAlign: 'center',
  },
  usedOn: {
    fontSize: 11,
    lineHeight: 14,
  },
  clear: {
    alignSelf: 'center',
    marginTop: Spacing.three,
    paddingVertical: Spacing.one,
  },
  pressed: {
    opacity: 0.6,
  },
});
