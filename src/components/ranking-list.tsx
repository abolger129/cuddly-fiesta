import { useState, type ReactElement } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import ReorderableList, {
  reorderItems,
  useIsActive,
  useReorderableDrag,
  type ReorderableListReorderEvent,
} from 'react-native-reorderable-list';

import { GuessChip } from '@/components/guess-picker';
import { SongRow, TrackNumber } from '@/components/song-row';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { YoutubeTag } from '@/components/youtube-tag';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { songUrl } from '@/lib/song-links';
import { trackLabel } from '@/lib/track-labels';
import type { RoundSong } from '@/lib/types';

export const MAX_COMMENT_LENGTH = 280;

type RankingListProps = {
  songs: RoundSong[];
  onChange: (songs: RoundSong[]) => void;
  /** Points a song in this position (1 = top) would get under the league's rules. */
  pointsFor: (position: number) => number;
  /** Your comment on each song, by song id. */
  comments: Record<string, string>;
  onCommentChange: (songId: string, comment: string) => void;
  /** When guessing is on: who you guessed for a song, and what to do when its chip is tapped. */
  guessing?: {
    guessFor: (songId: string) => string | undefined;
    onGuessPress: (song: RoundSong) => void;
  };
  header?: ReactElement;
  footer?: ReactElement;
};

/** Drag songs up and down to rank them. The top song is your favourite. */
export function RankingList({
  songs,
  onChange,
  pointsFor,
  comments,
  onCommentChange,
  guessing,
  header,
  footer,
}: RankingListProps) {
  function handleReorder({ from, to }: ReorderableListReorderEvent) {
    onChange(reorderItems(songs, from, to));
  }

  return (
    <ReorderableList
      data={songs}
      keyExtractor={(song) => song.id}
      onReorder={handleReorder}
      shouldUpdateActiveItem
      renderItem={({ item, index }) => (
        <RankingRow
          song={item}
          position={index + 1}
          total={songs.length}
          points={pointsFor(index + 1)}
          comment={comments[item.id] ?? ''}
          onCommentChange={(comment) => onCommentChange(item.id, comment)}
          guess={guessing ? guessing.guessFor(item.id) : undefined}
          onGuessPress={guessing ? () => guessing.onGuessPress(item) : undefined}
        />
      )}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      // Keep the comment box you're typing in above the keyboard.
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      style={styles.list}
    />
  );
}

type RankingRowProps = {
  song: RoundSong;
  position: number;
  total: number;
  points: number;
  comment: string;
  onCommentChange: (comment: string) => void;
  /** First name of who you guessed. */
  guess: string | undefined;
  /** Set when guessing is on. */
  onGuessPress: (() => void) | undefined;
};

