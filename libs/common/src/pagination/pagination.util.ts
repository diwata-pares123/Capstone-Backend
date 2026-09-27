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

export function parsePagination(page?: string | number, pageSize?: string | number): PaginationParams {
  const parsedPage = Math.max(1, Math.floor(Number(page)) || 1);
  const parsedPageSize = Math.max(1, Math.floor(Number(pageSize)) || DEFAULT_PAGE_SIZE);
  const from = (parsedPage - 1) * parsedPageSize;
  const to = from + parsedPageSize - 1;
  return { page: parsedPage, pageSize: parsedPageSize, from, to };
}

export function buildPaginatedResponse<T>(data: T[], page: number, pageSize: number, total: number) {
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
