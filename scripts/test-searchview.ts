import { computeSearchView, type SearchViewState } from '../utils/searchViewOps';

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

function S(
  showSpecialBlock: boolean,
  showSeriesBlock: boolean,
  showRegularBlock: boolean,
  bothOff: boolean,
  showEmpty: boolean,
): SearchViewState {
  return { showSpecialBlock, showSeriesBlock, showRegularBlock, bothOff, showEmpty };
}

function assertView(
  special: number,
  series: number,
  regular: number,
  showSpecial: boolean,
  showSeries: boolean,
  expected: SearchViewState,
  label: string,
): void {
  const actual = computeSearchView({
    specialCount: special,
    seriesCount: series,
    regularCount: regular,
    showSpecial,
    showSeries,
  });
  const ok =
    actual.showSpecialBlock === expected.showSpecialBlock &&
    actual.showSeriesBlock === expected.showSeriesBlock &&
    actual.showRegularBlock === expected.showRegularBlock &&
    actual.bothOff === expected.bothOff &&
    actual.showEmpty === expected.showEmpty;
  assert(ok, label);
}

// 1) Bật cả hai: showSpecial = true, showSeries = true
assertView(1, 1, 1, true, true, S(true, true, true, false, false), 'bật cả hai + đủ 3 loại → hiện cả 3 khối');
assertView(0, 0, 0, true, true, S(false, false, false, false, true), 'bật cả hai + 0 kết quả → trạng thái rỗng');
assertView(1, 0, 0, true, true, S(true, false, false, false, false), 'bật cả hai + chỉ tập đặc biệt');
assertView(0, 1, 0, true, true, S(false, true, false, false, false), 'bật cả hai + chỉ bộ truyện');
assertView(0, 0, 1, true, true, S(false, false, true, false, false), 'bật cả hai + chỉ tập thường');
assertView(1, 1, 0, true, true, S(true, true, false, false, false), 'bật cả hai + đặc biệt + bộ truyện');
assertView(1, 0, 1, true, true, S(true, false, true, false, false), 'bật cả hai + đặc biệt + tập thường');
assertView(0, 1, 1, true, true, S(false, true, true, false, false), 'bật cả hai + bộ truyện + tập thường');

// 2) Chỉ bật tập đặc biệt
assertView(1, 1, 1, true, false, S(true, false, true, false, false), 'chỉ bật đặc biệt + đủ 3 loại → ẩn bộ truyện');
assertView(0, 0, 0, true, false, S(false, false, false, false, true), 'chỉ bật đặc biệt + 0 kết quả → rỗng');
assertView(1, 0, 0, true, false, S(true, false, false, false, false), 'chỉ bật đặc biệt + chỉ đặc biệt');
assertView(0, 1, 0, true, false, S(false, false, false, false, true), 'chỉ bật đặc biệt + chỉ bộ truyện → rỗng (bộ truyện tắt)');
assertView(0, 0, 1, true, false, S(false, false, true, false, false), 'chỉ bật đặc biệt + chỉ tập thường');
assertView(1, 1, 0, true, false, S(true, false, false, false, false), 'chỉ bật đặc biệt + đặc biệt + bộ truyện → chỉ đặc biệt');
assertView(1, 0, 1, true, false, S(true, false, true, false, false), 'chỉ bật đặc biệt + đặc biệt + tập thường');
assertView(0, 1, 1, true, false, S(false, false, true, false, false), 'chỉ bật đặc biệt + bộ truyện + tập thường → chỉ tập thường');

// 3) Chỉ bật bộ truyện
assertView(1, 1, 1, false, true, S(false, true, true, false, false), 'chỉ bật bộ truyện + đủ 3 loại → ẩn đặc biệt');
assertView(0, 0, 0, false, true, S(false, false, false, false, true), 'chỉ bật bộ truyện + 0 kết quả → rỗng');
assertView(1, 0, 0, false, true, S(false, false, false, false, true), 'chỉ bật bộ truyện + chỉ đặc biệt → rỗng (đặc biệt tắt)');
assertView(0, 1, 0, false, true, S(false, true, false, false, false), 'chỉ bật bộ truyện + chỉ bộ truyện');
assertView(0, 0, 1, false, true, S(false, false, true, false, false), 'chỉ bật bộ truyện + chỉ tập thường');
assertView(1, 1, 0, false, true, S(false, true, false, false, false), 'chỉ bật bộ truyện + đặc biệt + bộ truyện → chỉ bộ truyện');
assertView(1, 0, 1, false, true, S(false, false, true, false, false), 'chỉ bật bộ truyện + đặc biệt + tập thường → chỉ tập thường');
assertView(0, 1, 1, false, true, S(false, true, true, false, false), 'chỉ bật bộ truyện + bộ truyện + tập thường');

// 4) Tắt cả hai
assertView(1, 1, 1, false, false, S(false, false, true, true, false), 'tắt cả hai + đủ 3 loại → chỉ tập thường + bothOff');
assertView(0, 0, 0, false, false, S(false, false, false, true, false), 'tắt cả hai + 0 kết quả → chỉ dòng nhắc, không rỗng');
assertView(1, 0, 0, false, false, S(false, false, false, true, false), 'tắt cả hai + chỉ đặc biệt → chỉ dòng nhắc');
assertView(0, 1, 0, false, false, S(false, false, false, true, false), 'tắt cả hai + chỉ bộ truyện → chỉ dòng nhắc');
assertView(0, 0, 1, false, false, S(false, false, true, true, false), 'tắt cả hai + chỉ tập thường → dòng nhắc + tập thường');
assertView(1, 1, 0, false, false, S(false, false, false, true, false), 'tắt cả hai + đặc biệt + bộ truyện → chỉ dòng nhắc');
assertView(1, 0, 1, false, false, S(false, false, true, true, false), 'tắt cả hai + đặc biệt + tập thường → dòng nhắc + tập thường');
assertView(0, 1, 1, false, false, S(false, false, true, true, false), 'tắt cả hai + bộ truyện + tập thường → dòng nhắc + tập thường');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
