import {
  clampLevel,
  getSeriesColumns,
  getFontSizeForLevel,
  getChapterBaseColumns,
  getChapterCellWidth,
  getMaxColumnsForLabel,
  getChapterColumns,
  getChapterFontSize,
  getLongestLabelLen,
  getSpecialChapterScale,
} from '../utils/sizeOps';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    passed += 1;
    console.log(`✓ ${label}`);
  } else {
    failed += 1;
    console.log(`✗ ${label}`);
  }
}

const GAP = 10;
// Bề rộng khả dụng = màn hình − 2*GRID_PADDING (320/360/393/411 → 288/328/361/379).
const SCREENS: Array<{ name: string; available: number }> = [
  { name: '320', available: 288 },
  { name: '360', available: 328 },
  { name: '393', available: 361 },
  { name: '411', available: 379 },
];

// 1. clampLevel
assert(clampLevel(NaN) === 5, 'clampLevel: NaN → 5');
assert(clampLevel(0) === 1, 'clampLevel: 0 → 1');
assert(clampLevel(11) === 10, 'clampLevel: 11 → 10');
assert(clampLevel(2.6) === 3, 'clampLevel: 2.6 → 3');
assert(clampLevel(-3) === 1, 'clampLevel: âm → 1');
assert(clampLevel(Infinity) === 5, 'clampLevel: Infinity → 5');
assert(clampLevel(-Infinity) === 5, 'clampLevel: -Infinity → 5');
assert(clampLevel(5) === 5, 'clampLevel: 5 → 5');
assert(clampLevel(1) === 1, 'clampLevel: 1 → 1');
assert(clampLevel(10) === 10, 'clampLevel: 10 → 10');

// 2. getSeriesColumns 10 mức
const SERIES_COLUMNS_EXPECTED = [5, 4, 4, 3, 3, 3, 2, 2, 2, 1];
for (let i = 1; i <= 10; i += 1) {
  assert(
    getSeriesColumns(i) === SERIES_COLUMNS_EXPECTED[i - 1],
    `getSeriesColumns: mức ${i} → ${SERIES_COLUMNS_EXPECTED[i - 1]}`,
  );
}

// 3. getChapterBaseColumns 10 mức
for (let i = 1; i <= 10; i += 1) {
  assert(getChapterBaseColumns(i) === 15 - i, `getChapterBaseColumns: mức ${i} → ${15 - i}`);
}

// 4. getFontSizeForLevel 10 mức
const FONT_EXPECTED = [6, 7, 8, 9, 10, 12, 13, 14, 15, 16];
for (let i = 1; i <= 10; i += 1) {
  assert(getFontSizeForLevel(i) === FONT_EXPECTED[i - 1], `getFontSizeForLevel: mức ${i} → ${FONT_EXPECTED[i - 1]}`);
}

// 5. getChapterCellWidth ở 4 màn cho mức 1/5/10
const CELL_WIDTH_EXPECTED: Array<[number, number, number]> = [
  [288, 14, 11], [288, 10, 19], [288, 5, 49],
  [328, 14, 14], [328, 10, 23], [328, 5, 57],
  [361, 14, 16], [361, 10, 27], [361, 5, 64],
  [379, 14, 17], [379, 10, 28], [379, 5, 67],
];
for (const [available, columns, expected] of CELL_WIDTH_EXPECTED) {
  assert(
    getChapterCellWidth(available, columns, GAP) === expected,
    `getChapterCellWidth: avail ${available}, ${columns} cột → ${expected}`,
  );
}

// 6. getMaxColumnsForLabel cho nhãn 1-5 ký tự ở 4 màn
const MAX_COLUMNS_EXPECTED: Array<[number, number[]]> = [
  [1, [14, 14, 14, 14]],
  [2, [13, 14, 14, 14]],
  [3, [11, 12, 13, 14]],
  [4, [9, 10, 11, 12]],
  [5, [8, 9, 10, 10]],
];
for (const [labelLen, expected] of MAX_COLUMNS_EXPECTED) {
  SCREENS.forEach((screen, idx) => {
    assert(
      getMaxColumnsForLabel(screen.available, GAP, labelLen) === expected[idx],
      `getMaxColumnsForLabel: nhãn ${labelLen}, màn ${screen.name} → ${expected[idx]}`,
    );
  });
}

