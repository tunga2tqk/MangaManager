import type { Chapter, ChapterStatus, MangaSeries, SpecialChapter } from '../types';
import {
  countByChapterFilter,
  filterByChapterFilter,
  matchesChapterFilter,
  type ChapterFilter,
} from '../utils/chapterFilterOps';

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

function ch(number: number, status: ChapterStatus = 'missing', count?: number): Chapter {
  return count === undefined ? { number, status } : { number, status, count };
}

function sp(id: string, status: ChapterStatus = 'missing', count?: number): SpecialChapter {
  return count === undefined ? { id, name: id, status } : { id, name: id, status, count };
}

function mkSeries(totalChapters: number, chapters: Chapter[], specialChapters?: SpecialChapter[]): MangaSeries {
  return { id: 's', name: 'S', totalChapters, chapters, specialChapters };
}

// ---------- matchesChapterFilter ----------
assert(matchesChapterFilter('owned', 'owned') === true, 'matchesChapterFilter: owned + owned => true');
assert(matchesChapterFilter('missing', 'owned') === false, 'matchesChapterFilter: missing + owned => false');
assert(matchesChapterFilter('missing', 'missing') === true, 'matchesChapterFilter: missing + missing => true');
assert(matchesChapterFilter('owned', 'missing') === false, 'matchesChapterFilter: owned + missing => false');
assert(matchesChapterFilter('owned', 'all') === true, 'matchesChapterFilter: all luôn true');
assert(matchesChapterFilter('missing', 'trial') === true, 'matchesChapterFilter: trial luôn true');

// ---------- filterByChapterFilter: tập thường ----------
const regAll = [ch(1, 'owned'), ch(2, 'missing'), ch(3, 'owned', 2)];
const regOwned = filterByChapterFilter(regAll, 'owned');
assert(
  regOwned.length === 2 && regOwned[0].number === 1 && regOwned[1].number === 3,
  'filterByChapterFilter: owned giữ thứ tự, count 2 không đổi kết quả',
);
const regMissing = filterByChapterFilter(regAll, 'missing');
assert(regMissing.length === 1 && regMissing[0].number === 2, 'filterByChapterFilter: missing lọc đúng');
assert(filterByChapterFilter(regAll, 'all').length === 3, 'filterByChapterFilter: all trả đủ tập thường');
assert(filterByChapterFilter(regAll, 'trial') === regAll, 'filterByChapterFilter: trial trả chính list');

// ---------- filterByChapterFilter: tập đặc biệt ----------
const spAll = [sp('a', 'owned'), sp('b', 'missing'), sp('c', 'owned', 3)];
const spOwned = filterByChapterFilter(spAll, 'owned');
assert(
  spOwned.length === 2 && spOwned[0].id === 'a' && spOwned[1].id === 'c',
  'filterByChapterFilter: đặc biệt owned giữ thứ tự, count 3 không đổi kết quả',
);
const spMissing = filterByChapterFilter(spAll, 'missing');
assert(spMissing.length === 1 && spMissing[0].id === 'b', 'filterByChapterFilter: đặc biệt missing lọc đúng');
assert(filterByChapterFilter(spAll, 'all').length === 3, 'filterByChapterFilter: đặc biệt all trả đủ');

// ---------- countByChapterFilter: bộ thường + đặc biệt ----------
const s1 = mkSeries(
  3,
  [ch(1, 'owned'), ch(2, 'missing'), ch(3, 'owned')],
  [sp('a', 'owned'), sp('b', 'missing')],
);
assert(countByChapterFilter(s1, 'all') === 5, 'countByChapterFilter: all = 3 thường + 2 đặc biệt = 5');
assert(countByChapterFilter(s1, 'owned') === 3, 'countByChapterFilter: owned = 2 thường + 1 đặc biệt = 3');
assert(countByChapterFilter(s1, 'missing') === 2, 'countByChapterFilter: missing = 1 thường + 1 đặc biệt = 2');
assert(
  countByChapterFilter(s1, 'owned') + countByChapterFilter(s1, 'missing') === countByChapterFilter(s1, 'all'),
  'countByChapterFilter: owned + missing = all (tiêu chí rời nhau)',
);

