import type { Chapter, MangaSeries, SpecialChapter } from '../types';
import {
  buildChaptersForTotal,
  countOwnedChaptersDropped,
  countSeriesChapterStatus,
  formatOwnedOfTotal,
  parseTotalInput,
} from '../utils/seriesTotal';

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

function ch(number: number, status: Chapter['status'] = 'missing', tags?: string[]): Chapter {
  return tags === undefined ? { number, status } : { number, status, tags };
}

function sp(id: string, status: Chapter['status'] = 'missing', count?: number): SpecialChapter {
  return count === undefined ? { id, name: id, status } : { id, name: id, status, count };
}

function mkSeries(totalChapters: number, chapters: Chapter[], specialChapters?: SpecialChapter[]): MangaSeries {
  return { id: 's', name: 'S', totalChapters, chapters, specialChapters };
}

// Đối chiếu hành vi hiện tại của buildChaptersForTotal (giữ nguyên mọi trường tập cũ).
function inlineOld(existing: Chapter[] | undefined, total: number): Chapter[] {
  return Array.from({ length: total }, (_, i) => {
    const number = i + 1;
    const existingChapter = (existing ?? []).find((c) => c.number === number);
    if (existingChapter) return { ...existingChapter };
    return {
      number,
      status: 'missing',
      tags: [],
    };
  });
}

// ---------- parseTotalInput ----------
assert(parseTotalInput('') === 0, 'parseTotalInput: rỗng => 0');
assert(parseTotalInput('   ') === 0, 'parseTotalInput: chỉ khoảng trắng => 0');
assert(parseTotalInput('0') === 0, 'parseTotalInput: "0" => 0');
assert(parseTotalInput('00') === 0, 'parseTotalInput: "00" => 0');
assert(parseTotalInput('12') === 12, 'parseTotalInput: "12" => 12');
assert(parseTotalInput('012') === 12, 'parseTotalInput: "012" => 12');
assert(parseTotalInput('abc') === 0, 'parseTotalInput: "abc" => 0');
assert(parseTotalInput('-3') === 0, 'parseTotalInput: "-3" => 0');
assert(parseTotalInput('  7 ') === 7, 'parseTotalInput: "  7 " => 7');
assert(parseTotalInput('12345678901234567890') === 12345678901234567000, 'parseTotalInput: số lớn giữ parseInt (không đặt trần)');


// ---------- buildChaptersForTotal ----------
assert(JSON.stringify(buildChaptersForTotal(undefined, 0)) === '[]', 'buildChaptersForTotal: undefined + total 0 => []');
assert(JSON.stringify(buildChaptersForTotal([], 0)) === '[]', 'buildChaptersForTotal: rỗng + total 0 => []');
assert(
  buildChaptersForTotal(undefined, 3).length === 3 &&
    buildChaptersForTotal(undefined, 3).every((c) => c.status === 'missing' && JSON.stringify(c.tags) === '[]'),
  'buildChaptersForTotal: undefined + total 3 => 3 tập missing, tags []',
);

// Đối chiếu với logic inline cũ cho nhiều bộ dữ liệu mẫu (total >= 1).
const samples: { existing: Chapter[] | undefined; total: number }[] = [
  { existing: undefined, total: 3 },
  { existing: [], total: 2 },
  { existing: [ch(1, 'owned', ['a']), ch(2, 'missing')], total: 5 },
  {
    existing: [{ number: 1, status: 'owned', tags: ['a'] }, { number: 2, status: 'owned', tags: ['b'], count: 2 }],
    total: 2,
  },
  { existing: [ch(2, 'owned', ['x'])], total: 4 },
  { existing: [ch(1, 'owned', []), ch(2, 'missing'), ch(3, 'owned', ['c'])], total: 1 },
];
for (const sample of samples) {
  const got = buildChaptersForTotal(sample.existing, sample.total);
  const expected = inlineOld(sample.existing, sample.total);
  assert(
    JSON.stringify(got) === JSON.stringify(expected),
    `buildChaptersForTotal: giống logic inline cũ (existing=${sample.existing === undefined ? 'undefined' : sample.existing.length} tập, total=${sample.total})`,
  );
}

