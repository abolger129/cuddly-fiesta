import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { alertOnError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Round } from '@/lib/types';

/** Longest description a round can have. Matches rounds_description_length in the database. */
export const MAX_DESCRIPTION_LENGTH = 500;

export const DESCRIPTION_PLACEHOLDER = 'Description or voting guidelines (optional)';

type Props = {
  round: Pick<Round, 'id' | 'status' | 'description'>;
  /** The host can write or change it until the round is finished. */
  canEdit: boolean;
  onChanged: () => void;
};

/**
 * What the category means and how to judge it, under the round's title, so
 * everyone picks and ranks with the same idea in mind. Nothing when there's
 * no description and you can't add one.
 */
export function CategoryDescription({ round, canEdit, onChanged }: Props) {
  const description = round.description?.trim() ?? '';
  const editable = canEdit && round.status !== 'finished';
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(description);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const { error } = await supabase
      .from('rounds')
      .update({ description: text.trim() || null })
      .eq('id', round.id);
    setSaving(false);
    if (alertOnError('Could not save the description', error)) return;
    setEditing(false);
    onChanged();
  }

  if (editing) {
    return (
      <Card>
        <ThemedText type="label" themeColor="textSecondary">
          About this category
        </ThemedText>
        <TextField
          value={text}
          onChangeText={setText}
          placeholder="What fits, and what should people judge songs on?"
          maxLength={MAX_DESCRIPTION_LENGTH}
          multiline
          style={styles.field}
          accessibilityLabel="Category description"
        />
        <ThemedText type="small" themeColor="textSecondary">
          Everyone sees this while picking and ranking.
        </ThemedText>
        <View style={styles.buttons}>
          <Button title="Save" onPress={save} loading={saving} style={styles.grow} />
          <Button title="Cancel" variant="secondary" onPress={() => setEditing(false)} style={styles.grow} />
        </View>
      </Card>
    );
  }

  if (!description) {
    if (!editable) return null;
    return (
      <Button
        title="Add a description or voting guidelines"
        variant="secondary"
        onPress={() => {
          setText('');
          setEditing(true);
        }}
      />
    );
  }

  return (
    <Card>
      <ThemedText type="label" themeColor="textSecondary">
        About this category
      </ThemedText>
      <ThemedText type="small">{description}</ThemedText>
      {editable && (
        <Button
          title="Edit description"
          variant="secondary"
          onPress={() => {
            setText(description);
            setEditing(true);
          }}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 96,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    textAlignVertical: 'top',
  },
  buttons: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  grow: {
    flex: 1,
  },
});