// Số đếm khớp độ dài danh sách hiển thị cho từng chế độ.
const seriesMixed = mkSeries(
  4,
  [ch(1, 'owned'), ch(2, 'missing'), ch(3, 'owned', 2), ch(4, 'missing')],
  [sp('a', 'owned'), sp('b', 'missing'), sp('c', 'owned', 2)],
);
for (const filter of ['all', 'owned', 'missing'] as ChapterFilter[]) {
  const visibleRegular = filterByChapterFilter(seriesMixed.chapters, filter);
  const visibleSpecial = filterByChapterFilter(seriesMixed.specialChapters || [], filter);
  const expected = visibleRegular.length + visibleSpecial.length;
  assert(
    countByChapterFilter(seriesMixed, filter) === expected,
    `countByChapterFilter: ${filter} khớp danh sách hiển thị = ${expected}`,
  );
}

// ---------- countByChapterFilter: trường hợp biên ----------
const onlySpecial = mkSeries(0, [], [sp('a', 'owned'), sp('b', 'missing')]);
assert(countByChapterFilter(onlySpecial, 'all') === 2, 'countByChapterFilter: chỉ đặc biệt all = 2');
assert(countByChapterFilter(onlySpecial, 'owned') === 1, 'countByChapterFilter: chỉ đặc biệt owned = 1');
assert(countByChapterFilter(onlySpecial, 'missing') === 1, 'countByChapterFilter: chỉ đặc biệt missing = 1');
assert(filterByChapterFilter(onlySpecial.chapters, 'all').length === 0, 'filterByChapterFilter: chapters rỗng all = 0');

const empty = mkSeries(0, []);
assert(countByChapterFilter(empty, 'all') === 0, 'countByChapterFilter: bộ rỗng all = 0');
assert(countByChapterFilter(empty, 'owned') === 0, 'countByChapterFilter: bộ rỗng owned = 0');
assert(countByChapterFilter(empty, 'missing') === 0, 'countByChapterFilter: bộ rỗng missing = 0');

const onlyRegular = mkSeries(3, [ch(1, 'owned'), ch(2, 'owned'), ch(3, 'missing')]);
assert(countByChapterFilter(onlyRegular, 'all') === 3, 'countByChapterFilter: chỉ thường all = 3');
assert(countByChapterFilter(onlyRegular, 'owned') === 2, 'countByChapterFilter: chỉ thường owned = 2');
assert(countByChapterFilter(onlyRegular, 'missing') === 1, 'countByChapterFilter: chỉ thường missing = 1');

const undefinedSpecial = mkSeries(2, [ch(1, 'owned'), ch(2, 'missing')]);
assert(countByChapterFilter(undefinedSpecial, 'all') === 2, 'countByChapterFilter: specialChapters undefined all = 2');
assert(countByChapterFilter(undefinedSpecial, 'owned') === 1, 'countByChapterFilter: specialChapters undefined owned = 1');

// ---------- count >= 2 không ảnh hưởng (tiêu chí = status) ----------
const dupSeries = mkSeries(1, [ch(1, 'owned', 5)]);
assert(countByChapterFilter(dupSeries, 'owned') === 1, 'countByChapterFilter: tập bản trùng count 5 vẫn tính 1 tập');
assert(filterByChapterFilter(dupSeries.chapters, 'owned').length === 1, 'filterByChapterFilter: bản trùng không nhân bản');

// ---------- không mutate ----------
const before = JSON.stringify(regAll);
filterByChapterFilter(regAll, 'owned');
filterByChapterFilter(regAll, 'missing');
countByChapterFilter(mkSeries(2, regAll, spAll), 'owned');
assert(JSON.stringify(regAll) === before, 'filterByChapterFilter/countByChapterFilter: không mutate đầu vào');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
