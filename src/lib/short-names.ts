/**
 * Each player's first name, for tight spots like the guess picker. When two
 * players share a first name, they get their last initial too ("Nick B."), and
 * if that still clashes, their full name.
 */
export function shortNames(players: { id: string; display_name: string }[]): Map<string, string> {
  const parts = new Map(players.map((p) => [p.id, (p.display_name || 'Someone').trim().split(/\s+/)]));
  const count = (labels: string[], label: string) => labels.filter((l) => l.toLowerCase() === label.toLowerCase()).length;
  const firsts = players.map((p) => parts.get(p.id)![0]);
  const withInitial = players.map((p) => {
    const words = parts.get(p.id)!;
    return words.length > 1 ? `${words[0]} ${words[words.length - 1][0]}.` : words[0];
  });
  return new Map(
    players.map((p, i) => {
      if (count(firsts, firsts[i]) === 1) return [p.id, firsts[i]];
      if (count(withInitial, withInitial[i]) === 1) return [p.id, withInitial[i]];
      return [p.id, parts.get(p.id)!.join(' ')];
    })
  );
}
