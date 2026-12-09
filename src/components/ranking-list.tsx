import { useState, type ReactElement } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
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
  /** When pandering calls are on: which songs you called, and how many calls you have left. */
  pandering?: {
    isCalled: (songId: string) => boolean;
    left: number;
    onToggle: (songId: string) => void;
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
  pandering,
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
          pandering={
            pandering
              ? {
                  called: pandering.isCalled(item.id),
                  canCall: pandering.left > 0,
                  onToggle: () => pandering.onToggle(item.id),
                }
              : undefined
          }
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
  /** Set when pandering calls are on. */
  pandering: { called: boolean; canCall: boolean; onToggle: () => void } | undefined;
};

function RankingRow({
  song,
  position,
  total,
  points,
  comment,
  onCommentChange,
  guess,
  onGuessPress,
  pandering,
}: RankingRowProps) {
  const drag = useReorderableDrag();
  const isActive = useIsActive();
  const theme = useTheme();
  // With a keyboard on the web, every comment box is open so you can Tab from one song to the next.
  const [commenting, setCommenting] = useState(Platform.OS === 'web' || comment !== '');

  return (
    // Only the grip handle drags, and tapping a row does nothing, so scrolling or typing a
    // comment never reorders or opens a song by accident. The league playlist is for listening.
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
      {(!commenting || onGuessPress || pandering) && (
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
          {pandering && <PanderingChip trackName={song.track_name} {...pandering} />}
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

/** Call a song pandering, or take the call back. Faded when you're out of calls. */
function PanderingChip({
  trackName,
  called,
  canCall,
  onToggle,
}: {
  trackName: string;
  called: boolean;
  canCall: boolean;
  onToggle: () => void;
}) {
  const theme = useTheme();
  const disabled = !called && !canCall;
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      hitSlop={Spacing.two}
      accessibilityRole="switch"
      accessibilityState={{ checked: called, disabled }}
      accessibilityLabel={`Call ${trackName} pandering`}
      accessibilityHint={disabled ? "You've used all your pandering calls this round" : undefined}
      style={({ pressed }) => [
        styles.addComment,
        { borderColor: theme.danger },
        called && { backgroundColor: theme.danger },
        disabled && styles.faded,
        pressed && styles.pressed,
      ]}>
      <ThemedText type="smallBold" themeColor={called ? 'background' : 'danger'}>
        {called ? '🚩 Pandering' : 'Pandering?'}
      </ThemedText>
    </Pressable>
  );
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
  faded: {
    opacity: 0.35,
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
