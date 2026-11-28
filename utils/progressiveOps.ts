// Hàm thuần hỗ trợ dựng lũy tiến (progressive rendering) cho các panel nặng trong Bộ lọc.
// Không import react-native để chạy được an toàn bằng tsx (Node).

/**
 * Số hộp cần hiển thị sau khi thêm hộp từ `startIndex` cho đến khi cộng dồn đủ `budget` ô.
 * - `cellCounts[i]` là số ô (chapter cell) của hộp thứ i.
 * - Hộp có 0 ô tính trọng số 1 để luôn tiến triển.
 * - Luôn thêm ít nhất 1 hộp nếu startIndex < length.
 * - Đầu vào lạ (âm/NaN/startIndex vượt biên) được kẹp an toàn.
 */
export function countBoxesForBudget(cellCounts: number[], startIndex: number, budget: number): number {
  const len = cellCounts.length;
  if (len === 0) return 0;
  const start = clampIndex(startIndex, len);
  if (start >= len) return len;
  const b = clampBudget(budget);
  let used = 0;
  let count = start;
  for (let i = start; i < len; i += 1) {
    const cells = cellCounts[i];
    const weight = Number.isFinite(cells) && cells > 0 ? cells : 1;
    count += 1;
    used += weight;
    if (used >= b) break;
  }
  return count;
}

/** Số hộp hiển thị ở lần commit đầu tiên. */
export function initialBoxCount(cellCounts: number[], budget: number): number {
  return countBoxesForBudget(cellCounts, 0, budget);
}

/** Số hộp hiển thị ở bước tiếp theo sau khi đã hiển thị `current` hộp. */
export function nextBoxCount(cellCounts: number[], current: number, budget: number): number {
  return countBoxesForBudget(cellCounts, current, budget);
}

function clampIndex(n: number, length: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(Math.floor(n), length));
}

function clampBudget(b: number): number {
  if (!Number.isFinite(b) || b < 0) return 0;
  return Math.floor(b);
}
