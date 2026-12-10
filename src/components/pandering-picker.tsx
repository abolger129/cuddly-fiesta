import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { alertOnError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

/** Calls each voter gets per round. Matches the check in the database. */
export const PANDERING_CALL_OPTIONS = [1, 2, 3, 4, 5];
export const DEFAULT_PANDERING_CALLS = 3;

/** Host setting: pandering calls on or off, and how many each voter gets per round. Saves on tap. */
export function PanderingPicker({ group, onChanged }: { group: Group; onChanged: () => void }) {
  const theme = useTheme();
  const [saving, setSaving] = useState(false);
  const value = group.pandering_calls;

  async function choose(calls: number | null) {
    if (calls === value || saving) return;
    setSaving(true);
    const { error } = await supabase.from('groups').update({ pandering_calls: calls }).eq('id', group.id);
    setSaving(false);
    if (!alertOnError('Could not change pandering calls', error)) onChanged();
  }

  return (
    <Card>
      <View style={styles.row}>
        <ThemedText type="smallBold" style={styles.grow}>
          Pandering calls
        </ThemedText>
        <Switch
          value={value != null}
          onValueChange={(on) => choose(on ? DEFAULT_PANDERING_CALLS : null)}
          disabled={saving}
          accessibilityLabel="Pandering calls"
        />
      </View>
      {value != null && (
        <View style={styles.options} accessibilityRole="radiogroup">
          {PANDERING_CALL_OPTIONS.map((calls) => {
            const selected = calls === value;
            return (
              <Pressable
                key={calls}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: saving }}
                accessibilityLabel={`${calls} ${calls === 1 ? 'call' : 'calls'} per round`}
                onPress={() => choose(calls)}
                style={[styles.option, { backgroundColor: selected ? theme.accent : theme.backgroundElement }]}>
                <ThemedText type="small" style={{ color: selected ? theme.onAccent : theme.text }}>
                  {calls}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}
      <ThemedText type="small" themeColor="textSecondary">
        {value != null
          ? `While ranking, each player can call up to ${value} ${value === 1 ? 'song' : 'songs'} per round pandering. If at least half the voters call a song pandering, its points are halved. Who called what is revealed when the round ends.`
          : 'Turn on to let players call songs picked just to please the crowd. If at least half the voters call a song pandering, it loses half its points.'}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  grow: {
    flex: 1,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  option: {
    borderRadius: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minWidth: 44,
    alignItems: 'center',
  },
});