// Giữ trạng thái + tags tập cũ; tập mới mặc định missing/[].
const keep = buildChaptersForTotal([ch(1, 'owned', ['a']), ch(2, 'missing', ['b'])], 4);
assert(keep[0].status === 'owned' && JSON.stringify(keep[0].tags) === '["a"]', 'buildChaptersForTotal: giữ trạng thái + tags tập 1 cũ');
assert(keep[1].status === 'missing' && JSON.stringify(keep[1].tags) === '["b"]', 'buildChaptersForTotal: giữ trạng thái + tags tập 2 cũ');
assert(
  keep[2].status === 'missing' && keep[3].status === 'missing' && JSON.stringify(keep[2].tags) === '[]',
  'buildChaptersForTotal: tập mới 3,4 mặc định missing + tags []',
);

// Giữ count + tags khi number <= total (sửa lỗi mất dữ liệu).
const withCount = buildChaptersForTotal(
  [{ number: 1, status: 'owned', tags: ['a'], count: 3 }, { number: 2, status: 'missing', tags: ['b'] }],
  2,
);
assert(
  withCount[0].count === 3 && JSON.stringify(withCount[0].tags) === '["a"]',
  'buildChaptersForTotal: giữ count=3 + tags của tập cũ',
);
assert(
  withCount[1].count === undefined && JSON.stringify(withCount[1].tags) === '["b"]',
  'buildChaptersForTotal: tập cũ thiếu count giữ nguyên (undefined) + tags',
);

// Tăng total: giữ nguyên tập cũ (kể cả count), tập mới mặc định missing + tags [].
const grown = buildChaptersForTotal([{ number: 1, status: 'owned', tags: ['a'], count: 3 }], 3);
assert(
  grown.length === 3 && grown[0].count === 3 && grown[0].status === 'owned' &&
    grown[1].status === 'missing' && grown[1].count === undefined && JSON.stringify(grown[1].tags) === '[]',
  'buildChaptersForTotal: tăng total giữ count tập cũ, tập mới missing + tags []',
);

// Giảm total: chỉ giữ number <= total (giữ count), tập number > total bị cắt.
const shrunk = buildChaptersForTotal(
  [{ number: 1, status: 'owned', tags: ['a'], count: 3 }, { number: 2, status: 'owned', count: 2 }, { number: 3, status: 'owned' }],
  1,
);
assert(
  shrunk.length === 1 && shrunk[0].number === 1 && shrunk[0].count === 3 && JSON.stringify(shrunk[0].tags) === '["a"]',
  'buildChaptersForTotal: giảm total chỉ giữ number <= total, giữ count + tags',
);

// KHÔNG sửa mảng/đối tượng đầu vào.
const frozenInput: Chapter[] = [
  { number: 1, status: 'owned', tags: ['a'] },
];
const beforeJson = JSON.stringify(frozenInput);
buildChaptersForTotal(frozenInput, 2);
assert(JSON.stringify(frozenInput) === beforeJson, 'buildChaptersForTotal: không sửa mảng/đối tượng đầu vào');

// ---------- countOwnedChaptersDropped ----------
assert(countOwnedChaptersDropped(undefined, 3) === 0, 'countOwnedChaptersDropped: existing undefined => 0');
assert(countOwnedChaptersDropped([], 3) === 0, 'countOwnedChaptersDropped: existing rỗng => 0');
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'owned'), ch(3, 'missing')], 3) === 0,
  'countOwnedChaptersDropped: không mất (total 3) => 0',
);
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'owned'), ch(3, 'owned'), ch(4, 'missing')], 2) === 1,
  'countOwnedChaptersDropped: mất một phần (tập 3 owned, total 2) => 1',
);
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'owned')], 0) === 2,
  'countOwnedChaptersDropped: mất hết (total 0) => 2',
);
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'missing')], 0) === 1,
  'countOwnedChaptersDropped: total 0, tập "chưa có" không tính => 1',
);
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'owned')], -1) === 2,
  'countOwnedChaptersDropped: newTotal âm coi như 0 => 2',
);
assert(
  countOwnedChaptersDropped([ch(1, 'owned'), ch(2, 'owned')], Number.NaN) === 2,
  'countOwnedChaptersDropped: newTotal NaN coi như 0 => 2',
);

