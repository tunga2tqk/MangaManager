import type { ChapterStatus, MangaSeries } from '../types';
import {
  capMatches,
  findChapterMatches,
  normalizeQueryText,
  parseSearchQuery,
  type ChapterMatch,
  type SearchQuery,
} from '../utils/searchOps';
import { toggleChapterStatus } from '../utils/chapterOps';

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

function makeSeries(partial: Partial<MangaSeries> & { id: string }): MangaSeries {
  return {
    name: partial.id,
    totalChapters: 0,
    chapters: [],
    ...partial,
  } as MangaSeries;
}

function ch(number: number, status: ChapterStatus = 'missing') {
  return { number, status };
}

function parsedEq(p: SearchQuery | null, namePart: string, from: number, to: number): boolean {
  return p !== null && p.namePart === namePart && p.from === from && p.to === to;
}

// ---------- Dữ liệu mẫu ----------
const doremon1992 = makeSeries({
  id: 'doremon-1992',
  name: 'Doremon 1992',
  totalChapters: 3,
  chapters: [ch(1, 'owned'), ch(2, 'missing'), ch(3, 'owned')],
});
const doReMon = makeSeries({
  id: 'do-re-mon',
  name: 'Đô rê mon',
  totalChapters: 7,
  chapters: [ch(1), ch(2), ch(3), ch(4), ch(5, 'owned'), ch(6), ch(7)],
});
const conan = makeSeries({
  id: 'conan',
  name: 'Conan',
  totalChapters: 11,
  chapters: [ch(10, 'owned'), ch(11)],
});
const decimal = makeSeries({
  id: 'decimal',
  name: 'Thập phân',
  totalChapters: 1,
  chapters: [{ number: 5.5, status: 'missing' }],
});
const emptyGroup = makeSeries({ id: 'group', name: 'Nhóm lớn', isGroup: true });

const seriesList: MangaSeries[] = [doremon1992, doReMon, conan, decimal, emptyGroup];

function matchesFor(query: string): ChapterMatch[] {
  const parsed = parseSearchQuery(query);
  if (!parsed) return [];
  return findChapterMatches(seriesList, parsed, {
    nameMatches: (series) => normalizeQueryText(series.name).includes(parsed.namePart),
  });
}

// ---------- parseSearchQuery ----------
assert(parsedEq(parseSearchQuery('5'), '', 5, 5), 'parse "5" → 5');
assert(parsedEq(parseSearchQuery('tập 5'), '', 5, 5), 'parse "tập 5" → 5');
assert(parsedEq(parseSearchQuery('tap 5'), '', 5, 5), 'parse "tap 5" → 5');
assert(parsedEq(parseSearchQuery('t5'), '', 5, 5), 'parse "t5" → 5');
assert(parsedEq(parseSearchQuery('#5'), '', 5, 5), 'parse "#5" → 5');
assert(parsedEq(parseSearchQuery('Tên 5'), 'ten', 5, 5), 'parse "Tên 5" → namePart "ten", 5');
assert(parsedEq(parseSearchQuery('3-6'), '', 3, 6), 'parse "3-6" → 3..6');
assert(parsedEq(parseSearchQuery('3 - 6'), '', 3, 6), 'parse "3 - 6" → 3..6');
assert(parsedEq(parseSearchQuery('tập 3-6'), '', 3, 6), 'parse "tập 3-6" → 3..6');
assert(parsedEq(parseSearchQuery('6-3'), '', 3, 6), 'parse "6-3" → đảo thành 3..6');
assert(parseSearchQuery('0') === null, 'parse "0" → null (không hợp lệ)');
assert(parseSearchQuery('-1') === null, 'parse "-1" → null');
assert(parseSearchQuery('abc') === null, 'parse "abc" → null');
assert(parseSearchQuery('') === null, 'parse "" → null');
assert(parsedEq(parseSearchQuery('Doremon 1992'), 'doremon', 1992, 1992), 'parse "Doremon 1992" → namePart "doremon", 1992');
assert(parsedEq(parseSearchQuery('Doremon 3-6'), 'doremon', 3, 6), 'parse "Doremon 3-6" → namePart "doremon", 3..6');
assert(parseSearchQuery('1-502') === null, 'parse "1-502" → null (khoảng quá rộng)');
assert(parsedEq(parseSearchQuery('1-501'), '', 1, 501), 'parse "1-501" → 1..501 (chạm biên)');
assert(parsedEq(parseSearchQuery('5.5'), '', 5.5, 5.5), 'parse "5.5" → 5.5');
assert(parsedEq(parseSearchQuery('TẬP 5'), '', 5, 5), 'parse "TẬP 5" → 5 (hoa + dấu)');
assert(parsedEq(parseSearchQuery('Đô rê mon 5'), 'do re mon', 5, 5), 'parse "Đô rê mon 5" → namePart "do re mon", 5');
assert(parsedEq(parseSearchQuery('ten 3 - 6'), 'ten', 3, 6), 'parse "ten 3 - 6" → namePart "ten", 3..6');
assert(parsedEq(parseSearchQuery('ten 6-3'), 'ten', 3, 6), 'parse "ten 6-3" → đảo 3..6');
assert(parseSearchQuery('   ') === null, 'parse chuỗi chỉ khoảng trắng → null');
assert(parseSearchQuery('t') === null, 'parse "t" → null');
assert(parseSearchQuery('#') === null, 'parse "#" → null');
assert(parseSearchQuery('tập') === null, 'parse "tập" → null');
assert(parseSearchQuery('5-') === null, 'parse "5-" → null');
assert(parseSearchQuery('-5') === null, 'parse "-5" → null');
assert(parsedEq(parseSearchQuery('tập 5.5'), '', 5.5, 5.5), 'parse "tập 5.5" → 5.5');

