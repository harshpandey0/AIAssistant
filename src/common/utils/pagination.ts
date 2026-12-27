import { DEFAULT_PAGINATION_LIMIT, MAX_PAGINATION_LIMIT } from '../../config/constants.js';
import type { PaginatedResult } from '../types/index.js';

export interface PaginationParams {
  page: number;
  limit: number;
  skip: number;
}

export function parsePagination(pageInput?: unknown, limitInput?: unknown): PaginationParams {
  const rawPage = Number(pageInput ?? 1);
  const rawLimit = Number(limitInput ?? DEFAULT_PAGINATION_LIMIT);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), MAX_PAGINATION_LIMIT)
      : DEFAULT_PAGINATION_LIMIT;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResult<T> {
  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
