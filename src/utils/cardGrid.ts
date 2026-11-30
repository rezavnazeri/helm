import type { CardBase, Cells } from '@/types/cards';

export const RESERVED_ROWS = 5;

export const lastOccupiedIndex = (
  cells: Cells<CardBase>,
  ignoreId?: string,
): number => {
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const cell = cells[index];
    if (cell && cell.id !== ignoreId) return index;
  }

  return -1;
};

export const getRowCount = (
  cells: Cells<CardBase>,
  columns: number,
  ignoreId?: string,
): number => {
  const last = lastOccupiedIndex(cells, ignoreId);
  if (last < 0) return RESERVED_ROWS;

  return Math.max(RESERVED_ROWS, Math.floor(last / Math.max(1, columns)) + 2);
};