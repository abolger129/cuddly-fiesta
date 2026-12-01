import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  cleanNudgeTiers,
  describeNudgeLimit,
  MAX_NUDGE_TIER_LEFT,
  NUDGE_OPTIONS,
  NUDGE_TIER_MINUTES,
  type NudgeTier,
} from '@/lib/deadlines';
import { alertOnError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

/** Host setting: how often a round can be nudged, faster when few are left, or nudges off. Saves on tap. */
export function NudgeLimitPicker({ group, onChanged }: { group: Group; onChanged: () => void }) {
  const theme = useTheme();
  const [saving, setSaving] = useState(false);
  const value = nudgeLimitOf(group);
  // Edits show straight away and give way to the saved rules once the league reloads.
  const [pending, setPending] = useState<{ group: Group; tiers: NudgeTier[] } | null>(null);
  const tiers = pending?.group === group ? pending.tiers : nudgeTiersOf(group);

  async function choose(minutes: number | null) {
    if (minutes === value || saving) return;
    setSaving(true);
    const { error } = await supabase.from('groups').update({ nudge_cooldown_minutes: minutes }).eq('id', group.id);
    setSaving(false);
    if (!alertOnError('Could not change the nudge limit', error)) onChanged();
  }

  async function saveTiers(next: NudgeTier[]) {
    setPending({ group, tiers: next });
    const { error } = await supabase.from('groups').update({ nudge_tiers: next }).eq('id', group.id);
    if (alertOnError('Could not change the faster nudges', error)) setPending(null);
    else onChanged();
  }

  function change(index: number, tier: NudgeTier) {
    saveTiers(tiers.map((t, i) => (i === index ? tier : t)));
  }

  function addRule() {
    const used = new Set(tiers.map((t) => t.left));
    let left = tiers.length === 0 ? 1 : Math.max(...tiers.map((t) => t.left)) + 1;
    while (used.has(left) && left < MAX_NUDGE_TIER_LEFT) left++;
    saveTiers([...tiers, { left: Math.min(left, MAX_NUDGE_TIER_LEFT), minutes: tiers.length === 0 ? 1 : 15 }]);
  }

  return (
    <Card>
      <ThemedText type="label" themeColor="textSecondary">
        Nudges
      </ThemedText>
      <View style={styles.options}>
        {NUDGE_OPTIONS.map((minutes) => {
          const selected = minutes === value;
          return (
            <Chip
              key={minutes ?? 'off'}
              label={describeNudgeLimit(minutes)}
              selected={selected}
              disabled={saving}
              onPress={() => choose(minutes)}
              accent={theme.accent}
              onAccent={theme.onAccent}
              text={theme.text}
              background={theme.backgroundElement}
            />
          );
        })}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {value == null
          ? 'Nobody can nudge in this league.'
          : 'How often anyone can nudge the players who haven’t picked or ranked yet, per round.'}
      </ThemedText>

      {value != null && (
        <>
          <ThemedText type="smallBold" style={styles.subhead}>
            Nudge faster when few are left
          </ThemedText>
          {tiers.map((tier, index) => (
            <View key={index} style={[styles.rule, { borderColor: theme.backgroundElement }]}>
              <View style={styles.stepper}>
                <Button
                  title="−"
                  variant="secondary"
                  accessibilityLabel="Fewer players left"
                  onPress={() => change(index, { ...tier, left: tier.left - 1 })}
                  disabled={tier.left <= 1}
                  style={styles.step}
                />
                <ThemedText type="smallBold" style={styles.stepValue} accessibilityLiveRegion="polite">
                  {tier.left === 1 ? '1 player left' : `${tier.left} or fewer left`}
                </ThemedText>
                <Button
                  title="+"
                  variant="secondary"
                  accessibilityLabel="More players left"
                  onPress={() => change(index, { ...tier, left: tier.left + 1 })}
                  disabled={tier.left >= MAX_NUDGE_TIER_LEFT}
                  style={styles.step}
                />
              </View>
              <View style={styles.options}>
                {NUDGE_TIER_MINUTES.map((minutes) => (
                  <Chip
                    key={minutes}
                    label={describeNudgeLimit(minutes)}
                    selected={minutes === tier.minutes}
                    onPress={() => minutes !== tier.minutes && change(index, { ...tier, minutes })}
                    accent={theme.accent}
                    onAccent={theme.onAccent}
                    text={theme.text}
                    background={theme.backgroundElement}
                  />
                ))}
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => saveTiers(tiers.filter((_, i) => i !== index))}
                style={styles.remove}>
                <ThemedText type="small" themeColor="textSecondary">
                  Remove this rule
                </ThemedText>
              </Pressable>
            </View>
          ))}
          <Button title="Add a rule" variant="secondary" onPress={addRule} disabled={tiers.length >= 5} />
          <ThemedText type="small" themeColor="textSecondary">
            {tiers.length === 0
              ? 'For example: when 1 player is left, nudge every minute. When 5 or fewer are left, every 15 minutes.'
              : 'When more than one rule fits, the one with the fewest players wins. Otherwise the limit above applies.'}
          </ThemedText>
        </>
      )}
    </Card>
  );
}

function Chip(props: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  accent: string;
  onAccent: string;
  text: string;
  background: string;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: props.selected, disabled: props.disabled }}
      onPress={props.onPress}
      style={[styles.option, { backgroundColor: props.selected ? props.accent : props.background }]}>
      <ThemedText type="small" style={{ color: props.selected ? props.onAccent : props.text }}>
        {props.label}
      </ThemedText>
    </Pressable>
  );
}

/** The league's nudge limit in minutes. Leagues from before the setting existed keep once an hour. */
export function nudgeLimitOf(group: Group): number | null {
  return group.nudge_cooldown_minutes === undefined ? 60 : group.nudge_cooldown_minutes;
}

/** The league's faster-nudge rules, fewest players first. Empty before the setting existed. */
export function nudgeTiersOf(group: Group): NudgeTier[] {
  return cleanNudgeTiers(group.nudge_tiers);
}

const styles = StyleSheet.create({
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  option: {
    borderRadius: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  subhead: {
    marginTop: Spacing.two,
  },
  rule: {
    borderTopWidth: 1,
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  step: {
    width: 48,
    paddingHorizontal: 0,
  },
  stepValue: {
    flex: 1,
    textAlign: 'center',
  },
  remove: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
});
