export const READ_ALL_PAGE_SIZE = 500;

type PageResult<T> = { data: T[] | null; error: unknown };

/** Lê todas as páginas autorizadas para não ignorar registros após o limite da API. */
export async function readAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<PageResult<T>> {
  const rows: T[] = [];
  for (let from = 0; ; from += READ_ALL_PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + READ_ALL_PAGE_SIZE - 1);
    if (error) return { data: null, error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < READ_ALL_PAGE_SIZE) return { data: rows, error: null };
  }
}
