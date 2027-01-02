import {
  DEFAULT_APP_SETTINGS,
  parseAppSettings,
  serializeAppSettings,
  type AppSettings,
} from '../utils/settingsOps';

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

// 1. null → mặc định
{
  const s = parseAppSettings(null);
  assert(s.seriesSize === DEFAULT_APP_SETTINGS.seriesSize, 'parseAppSettings: null → seriesSize mặc định');
  assert(s.chapterSize === DEFAULT_APP_SETTINGS.chapterSize, 'parseAppSettings: null → chapterSize mặc định');
  assert(s.searchShowSpecial === true, 'parseAppSettings: null → searchShowSpecial = true');
  assert(s.searchShowSeries === true, 'parseAppSettings: null → searchShowSeries = true');
  assert(s.homeSortMode === 'abc', 'parseAppSettings: null → homeSortMode = abc');
  assert(s.detailSortMode === 'abc', 'parseAppSettings: null → detailSortMode = abc');
  assert(s.homeSortDirection === 'asc', 'parseAppSettings: null → homeSortDirection = asc');
  assert(s.detailSortDirection === 'asc', 'parseAppSettings: null → detailSortDirection = asc');
}

// 2. file cũ chỉ có seriesSize/chapterSize → bool mặc định true
{
  const s = parseAppSettings({ seriesSize: 7, chapterSize: 3 });
  assert(s.seriesSize === 7, 'parseAppSettings: file cũ giữ seriesSize = 7');
  assert(s.chapterSize === 3, 'parseAppSettings: file cũ giữ chapterSize = 3');
  assert(s.searchShowSpecial === true, 'parseAppSettings: file cũ → searchShowSpecial = true');
  assert(s.searchShowSeries === true, 'parseAppSettings: file cũ → searchShowSeries = true');
  assert(s.homeSortMode === 'abc', 'parseAppSettings: file cũ → homeSortMode = abc');
  assert(s.detailSortMode === 'abc', 'parseAppSettings: file cũ → detailSortMode = abc');
  assert(s.homeSortDirection === 'asc', 'parseAppSettings: file cũ → homeSortDirection = asc');
  assert(s.detailSortDirection === 'asc', 'parseAppSettings: file cũ → detailSortDirection = asc');
}

// 3. cỡ ngoài khoảng → clampLevel
{
  const s = parseAppSettings({ seriesSize: 99, chapterSize: -5 });
  assert(s.seriesSize === 10, 'parseAppSettings: seriesSize 99 → 10');
  assert(s.chapterSize === 1, 'parseAppSettings: chapterSize -5 → 1');
}

// 4. cỡ sai kiểu → mặc định
{
  const s = parseAppSettings({ seriesSize: 'x', chapterSize: null });
  assert(s.seriesSize === 5, 'parseAppSettings: seriesSize chuỗi → 5');
  assert(s.chapterSize === 5, 'parseAppSettings: chapterSize null → 5');
}

// 5. bool sai kiểu → mặc định true
{
  const s = parseAppSettings({ searchShowSpecial: 'yes', searchShowSeries: 0 });
  assert(s.searchShowSpecial === true, 'parseAppSettings: searchShowSpecial sai kiểu → true');
  assert(s.searchShowSeries === true, 'parseAppSettings: searchShowSeries sai kiểu → true');
}

// 6. giữ được false
{
  const s = parseAppSettings({ searchShowSpecial: false, searchShowSeries: false });
  assert(s.searchShowSpecial === false, 'parseAppSettings: giữ searchShowSpecial = false');
  assert(s.searchShowSeries === false, 'parseAppSettings: giữ searchShowSeries = false');
}

// 7. serialize → parse round-trip
{
  const input: AppSettings = {
    seriesSize: 8,
    chapterSize: 2,
    searchShowSpecial: false,
    searchShowSeries: true,
    homeSortMode: 'abc',
    detailSortMode: 'abc',
    homeSortDirection: 'asc',
    detailSortDirection: 'desc',
  };
  const round = parseAppSettings(serializeAppSettings(input));
  assert(
    round.seriesSize === 8 && round.chapterSize === 2,
    'serialize→parse: giữ seriesSize/chapterSize',
  );
  assert(round.searchShowSpecial === false, 'serialize→parse: giữ searchShowSpecial = false');
  assert(round.searchShowSeries === true, 'serialize→parse: giữ searchShowSeries = true');
  assert(round.homeSortMode === 'abc', 'serialize→parse: giữ homeSortMode = abc');
  assert(round.detailSortMode === 'abc', 'serialize→parse: giữ detailSortMode = abc');
  assert(round.homeSortDirection === 'asc', 'serialize→parse: giữ homeSortDirection = asc');
  assert(round.detailSortDirection === 'desc', 'serialize→parse: giữ detailSortDirection = desc');
}

// 8. serialize trả object phẳng đủ 6 trường
{
  const out = serializeAppSettings(DEFAULT_APP_SETTINGS);
  assert(
    'seriesSize' in out && 'chapterSize' in out && 'searchShowSpecial' in out && 'searchShowSeries' in out &&
      'homeSortMode' in out && 'detailSortMode' in out && 'homeSortDirection' in out && 'detailSortDirection' in out,
    'serializeAppSettings: đủ 8 trường',
  );
}

// 9. sort sai giá trị → mặc định 'abc'
{
  const s = parseAppSettings({ homeSortMode: 'date', detailSortMode: 123 });
  assert(s.homeSortMode === 'abc', 'parseAppSettings: homeSortMode sai giá trị → abc');
  assert(s.detailSortMode === 'abc', 'parseAppSettings: detailSortMode sai kiểu → abc');
}

// 10. chiều sắp xếp: giữ 'desc', sai giá trị → mặc định 'asc'
{
  const s = parseAppSettings({ homeSortDirection: 'desc', detailSortDirection: 123 });
  assert(s.homeSortDirection === 'desc', 'parseAppSettings: giữ homeSortDirection = desc');
  assert(s.detailSortDirection === 'asc', 'parseAppSettings: detailSortDirection sai kiểu → asc');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
