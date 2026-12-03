import { PaginationMeta } from './ApiResponse';

export interface ParsedPagination {
  page: number;
  limit: number;
  skip: number;
}

export function parsePagination(
  rawPage?: number | string,
  rawLimit?: number | string,
  defaultLimit = 10,
  maxLimit = 50
): ParsedPagination {
  const pageNum = Number(rawPage ?? 1);
  const limitNum = Number(rawLimit ?? defaultLimit);

  const page = Number.isFinite(pageNum) && pageNum >= 1 ? Math.floor(pageNum) : 1;
  const limit =
    Number.isFinite(limitNum) && limitNum >= 1
      ? Math.min(Math.floor(limitNum), maxLimit)
      : defaultLimit;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 1 : Math.ceil(total / limit),
  };
}