// 7. getChapterColumns kết hợp
assert(getChapterColumns(5, 328, GAP, 1) === 10, 'getChapterColumns: mức 5, nhãn 1 số, màn 360 → 10');
assert(getChapterColumns(5, 328, GAP, 3) === 10, 'getChapterColumns: mức 5, nhãn 3 số, màn 360 → 10');
assert(getChapterColumns(5, 361, GAP, 3) === 10, 'getChapterColumns: mức 5, nhãn 3 số, màn 393 → 10');
assert(getChapterColumns(5, 379, GAP, 3) === 10, 'getChapterColumns: mức 5, nhãn 3 số, màn 411 → 10');
assert(getChapterColumns(5, 328, GAP, 4) === 10, 'getChapterColumns: mức 5, nhãn 4 số, màn 360 → 10');
assert(getChapterColumns(5, 288, GAP, 4) === 9, 'getChapterColumns: mức 5, nhãn 4 số, màn 320 → 9');

// 8. getChapterFontSize
assert(getChapterFontSize(5, 10, 4) === 8, 'getChapterFontSize: ô hẹp không bao giờ < 8');
assert(getChapterFontSize(1, 10, 4) === 8, 'getChapterFontSize: mức 1 ô hẹp vẫn = 8 (sàn)');
assert(getChapterFontSize(5, 100, 1) === 10, 'getChapterFontSize: ô rộng không vượt getFontSizeForLevel(5) = 10');
assert(getChapterFontSize(10, 57, 1) === 16, 'getChapterFontSize: mức 10, ô 57, nhãn 1 số → 16');
assert(getChapterFontSize(10, 57, 4) === 16, 'getChapterFontSize: mức 10, ô 57, nhãn 4 số → 16');
assert(getChapterFontSize(5, 23, 4) === 8, 'getChapterFontSize: mức 5, ô 23, nhãn 4 số → 8');
assert(getChapterFontSize(5, 23, 1) === 10, 'getChapterFontSize: mức 5, ô 23, nhãn 1 số → 10 (vừa với nhãn)');

// 9. Bất biến: columns*cellWidth + gap*(columns-1) ≤ available với mọi mức × 4 màn × nhãn 1-5.
{
  let ok = true;
  for (let level = 1; level <= 10; level += 1) {
    for (const screen of SCREENS) {
      for (let labelLen = 1; labelLen <= 5; labelLen += 1) {
        const columns = getChapterColumns(level, screen.available, GAP, labelLen);
        const cellWidth = getChapterCellWidth(screen.available, columns, GAP);
        if (columns * cellWidth + GAP * (columns - 1) > screen.available) {
          ok = false;
        }
      }
    }
  }
  assert(ok, 'Bất biến: columns*cellWidth + gap*(columns-1) ≤ available (mọi mức × 4 màn × nhãn 1-5)');
}

// 10. getLongestLabelLen
assert(getLongestLabelLen([]) === 1, 'getLongestLabelLen: rỗng → 1');
assert(getLongestLabelLen([5.5]) === 3, 'getLongestLabelLen: 5.5 → 3');
assert(getLongestLabelLen([-12]) === 3, 'getLongestLabelLen: -12 → 3');
assert(getLongestLabelLen([NaN]) === 1, 'getLongestLabelLen: chỉ NaN → 1');
assert(getLongestLabelLen([1, 22, 333]) === 3, 'getLongestLabelLen: [1,22,333] → 3');
assert(getLongestLabelLen([Infinity, 7]) === 1, 'getLongestLabelLen: [Infinity,7] → 1');

// 11. getSpecialChapterScale
assert(Math.abs(getSpecialChapterScale(5) - 1) < 1e-9, 'getSpecialChapterScale: mức 5 = 1.0');
assert(Math.abs(getSpecialChapterScale(1) - 0.68) < 1e-9, 'getSpecialChapterScale: mức 1 = 0.68');
assert(Math.abs(getSpecialChapterScale(10) - 1.4) < 1e-9, 'getSpecialChapterScale: mức 10 = 1.4');
{
  let monotonic = true;
  for (let i = 1; i < 10; i += 1) {
    if (getSpecialChapterScale(i + 1) <= getSpecialChapterScale(i)) monotonic = false;
  }
  assert(monotonic, 'getSpecialChapterScale: đơn điệu tăng 1..10');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

