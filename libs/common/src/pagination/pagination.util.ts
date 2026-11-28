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
