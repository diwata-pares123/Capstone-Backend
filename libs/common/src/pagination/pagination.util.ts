// GAP FIX: shared pagination helper — page + pageSize params, per business
// decision. New default behavior: a plain request now returns only the
// first page (pageSize 20) instead of everything, on the endpoints where
// unbounded lists were a real scalability concern (catalog, booking lists,
// orders, pets, customers). Cart/wishlist/service-supplies deliberately
// excluded — inherently small, per-user or per-business lists where
// returning everything is harmless.
export const DEFAULT_PAGE_SIZE = 20;

export interface PaginationParams {
  page: number;
  pageSize: number;
  from: number;
  to: number;
}

// GAP FIX: optional per-call max, deliberately NOT a global default. Staff-wide
// endpoints (catalog, client bookings, pet lists) are fetched whole today with
// no pagination UI on the FE side — a global cap would silently truncate those.
// Only pass maxPageSize on an endpoint that's genuinely single-owner/bounded
// (e.g. one Pet Owner's own bookings).
export function parsePagination(
  page?: string | number,
  pageSize?: string | number,
  maxPageSize?: number,
): PaginationParams {
  const parsedPage = Math.max(1, Math.floor(Number(page)) || 1);
  let parsedPageSize = Math.max(
    1,
    Math.floor(Number(pageSize)) || DEFAULT_PAGE_SIZE,
  );
  if (maxPageSize) parsedPageSize = Math.min(parsedPageSize, maxPageSize);
  const from = (parsedPage - 1) * parsedPageSize;
  const to = from + parsedPageSize - 1;
  return { page: parsedPage, pageSize: parsedPageSize, from, to };
}

// GAP FIX: PostgREST throws "Requested range not satisfiable" (PGRST103)
// instead of returning an empty result when `.range(from, to)`'s `from` is
// past the last row the query's filters actually match — e.g. requesting
// page 3 of a search that only has 1 page. Confirmed live via stress
// testing: every .range(from, to) call in the codebase surfaced this as an
// unhandled 500 instead of a normal empty page. Wrap the query promise in
// this at the call site — surrounding code is untouched, since on the
// error path this just hands back the same { data: [], count: 0 } shape
// the existing `data || []` / `count || 0` fallbacks already expect.
export function isRangeNotSatisfiableError(error: any): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST103' ||
    /requested range not satisfiable/i.test(error.message || '')
  );
}

export async function rangeOrEmpty<
  T extends { data: any; error: any; count?: number | null },
>(queryPromise: PromiseLike<T>): Promise<T> {
  const result = await queryPromise;
  if (isRangeNotSatisfiableError(result.error)) {
    return { ...result, data: [], error: null, count: 0 };
  }
  return result;
}

export function buildPaginatedResponse<T>(
  data: T[],
  page: number,
  pageSize: number,
  total: number,
) {
  return {
    data,
    pagination: {
      page,
      page_size: pageSize,
      total,
      total_pages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}