// ---------- formatOwnedOfTotal ----------
assert(formatOwnedOfTotal(0, 0) === 'Chưa có tập', 'formatOwnedOfTotal: 0/0 => Chưa có tập');
assert(formatOwnedOfTotal(0, 5) === '0/5 tập', 'formatOwnedOfTotal: 0 trên 5 => 0/5 tập');
assert(formatOwnedOfTotal(3, 10) === '3/10 tập', 'formatOwnedOfTotal: 3 trên 10 => 3/10 tập');
assert(formatOwnedOfTotal(1, -1) === 'Chưa có tập', 'formatOwnedOfTotal: trackedTotal âm => Chưa có tập');
assert(formatOwnedOfTotal(0, Number.NaN) === 'Chưa có tập', 'formatOwnedOfTotal: trackedTotal NaN => Chưa có tập');

// ---------- countSeriesChapterStatus ----------
assert(
  JSON.stringify(countSeriesChapterStatus(mkSeries(0, []))) === JSON.stringify({ all: 0, owned: 0, missing: 0 }),
  'countSeriesChapterStatus: bộ 0 tập => {0,0,0}',
);
assert(
  JSON.stringify(countSeriesChapterStatus(mkSeries(0, [], [sp('a', 'owned'), sp('b', 'missing')]))) ===
    JSON.stringify({ all: 2, owned: 1, missing: 1 }),
  'countSeriesChapterStatus: chỉ tập đặc biệt => {2,1,1}',
);
assert(
  JSON.stringify(
    countSeriesChapterStatus(mkSeries(3, [ch(1, 'owned'), ch(2, 'missing'), ch(3, 'owned')], [sp('a', 'owned')])),
  ) === JSON.stringify({ all: 4, owned: 3, missing: 1 }),
  'countSeriesChapterStatus: thường + đặc biệt => {4,3,1}',
);
assert(
  countSeriesChapterStatus(mkSeries(2, [{ number: 1, status: 'owned', count: 3 }, ch(2, 'missing')])).owned === 1,
  'countSeriesChapterStatus: tập bản trùng (count 3) vẫn tính 1 tập đã có',
);
const inv = countSeriesChapterStatus(
  mkSeries(
    5,
    [ch(1, 'owned'), ch(2, 'owned'), ch(3, 'missing'), ch(4, 'missing'), ch(5, 'missing')],
    [sp('a', 'owned'), sp('b', 'missing')],
  ),
);
assert(inv.all === 7 && inv.owned === 3 && inv.missing === 4 && inv.owned + inv.missing === inv.all, 'countSeriesChapterStatus: owned + missing = all');
assert(
  JSON.stringify(countSeriesChapterStatus(mkSeries(3, [ch(1, 'owned'), ch(2, 'owned'), ch(3, 'owned')]))) ===
    JSON.stringify({ all: 3, owned: 3, missing: 0 }),
  'countSeriesChapterStatus: toàn owned + specialChapters undefined => {3,3,0}',
);
assert(
  JSON.stringify(countSeriesChapterStatus(mkSeries(4, [ch(1, 'missing'), ch(2, 'missing'), ch(3, 'missing'), ch(4, 'missing')]))) ===
    JSON.stringify({ all: 4, owned: 0, missing: 4 }),
  'countSeriesChapterStatus: toàn missing => {4,0,4}',
);
assert(
  countSeriesChapterStatus(mkSeries(2, [ch(1, 'owned'), ch(2, 'missing')], [sp('a', 'owned', 2)])).owned === 2,
  'countSeriesChapterStatus: tập đặc biệt bản trùng (count 2) vẫn tính 1 tập đã có',
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
