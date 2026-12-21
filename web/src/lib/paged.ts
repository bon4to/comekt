/** A long list the phone sends in pages (`offset`, `total`), joined in the browser. */
export type Paged<T> = { items: T[]; total: number }

/**
 * Adds one page to a list. A first page starts the list again, as the phone resends a whole list on each request;
 * a page that doesn't follow the items so far (an answer to an earlier request, cut off) is dropped.
 */
export function join<T>(list: Paged<T> | undefined, offset: number, items: T[], total: number): Paged<T> | undefined {
  if (offset === 0) return { items, total }
  return list && list.items.length === offset ? { items: [...list.items, ...items], total } : list
}

export const complete = (list: Paged<unknown> | undefined) => !!list && list.items.length >= list.total
