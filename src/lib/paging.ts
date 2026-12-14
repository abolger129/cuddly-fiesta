/**
 * Supabase hands back at most 1,000 rows per request and silently drops the
 * rest. A league with many players passes that after a few rounds (17 players
 * rank 272 songs a round), so whole rounds went missing from the standings.
 */
export const PAGE_SIZE = 1000;

type PageResult = { data: unknown; error: { message: string } | null };

/** Read every page until a short one comes back. `page(from, to)` is inclusive, like Supabase's range(). */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<PageResult>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = (data as T[] | null) ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}
