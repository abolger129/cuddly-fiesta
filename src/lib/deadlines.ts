import type { Group, Round } from './types';

/** Timer choices offered to the group creator, in hours. null means no timer. */
export const TIMER_OPTIONS: (number | null)[] = [null, 12, 24, 48, 72, 168];

/** "No timer", "12 hours", "1 day", "3 days", "1 week" */
export function describeHours(hours: number | null): string {
  if (hours == null) return 'No timer';
  if (hours % 168 === 0) return plural(hours / 168, 'week');
  if (hours % 24 === 0) return plural(hours / 24, 'day');
  return plural(hours, 'hour');
}

/** How often a round can be nudged, in minutes, offered to the host. null turns nudges off. */
export const NUDGE_OPTIONS: (number | null)[] = [null, 15, 60, 360, 1440];

/** "Off", "Every 15 minutes", "Once an hour", "Every 6 hours", "Once a day" */
export function describeNudgeLimit(minutes: number | null): string {
  if (minutes == null) return 'Off';
  if (minutes === 1) return 'Every minute';
  if (minutes === 60) return 'Once an hour';
  if (minutes === 1440) return 'Once a day';
  if (minutes % 1440 === 0) return `Every ${plural(minutes / 1440, 'day')}`;
  if (minutes % 60 === 0) return `Every ${plural(minutes / 60, 'hour')}`;
  return `Every ${plural(minutes, 'minute')}`;
}

/** A host rule: when this many players or fewer are left, nudges can go every `minutes`. */
export type NudgeTier = { left: number; minutes: number };

/** How often a faster-nudge rule can allow nudges, in minutes. */
export const NUDGE_TIER_MINUTES = [1, 5, 15, 30, 60];

/** Most players a faster-nudge rule can name. */
export const MAX_NUDGE_TIER_LEFT = 20;

/** The rules that actually mean something, smallest number of players first. Matches nudge_cooldown_for in SQL. */
export function cleanNudgeTiers(tiers: unknown): NudgeTier[] {
  if (!Array.isArray(tiers)) return [];
  return tiers
    .filter(
      (t): t is NudgeTier =>
        !!t && typeof t.left === 'number' && typeof t.minutes === 'number' && t.left >= 1 && t.minutes > 0,
    )
    .map((t) => ({ left: Math.round(t.left), minutes: Math.round(t.minutes) }))
    .sort((a, b) => a.left - b.left || a.minutes - b.minutes);
}

/**
 * The wait between nudges with this many players left: the rule with the smallest
 * player count that still covers them, else the league's normal limit. null when nudges are off.
 */
export function nudgeCooldownFor(base: number | null, tiers: unknown, playersLeft: number): number | null {
  if (base == null) return null;
  return cleanNudgeTiers(tiers).find((t) => playersLeft <= t.left)?.minutes ?? base;
}

/** "1 player left: every minute", "5 or fewer left: every 15 minutes" */
export function describeNudgeTier(tier: NudgeTier): string {
  const who = tier.left === 1 ? '1 player left' : `${tier.left} or fewer left`;
  return `${who}: ${describeNudgeLimit(tier.minutes).toLowerCase()}`;
}

/** When the round can next be nudged. null when nudges are off; the epoch when it can be nudged now. */
export function nextNudgeAt(lastNudgedAt: string | null, cooldownMinutes: number | null): Date | null {
  if (cooldownMinutes == null) return null;
  if (!lastNudgedAt) return new Date(0);
  return new Date(new Date(lastNudgedAt).getTime() + cooldownMinutes * 60_000);
}

/** When the round's current stage closes, if it has a timer. */
export function activeDeadline(round: Pick<Round, 'status' | 'submit_deadline' | 'vote_deadline'>): Date | null {
  const deadline =
    round.status === 'submitting' ? round.submit_deadline : round.status === 'voting' ? round.vote_deadline : null;
  return deadline ? new Date(deadline) : null;
}

export function isPastDeadline(
  round: Pick<Round, 'status' | 'submit_deadline' | 'vote_deadline'>,
  now: Date
): boolean {
  const deadline = activeDeadline(round);
  return deadline != null && deadline <= now;
}

/** Hours a round winner has to pick the next category. Matches category_pick_window() in the database. */
export const WINNER_PICK_HOURS = 24;

/** Whether a round winner's time to pick the next category has run out. */
export function isCategoryPickOver(
  group: Pick<Group, 'category_choose_by'>,
  now: Date
): boolean {
  return group.category_choose_by != null && new Date(group.category_choose_by) <= now;
}

/** "3 days", "1 day 4 hours", "5 hours", "1 hour 20 minutes", "12 minutes" */
export function formatTimeLeft(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 2) return plural(days, 'day');
  if (days === 1) return hours % 24 ? `1 day ${plural(hours % 24, 'hour')}` : '1 day';
  if (hours >= 2) return plural(hours, 'hour');
  if (hours === 1) return minutes % 60 ? `1 hour ${plural(minutes % 60, 'minute')}` : '1 hour';
  if (minutes >= 1) return plural(minutes, 'minute');
  return 'less than a minute';
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