// ---------- normalizeQueryText ----------
assert(normalizeQueryText('  Đô  rê MON ') === 'do re mon', 'normalizeQueryText bỏ dấu, hạ thường, gộp khoảng trắng');

// ---------- findChapterMatches ----------
const m5 = matchesFor('5');
assert(m5.length === 1 && m5[0].seriesId === 'do-re-mon' && m5[0].chapterNumber === 5, 'tìm "5" → đúng 1 tập (Đô rê mon tập 5)');
assert(m5[0].status === 'owned', 'tập 5 Đô rê mon trạng thái owned');

assert(matchesFor('Doremon 1992').length === 0, 'tên có số "Doremon 1992": parse được nhưng không có tập 1992');
assert(matchesFor('Đô rê mon 5').length === 1, 'tên bỏ dấu khớp tập: "Đô rê mon 5" → 1 kết quả');
const doremon2 = matchesFor('DOREMON 2');
assert(doremon2.length === 1 && doremon2[0].chapterNumber === 2, 'hoa/thường + tên chứa số: "DOREMON 2" → tập 2 Doremon 1992');
assert(matchesFor('99').length === 0, 'tập không tồn tại → không có kết quả');

const range36 = matchesFor('3-6');
assert(range36.length === 6, '"3-6" → 6 tập (Doremon ch3 + Đô rê mon 3,4,5,6 + Thập phân 5.5)');
assert(range36[0].seriesId === 'doremon-1992' && range36[0].chapterNumber === 3, 'thứ tự ổn định: tập đầu là Doremon 1992 tập 3');
assert(range36[range36.length - 1].seriesId === 'decimal' && range36[range36.length - 1].chapterNumber === 5.5, 'thứ tự ổn định: tập cuối là Thập phân 5.5 (khoảng bao hàm số thập phân)');

assert(matchesFor('1-2').length === 4, '"1-2" → 4 tập (chạm biên: Doremon 1,2 + Đô rê mon 1,2)');
const m55 = matchesFor('5.5');
assert(m55.length === 1 && m55[0].seriesId === 'decimal', '"5.5" → khớp tập thập phân');
assert(matchesFor('').length === 0, 'truy vấn rỗng → không có kết quả tập thường');

const emptyName = findChapterMatches(seriesList, { namePart: '', from: 5, to: 5 }, { nameMatches: () => false });
assert(emptyName.length === 1 && emptyName[0].chapterNumber === 5, 'namePart rỗng → xét mọi bộ (bỏ qua nameMatches)');

// ---------- capMatches ----------
const few: ChapterMatch[] = [
  { seriesId: 'a', chapterNumber: 1, status: 'missing' },
  { seriesId: 'b', chapterNumber: 2, status: 'owned' },
  { seriesId: 'c', chapterNumber: 3, status: 'missing' },
];
const fewCapped = capMatches(few, 50);
assert(fewCapped.shown.length === 3 && fewCapped.hiddenCount === 0, 'cap 50 với 3 mục → hiện đủ, hidden 0');

const many: ChapterMatch[] = Array.from({ length: 55 }, (_, i) => ({
  seriesId: 'wide',
  chapterNumber: i + 1,
  status: 'missing' as ChapterStatus,
}));
const manyCapped = capMatches(many, 50);
assert(manyCapped.shown.length === 50 && manyCapped.hiddenCount === 5, 'cap 50 với 55 mục → hiện 50, ẩn 5');
assert(manyCapped.shown[0] === many[0] && manyCapped.shown[49] === many[49], 'cap giữ thứ tự ổn định');

const exactCapped = capMatches(many.slice(0, 50), 50);
assert(exactCapped.shown.length === 50 && exactCapped.hiddenCount === 0, 'đúng 50 mục → hiện đủ, hidden 0');

// ---------- toggleChapterStatus ----------
const toggledOwned = toggleChapterStatus(conan, 11);
assert(toggledOwned !== null && toggledOwned?.chapters.find((c) => c.number === 11)?.status === 'owned', 'toggleChapterStatus: missing → owned');
assert(toggledOwned?.chapters.find((c) => c.number === 11)?.count === 1, 'toggleChapterStatus: owned có count = 1');

const toggledMissing = toggleChapterStatus(doremon1992, 1);
assert(toggledMissing?.chapters.find((c) => c.number === 1)?.status === 'missing', 'toggleChapterStatus: owned → missing');
assert(toggledMissing?.chapters.find((c) => c.number === 1)?.count === undefined, 'toggleChapterStatus: missing bỏ count');

assert(toggleChapterStatus(doReMon, 99) === null, 'toggleChapterStatus: tập không tồn tại → null (no-op)');

const toggled5 = toggleChapterStatus(doReMon, 5);
assert(toggled5?.chapters.find((c) => c.number === 6)?.status === 'missing', 'toggleChapterStatus: không đổi tập khác');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