function RankingRow({ song, position, total, points, comment, onCommentChange, guess, onGuessPress }: RankingRowProps) {
  const drag = useReorderableDrag();
  const isActive = useIsActive();
  const theme = useTheme();
  // With a keyboard on the web, every comment box is open so you can Tab from one song to the next.
  const [commenting, setCommenting] = useState(Platform.OS === 'web' || comment !== '');
  const url = songUrl(song);

  return (
    <Pressable
      // Only the grip handle drags. The rest of the row scrolls the list, opens the song, or
      // takes a comment, so scrolling or typing never reorders songs by accident.
      onPress={url ? (e) => !isInTextBox(e) && Linking.openURL(url) : undefined}
      // Skipped by Tab on the web, so Tab goes straight from one comment box to the next.
      tabIndex={Platform.OS === 'web' ? -1 : undefined}>
      <ThemedView
        type={isActive ? 'backgroundElement' : 'background'}
        style={[styles.row, { borderBottomColor: isActive ? 'transparent' : theme.rule }, isActive && styles.lifted]}>
        <SongRow
          trackName={song.track_name}
          artistName={song.artist_name}
          albumArtUrl={song.album_art_url}
          leading={<TrackNumber label={trackLabel(position - 1, total)} />}
          credit={song.youtube_url ? <YoutubeTag /> : undefined}
          trailing={
            <View style={styles.trailing}>
              <ThemedText type="mono" themeColor={points < 0 ? 'danger' : 'textSecondary'}>
                {formatPoints(points)}
              </ThemedText>
              <DragHandle onDrag={drag} trackName={song.track_name} active={isActive} />
            </View>
          }
        />
        {(!commenting || onGuessPress) && (
          <View style={styles.actions}>
            {!commenting && (
              <Pressable
                onPress={() => setCommenting(true)}
                hitSlop={Spacing.two}
                accessibilityRole="button"
                accessibilityLabel={`Add a comment on ${song.track_name}`}
                style={({ pressed }) => [styles.addComment, { borderColor: theme.accent }, pressed && styles.pressed]}>
                <ThemedText type="smallBold" themeColor="accent">
                  💬 Comment
                </ThemedText>
              </Pressable>
            )}
            {onGuessPress && (
              <GuessChip guessed={guess} trackName={song.track_name} onPress={onGuessPress} />
            )}
          </View>
        )}
        {commenting && (
          <TextField
            value={comment}
            onChangeText={onCommentChange}
            placeholder="Say something about this song"
            maxLength={MAX_COMMENT_LENGTH}
            multiline
            autoFocus={Platform.OS !== 'web' && comment === ''}
            onBlur={() => setCommenting(Platform.OS === 'web' || comment.trim() !== '')}
            style={[styles.comment, { backgroundColor: theme.backgroundElement }]}
            accessibilityLabel={`Comment on ${song.track_name}`}
          />
        )}
      </ThemedView>
    </Pressable>
  );
}

/**
 * The only place a song can be dragged from: a small grip pad with six dots at the end of the
 * row. It starts dragging as soon as it's touched, and turns brand blue while you drag.
 */
function DragHandle({ onDrag, trackName, active }: { onDrag: () => void; trackName: string; active: boolean }) {
  const theme = useTheme();
  const dotColor = active ? theme.background : theme.textSecondary;
  return (
    <Pressable
      onPressIn={onDrag}
      hitSlop={{ top: Spacing.one, bottom: Spacing.one, left: Spacing.one, right: Spacing.one }}
      tabIndex={Platform.OS === 'web' ? -1 : undefined}
      accessibilityRole="adjustable"
      accessibilityLabel={`Drag handle for ${trackName}`}
      accessibilityHint="Touch and drag up or down to change its rank"
      style={[
        styles.handle,
        { backgroundColor: active ? theme.accent : theme.backgroundElement, borderColor: active ? theme.accent : theme.rule },
        Platform.OS === 'web' && styles.handleWeb,
      ]}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.gripRow}>
          <View style={[styles.gripDot, { backgroundColor: dotColor }]} />
          <View style={[styles.gripDot, { backgroundColor: dotColor }]} />
        </View>
      ))}
    </Pressable>
  );
}

/** On the web, a click in the comment box also reaches the row around it. */
function isInTextBox(e: GestureResponderEvent): boolean {
  const target = e.target as unknown as { tagName?: string } | null;
  return Platform.OS === 'web' && target?.tagName === 'TEXTAREA';
}

function formatPoints(points: number): string {
  if (points < 0) return `−${-points} pt`;
  return `${points} ${points === 1 ? 'pt' : 'pts'}`;
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  // Rows sit flush like a tracklist, split by hairline rules, so drag positions line up.
  row: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.one,
    gap: Spacing.two,
  },
  lifted: {
    transform: [{ scale: 1.02 }],
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  comment: {
    paddingVertical: Spacing.two,
    fontSize: 16,
    lineHeight: 22,
  },
  // Lines up with the song title, past the track number.
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
    marginLeft: 24 + Spacing.three,
  },
  addComment: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: 999,
  },
  pressed: {
    opacity: 0.6,
  },
  handle: {
    width: 32,
    height: 44,
    borderRadius: Spacing.two,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  handleWeb: {
    // A grab cursor tells mouse users this is the bit to drag.
    cursor: 'grab',
  } as object,
  gripRow: {
    flexDirection: 'row',
    gap: 4,
  },
  gripDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
});
