import type { AttributeGroup, MangaSeries } from '../types';
import { buildRestoreList, mergeImportedSeries, parseImportJson, resolveRestoredHistory } from '../utils/importOps';
import { normalizeSeriesList } from '../utils/groupOps';
import { diffSeriesLists } from '../utils/opLog';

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

function missingChapters(count: number): { number: number; status: 'missing' }[] {
  return Array.from({ length: count }, (_, i) => ({ number: i + 1, status: 'missing' as const }));
}

// Cấu trúc xuất giống buildExportContent (AppDataContext.tsx): exportedAt, seriesList, attributeGroups.
// KHÔNG còn chứa history (đúng quyết định export không ghi lịch sử).
function buildExportJson(
  seriesList: MangaSeries[],
  attributeGroups: AttributeGroup[] = [],
): string {
  return JSON.stringify(
    { exportedAt: '2026-11-12T00:00:00.000Z', seriesList, attributeGroups },
    null,
    2,
  );
}

// ---- Bốn kiểu bộ do app tự tạo (đúng cấu trúc handleSaveSeries / computeCreateGroup) ----

// 1. Bộ thường vừa tạo qua form: id=generateId(), name, totalChapters, tags: [],
//    chapters đủ số tập (mọi tập 'missing'), KHÔNG có specialChapters/parentId/isGroup/ảnh.
const regularEmpty: MangaSeries = {
  id: 'series-reg-empty',
  name: 'One Piece',
  totalChapters: 3,
  tags: [],
  chapters: [
    { number: 1, status: 'missing', tags: [] },
    { number: 2, status: 'missing', tags: [] },
    { number: 3, status: 'missing', tags: [] },
  ],
};

// 2. Bộ thường có tập (đã sở hữu): giống trên nhưng vài tập owned + tags.
const regularOwned: MangaSeries = {
  id: 'series-reg-owned',
  name: 'Naruto',
  totalChapters: 2,
  tags: ['ninja'],
  chapters: [
    { number: 1, status: 'owned', tags: [] },
    { number: 2, status: 'missing', tags: [] },
  ],
};

// 3. Bộ lớn rỗng (computeCreateGroup): totalChapters 0, chapters [], isGroup true, parentId null, KHÔNG có tags.
const emptyGroup: MangaSeries = {
  id: 'biggroup-empty',
  name: 'Tủ truyện',
  totalChapters: 0,
  chapters: [],
  isGroup: true,
  parentId: null,
};

// 4. Bộ con trong bộ lớn (bộ thường được moveIntoGroup): thêm parentId trỏ bộ lớn.
const childInGroup: MangaSeries = {
  id: 'series-child',
  name: 'Conan',
  totalChapters: 1,
  tags: [],
  chapters: [{ number: 1, status: 'missing', tags: [] }],
  parentId: 'biggroup-empty',
};

// Round-trip thật: dựng bộ mới → JSON.stringify theo cấu trúc buildExportContent →
// parseImportJson → mergeImportedSeries vào danh sách đã xóa bộ đó.
function roundTrip(series: MangaSeries, currentAfterDelete: MangaSeries[], label: string) {
  const parsed = parseImportJson(buildExportJson([series]));
  assert(parsed.skipped.length === 0, `${label}: skipped rỗng`);
  assert(parsed.list.length === 1, `${label}: parse đúng 1 bộ`);
  assert(parsed.list[0].id === series.id, `${label}: id giữ nguyên sau parse`);
  const merged = mergeImportedSeries(currentAfterDelete, parsed.list);
  const restored = merged.list.find((s) => s.id === series.id);
  assert(!!restored, `${label}: xuất hiện lại sau trộn`);
  assert(restored?.name === series.name, `${label}: tên giữ nguyên`);
  return merged;
}

const rtEmpty = roundTrip(regularEmpty, [], 'round-trip bộ thường chưa có tập');
assert(rtEmpty.list[0].chapters.length === 3, 'round-trip bộ thường: giữ 3 tập');
assert(
  rtEmpty.list[0].chapters.every((c) => c.status === 'missing'),
  'round-trip bộ thường: mọi tập vẫn missing',
);

const rtOwned = roundTrip(regularOwned, [], 'round-trip bộ có tập');
assert(
  rtOwned.list[0].chapters.find((c) => c.number === 1)?.status === 'owned',
  'round-trip bộ có tập: giữ trạng thái owned',
);

const rtGroup = roundTrip(emptyGroup, [], 'round-trip bộ lớn rỗng');
assert(rtGroup.list[0].isGroup === true, 'round-trip bộ lớn: isGroup true giữ nguyên');
assert(rtGroup.list[0].parentId === null, 'round-trip bộ lớn: parentId null giữ nguyên');

const rtChild = roundTrip(childInGroup, [emptyGroup], 'round-trip bộ con trong bộ lớn');
assert(
  rtChild.list.find((s) => s.id === 'series-child')?.parentId === 'biggroup-empty',
  'round-trip bộ con: parentId giữ nguyên khi bộ lớn còn',
);

// ---- Trộn vào danh sách rỗng ----
const mergeIntoEmpty = mergeImportedSeries([], [regularEmpty, regularOwned]);
assert(mergeIntoEmpty.list.length === 2, 'trộn vào danh sách rỗng: đủ 2 bộ');
assert(mergeIntoEmpty.added === 2 && mergeIntoEmpty.updated === 0, 'trộn vào danh sách rỗng: added 2, updated 0');

// ---- Bộ có ở cả hai bên: giữ ảnh cũ khi file thiếu ----
const existingWithImages: MangaSeries = {
  id: 'series-img',
  name: 'Dragon Ball',
  totalChapters: 1,
  tags: [],
  chapters: [{ number: 1, status: 'missing', tags: [] }],
  coverImageUri: 'file://cover-old.jpg',
  galleryImageUris: ['file://g1.jpg', 'file://g2.jpg'],
};
const importedNoImages: MangaSeries = {
  id: 'series-img',
  name: 'Dragon Ball',
  totalChapters: 1,
  tags: [],
  chapters: [{ number: 1, status: 'missing', tags: [] }],
};
const mergeKeep = mergeImportedSeries([existingWithImages], [importedNoImages]);
assert(
  mergeKeep.added === 0 && mergeKeep.updated === 0 && mergeKeep.unchanged === 1,
  'bộ có ở cả hai (đổi hành vi): nội dung giống hệt nên unchanged 1',
);
assert(mergeKeep.list[0].coverImageUri === 'file://cover-old.jpg', 'bộ có ở cả hai: giữ ảnh bìa cũ khi file thiếu');
assert(
  JSON.stringify(mergeKeep.list[0].galleryImageUris) === JSON.stringify(['file://g1.jpg', 'file://g2.jpg']),
  'bộ có ở cả hai: giữ gallery cũ khi file thiếu',
);

// ---- Trùng tên khác hoa/thường (CỐ Ý ĐỔI hành vi): id khác nhau không còn khớp theo tên ----
const caseA = makeSeries({ id: 'case-a', name: 'One Piece' });
const caseB = makeSeries({ id: 'case-b', name: 'one piece' });
const mergeCase = mergeImportedSeries([caseA], [caseB]);
assert(mergeCase.added === 1 && mergeCase.updated === 0, 'trùng tên khác hoa/thường (đổi hành vi): không thay thế, thêm mới');
assert(mergeCase.list.length === 2, 'trùng tên khác hoa/thường (đổi hành vi): cả hai bộ tồn tại');

// ---- Bộ lớn kèm con ----
const mergeGroup = mergeImportedSeries([], [emptyGroup, childInGroup]);
assert(mergeGroup.list.length === 2, 'bộ lớn kèm con: cả 2 xuất hiện');
assert(
  mergeGroup.list.find((s) => s.id === 'series-child')?.parentId === 'biggroup-empty',
  'bộ lớn kèm con: con giữ parentId',
);

// ---- Mục hỏng giữa file không làm mất mục tốt ----
const parsedBroken = parseImportJson(
  JSON.stringify({
    seriesList: [
      { id: 'g1', name: 'Good 1', totalChapters: 0, chapters: [] },
      { id: 'bad', totalChapters: 0, chapters: [] },
      { id: 'g2', name: 'Good 2', totalChapters: 0, chapters: [] },
    ],
  }),
);
assert(parsedBroken.list.length === 2, 'mục hỏng giữa file: giữ 2 mục tốt');
assert(parsedBroken.skipped.length === 1, 'mục hỏng giữa file: ghi đúng 1 mục bỏ');
assert(
  parsedBroken.skipped[0].index === 1 && parsedBroken.skipped[0].reason.includes('name'),
  'mục hỏng giữa file: index 1 và lý do đúng',
);
const mergedBroken = mergeImportedSeries([], parsedBroken.list);
assert(
  mergedBroken.list.some((s) => s.id === 'g1') && mergedBroken.list.some((s) => s.id === 'g2'),
  'mục hỏng giữa file: mục tốt vẫn trộn được',
);

// ---- File toàn mục hỏng ----
let allBrokenThrew = false;
try {
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'bad', totalChapters: 0 }, { totalChapters: 0 }] }));
} catch {
  allBrokenThrew = true;
}
assert(allBrokenThrew, 'file toàn mục hỏng: ném lỗi');

// ---- JSON không phải object ----
let numThrew = false;
try {
  parseImportJson('42');
} catch {
  numThrew = true;
}
assert(numThrew, 'JSON không phải object (số): ném lỗi');

let strThrew = false;
try {
  parseImportJson('"hello"');
} catch {
  strThrew = true;
}
assert(strThrew, 'JSON không phải object (chuỗi): ném lỗi');

let nullThrew = false;
try {
  parseImportJson('null');
} catch {
  nullThrew = true;
}
assert(nullThrew, 'JSON không phải object (null): ném lỗi');

// ---- seriesList không phải mảng ----
let slStrThrew = false;
try {
  parseImportJson(JSON.stringify({ seriesList: 'abc' }));
} catch {
  slStrThrew = true;
}
assert(slStrThrew, 'seriesList không phải mảng (chuỗi): ném lỗi');

let slNumThrew = false;
try {
  parseImportJson(JSON.stringify({ seriesList: 123 }));
} catch {
  slNumThrew = true;
}
assert(slNumThrew, 'seriesList không phải mảng (số): ném lỗi');

// ---- Mảng JSON gốc ----
const parsedArr = parseImportJson(
  JSON.stringify([
    { id: 'g1', name: 'Good 1', totalChapters: 0, chapters: [] },
    { id: 'g2', name: 'Good 2', totalChapters: 0, chapters: [] },
  ]),
);
assert(parsedArr.list.length === 2, 'mảng JSON gốc: parse đủ 2 bộ');

// ---- Object đơn có name ----
const parsedSingle = parseImportJson(JSON.stringify({ name: 'Solo', totalChapters: 0, chapters: [] }));
assert(parsedSingle.list.length === 1 && parsedSingle.list[0].name === 'Solo', 'object đơn có name: parse 1 bộ');

// ---- Fallback mảng đầu tiên ----
const parsedFirstKey = parseImportJson(
  JSON.stringify({ items: [{ id: 'g1', name: 'Good 1', totalChapters: 0, chapters: [] }], note: 'x' }),
);
assert(parsedFirstKey.list.length === 1 && parsedFirstKey.list[0].id === 'g1', 'fallback mảng đầu tiên: lấy items');

// ---- Reconstruct từ ownedChapters ----
const parsedOwned = parseImportJson(
  JSON.stringify({ seriesList: [{ name: 'Rebuild', totalChapters: 3, ownedChapters: '1,3' }] }),
);
const rebuilt = parsedOwned.list[0];
assert(rebuilt.chapters.length === 3, 'reconstruct ownedChapters: đủ 3 tập');
assert(rebuilt.chapters.find((c) => c.number === 1)?.status === 'owned', 'reconstruct ownedChapters: tập 1 owned');
assert(rebuilt.chapters.find((c) => c.number === 2)?.status === 'missing', 'reconstruct ownedChapters: tập 2 missing');

// ---- Fallback name từ title ----
const parsedTitle = parseImportJson(JSON.stringify({ seriesList: [{ title: 'Tiêu đề', totalChapters: 1 }] }));
assert(parsedTitle.list[0].name === 'Tiêu đề', 'fallback title: lấy name từ title');

// ---- Item chỉ có seriesName bị bỏ (validItems không kiểm seriesName) ----
const parsedSeriesName = parseImportJson(
  JSON.stringify({ seriesList: [{ seriesName: 'Chỉ seriesName', totalChapters: 1 }, { name: 'OK', totalChapters: 1 }] }),
);
assert(parsedSeriesName.list.length === 1, 'item chỉ có seriesName: bị bỏ (validItems không kiểm seriesName)');
assert(
  parsedSeriesName.skipped.length === 1 && parsedSeriesName.skipped[0].name === 'Chỉ seriesName',
  'item chỉ có seriesName: ghi đúng tên mục bỏ',
);

// ---- CỐ Ý ĐỔI HÀNH VI (từ "trùng tên khác id THAY THẾ" sang "không bao giờ mất bộ") ----
// Trùng tên + khác id + id gốc: không còn dồn chung; cả hai tồn tại.
const dupA = makeSeries({ id: 'dup-a', name: 'Truyện trùng' });
const dupB = makeSeries({ id: 'dup-b', name: 'Truyện trùng' });
const mergedDup = mergeImportedSeries([dupA], [dupB]);
assert(mergedDup.list.length === 2, 'trùng tên khác id (đổi hành vi): cả hai bộ tồn tại, không mất bộ');
assert(mergedDup.added === 1 && mergedDup.updated === 0, 'trùng tên khác id (đổi hành vi): thêm mới 1, không thay thế');

// ---- ĐÚNG CA LỖI THẬT: app có Test A (id a, 15 tập); file có Test B (id b, 2 tập) + Test A (id a) ----
const srcA = makeSeries({ id: 'a', name: 'Test', totalChapters: 15, chapters: missingChapters(15) });
const srcB = makeSeries({ id: 'b', name: 'Test', totalChapters: 2, chapters: missingChapters(2) });
// App đã có Test A (cùng cấu trúc như khi export/import lại).
const appTestA = parseImportJson(buildExportJson([srcA])).list[0];
const fileParsed = parseImportJson(buildExportJson([srcB, srcA]));
assert(fileParsed.generatedIds.size === 0, 'ca lỗi thật: file có id gốc → generatedIds rỗng');
const realMerged = mergeImportedSeries([appTestA], fileParsed.list, fileParsed.generatedIds);
assert(realMerged.list.length === 2, 'ca lỗi thật: có CẢ HAI bộ sau trộn');
assert(
  realMerged.added === 1 && realMerged.updated === 0 && realMerged.unchanged === 1,
  'ca lỗi thật: added 1, unchanged 1',
);
assert(realMerged.list.find((s) => s.id === 'a')?.totalChapters === 15, 'ca lỗi thật: A giữ 15 tập');
assert(realMerged.list.find((s) => s.id === 'b')?.totalChapters === 2, 'ca lỗi thật: B có 2 tập');

// ---- Hai bộ trùng tên trong file, app rỗng: cả hai được thêm ----
const twoSameFile = parseImportJson(
  buildExportJson([makeSeries({ id: 's1', name: 'Giống nhau' }), makeSeries({ id: 's2', name: 'Giống nhau' })]),
);
const mergedTwoSame = mergeImportedSeries([], twoSameFile.list, twoSameFile.generatedIds);
assert(
  mergedTwoSame.list.length === 2 && mergedTwoSame.added === 2,
  'hai bộ trùng tên trong file, app rỗng: cả hai được thêm',
);
assert(
  mergedTwoSame.list.some((s) => s.id === 's1') && mergedTwoSame.list.some((s) => s.id === 's2'),
  'hai bộ trùng tên trong file: giữ đủ hai id',
);

// Hai bộ trùng tên trong file KHÔNG có id gốc: cũng thêm cả hai (không dồn chung).
const twoSameNoId = parseImportJson(
  JSON.stringify({ seriesList: [{ name: 'Trùng không id' }, { name: 'Trùng không id' }] }),
);
assert(twoSameNoId.generatedIds.size === 2, 'hai bộ trùng tên không id: 2 id tự sinh');
const mergedTwoSameNoId = mergeImportedSeries([], twoSameNoId.list, twoSameNoId.generatedIds);
assert(
  mergedTwoSameNoId.list.length === 2 && mergedTwoSameNoId.added === 2,
  'hai bộ trùng tên không id, app rỗng: cả hai được thêm',
);

// ---- Id khớp nhưng tên khác (đã đổi tên sau khi sao lưu): bản trong file thay bản trong app ----
const renamedApp = makeSeries({ id: 'r1', name: 'Tên cũ' });
const renamedFile = makeSeries({ id: 'r1', name: 'Tên mới' });
const mergedRenamed = mergeImportedSeries([renamedApp], [renamedFile]);
assert(mergedRenamed.list.length === 1 && mergedRenamed.updated === 1, 'id khớp tên khác: thay bản trong app (updated 1)');
assert(mergedRenamed.list[0].name === 'Tên mới', 'id khớp tên khác: tên file thắng');

// ---- Mục không có id gốc khớp tên: dùng id bộ có sẵn, không nhân đôi ----
const singleApp = makeSeries({
  id: 'keep',
  name: 'Solo',
  totalChapters: 1,
  chapters: [{ number: 1, status: 'missing' }],
});
const singleNoId = parseImportJson(JSON.stringify({ seriesList: [{ name: 'Solo', totalChapters: 5 }] }));
assert(singleNoId.generatedIds.size === 1, 'mục không id: 1 id tự sinh');
const mergedSingleNoId = mergeImportedSeries([singleApp], singleNoId.list, singleNoId.generatedIds);
assert(mergedSingleNoId.list.length === 1, 'mục không id khớp tên: không nhân đôi');
assert(mergedSingleNoId.list[0].id === 'keep', 'mục không id khớp tên: dùng id bộ có sẵn');
assert(mergedSingleNoId.list[0].totalChapters === 5, 'mục không id khớp tên: nội dung file thắng');

// ---- Hai mục không id cùng tên khớp lần lượt hai bộ trùng tên (mỗi bộ một lần), mục thứ ba thêm mới ----
const appDup1 = makeSeries({ id: 'dup1', name: 'Trùng', totalChapters: 1, chapters: [{ number: 1, status: 'missing' }] });
const appDup2 = makeSeries({
  id: 'dup2',
  name: 'Trùng',
  totalChapters: 2,
  chapters: [{ number: 1, status: 'missing' }, { number: 2, status: 'missing' }],
});
const threeNoId = parseImportJson(
  JSON.stringify({
    seriesList: [{ name: 'Trùng', totalChapters: 10 }, { name: 'Trùng', totalChapters: 20 }, { name: 'Trùng', totalChapters: 30 }],
  }),
);
assert(threeNoId.generatedIds.size === 3, 'ba mục không id: 3 id tự sinh');
const mergedThreeNoId = mergeImportedSeries([appDup1, appDup2], threeNoId.list, threeNoId.generatedIds);
assert(mergedThreeNoId.list.length === 3, 'ba mục không id: không nhân đôi, mục thứ ba thêm mới');
assert(mergedThreeNoId.list.find((s) => s.id === 'dup1')?.totalChapters === 10, 'mục không id 1 khớp dup1 (mỗi bộ một lần)');
assert(mergedThreeNoId.list.find((s) => s.id === 'dup2')?.totalChapters === 20, 'mục không id 2 khớp dup2');
assert(mergedThreeNoId.added === 1 && mergedThreeNoId.updated === 2, 'ba mục không id: added 1, updated 2');

// ---- Quan hệ cha-con ----
const parentSeries = makeSeries({ id: 'g', name: 'Bộ lớn', totalChapters: 0, chapters: [], isGroup: true });
const childSeries = makeSeries({ id: 'c', name: 'Con', parentId: 'g' });
const mergedPC = mergeImportedSeries([parentSeries, childSeries], [parentSeries, childSeries]);
assert(mergedPC.list.find((s) => s.id === 'c')?.parentId === 'g', 'cha-con: id khớp giữ nguyên parentId');
const mergedPC2 = mergeImportedSeries([], [parentSeries, childSeries]);
assert(mergedPC2.list.find((s) => s.id === 'c')?.parentId === 'g', 'cha-con: con trỏ bộ lớn vừa thêm vẫn đúng');

// ---- Round-trip bốn kiểu, kể cả khi trùng tên với bộ có sẵn ----
const sameNameExisting = [
  makeSeries({ id: 'x1', name: 'One Piece' }),
  makeSeries({ id: 'x2', name: 'Naruto' }),
  makeSeries({ id: 'x3', name: 'Tủ truyện' }),
  makeSeries({ id: 'x4', name: 'Conan' }),
];
const mergedSameName = mergeImportedSeries(sameNameExisting, [regularEmpty, regularOwned, emptyGroup, childInGroup]);
assert(mergedSameName.list.length === 8, 'round-trip trùng tên khác id: cả 8 bộ tồn tại');
assert(mergedSameName.added === 4, 'round-trip trùng tên khác id: thêm đủ 4 bộ');
assert(
  mergedSameName.list.find((s) => s.id === 'series-child')?.parentId === 'biggroup-empty',
  'round-trip trùng tên khác id: parentId của con vẫn đúng',
);

// ---- Trộn cùng một file hai lần liên tiếp ----
const doubleFile = buildExportJson([regularEmpty, regularOwned]);
const doubleParsed1 = parseImportJson(doubleFile);
const doubleMerge1 = mergeImportedSeries([], doubleParsed1.list, doubleParsed1.generatedIds);
const doubleParsed2 = parseImportJson(doubleFile);
const doubleMerge2 = mergeImportedSeries(doubleMerge1.list, doubleParsed2.list, doubleParsed2.generatedIds);
assert(doubleMerge2.added === 0, 'trộn 2 lần: lần 2 added 0');
assert(doubleMerge2.updated === 0, 'trộn 2 lần: lần 2 updated 0');
assert(doubleMerge2.unchanged === 2, 'trộn 2 lần: lần 2 mọi bộ unchanged');
assert(diffSeriesLists(doubleMerge1.list, doubleMerge2.list).length === 0, 'trộn 2 lần: diff rỗng → record trả false');

// =====================================================================
// VỊ TRÍ CHÈN BỘ THÊM MỚI (bộ bị xóa quay lại gần vị trí cũ, không đẩy cuối)
// =====================================================================

const posIds = (list: MangaSeries[]) => list.map((s) => s.id).join(',');

// ---- 1. Ca thật: file [Test B, Test A], app chỉ còn Test A (B đã bị xóa khỏi vị trí 0). ----
const realPosA = makeSeries({ id: 'pos-real-a', name: 'Test A', totalChapters: 15, chapters: missingChapters(15) });
const realPosB = makeSeries({ id: 'pos-real-b', name: 'Test B', totalChapters: 2, chapters: missingChapters(2) });
const realPosMerged = mergeImportedSeries([realPosA], [realPosB, realPosA]);
assert(realPosMerged.added === 1 && realPosMerged.updated === 0 && realPosMerged.unchanged === 1, 'vị trí ca thật: added 1 / updated 0 / unchanged 1');
assert(realPosMerged.list[0].id === 'pos-real-b', 'vị trí ca thật: B (đã xóa khỏi đầu) về chỉ số 0');
assert(realPosMerged.list[1].id === 'pos-real-a', 'vị trí ca thật: A vẫn nằm sau B');

// ---- 2. Bộ bị xóa ở giữa danh sách: về ngay sau bộ đứng trước nó trong file. ----
const midA = makeSeries({ id: 'pos-mid-a', name: 'A' });
const midB = makeSeries({ id: 'pos-mid-b', name: 'B' });
const midC = makeSeries({ id: 'pos-mid-c', name: 'C' });
const midMerged = mergeImportedSeries([midA, midC], [midA, midB, midC]);
assert(posIds(midMerged.list) === 'pos-mid-a,pos-mid-b,pos-mid-c', 'vị trí: bộ bị xóa ở giữa về ngay sau bộ đứng trước trong file');

// ---- 3. Bộ bị xóa ở cuối: ở cuối. ----
const endMerged = mergeImportedSeries([midA, midB], [midA, midB, midC]);
assert(posIds(endMerged.list) === 'pos-mid-a,pos-mid-b,pos-mid-c', 'vị trí: bộ bị xóa ở cuối nằm cuối danh sách');

// ---- 4. Nhiều bộ liền nhau bị xóa: giữ đúng thứ tự file. ----
const chainA = makeSeries({ id: 'pos-chain-a', name: 'A' });
const chainB = makeSeries({ id: 'pos-chain-b', name: 'B' });
const chainC = makeSeries({ id: 'pos-chain-c', name: 'C' });
const chainD = makeSeries({ id: 'pos-chain-d', name: 'D' });
const chainMerged = mergeImportedSeries([chainA], [chainA, chainB, chainC, chainD]);
assert(posIds(chainMerged.list) === 'pos-chain-a,pos-chain-b,pos-chain-c,pos-chain-d', 'vị trí: nhiều bộ liền nhau bị xóa giữ đúng thứ tự file');

// ---- 5. Danh sách app rỗng: đúng thứ tự file. ----
const emptyOrder = [chainA, chainB, chainC, chainD];
const emptyOrderMerged = mergeImportedSeries([], emptyOrder);
assert(posIds(emptyOrderMerged.list) === 'pos-chain-a,pos-chain-b,pos-chain-c,pos-chain-d', 'vị trí: app rỗng giữ đúng thứ tự file');

// ---- 6. App có bộ thừa (không có trong file) xen giữa: bộ thừa giữ nguyên chỗ, thứ tự tương đối không đổi. ----
const extraA = makeSeries({ id: 'pos-extra-a', name: 'A' });
const extraB = makeSeries({ id: 'pos-extra-b', name: 'B' });
const extraC = makeSeries({ id: 'pos-extra-c', name: 'C' });
const extraX = makeSeries({ id: 'pos-extra-x', name: 'Thừa giữa' });
const extraY = makeSeries({ id: 'pos-extra-y', name: 'Thừa cuối' });
const extraMerged = mergeImportedSeries([extraA, extraX, extraC, extraY], [extraA, extraB, extraC]);
assert(
  posIds(extraMerged.list) === 'pos-extra-a,pos-extra-b,pos-extra-x,pos-extra-c,pos-extra-y',
  'vị trí: bộ thừa giữ nguyên chỗ, B chen ngay sau A (thứ tự tương đối bộ đã có không đổi)',
);

// ---- 7. Bộ con bị xóa: chèn ngay sau anh chị em đứng trước (cùng parentId). ----
const childG = makeSeries({ id: 'pos-child-g', name: 'Bộ lớn', isGroup: true, totalChapters: 0, chapters: [] });
const childC1 = makeSeries({ id: 'pos-child-c1', name: 'Con 1', parentId: 'pos-child-g' });
const childC2 = makeSeries({ id: 'pos-child-c2', name: 'Con 2', parentId: 'pos-child-g' });
const childAfterMerged = mergeImportedSeries([childG, childC1], [childG, childC1, childC2]);
assert(posIds(childAfterMerged.list) === 'pos-child-g,pos-child-c1,pos-child-c2', 'vị trí: con bị xóa về ngay sau anh chị em đứng trước (cùng parentId)');

// ---- 8. Bộ con bị xóa ở trước: chèn trước anh chị em đứng sau (cùng parentId). ----
const childBeforeMerged = mergeImportedSeries([childG, childC2], [childG, childC1, childC2]);
assert(posIds(childBeforeMerged.list) === 'pos-child-g,pos-child-c1,pos-child-c2', 'vị trí: con bị xóa ở trước về trước anh chị em đứng sau');

// ---- 9. Con duy nhất bị xóa: chèn ngay sau bộ lớn. ----
const childOnlyMerged = mergeImportedSeries([childG], [childG, childC1]);
assert(posIds(childOnlyMerged.list) === 'pos-child-g,pos-child-c1', 'vị trí: con duy nhất bị xóa về ngay sau bộ lớn');

// ---- 10. Bộ đứng trước khớp theo tên (id tự sinh): vẫn dùng resolvedId (id bộ có sẵn) làm mốc. ----
const nameKeep = makeSeries({ id: 'pos-name-keep', name: 'Tên khớp', totalChapters: 1, chapters: [{ number: 1, status: 'missing' }] });
const nameOther = makeSeries({ id: 'pos-name-other', name: 'Bộ khác' });
const nameParsed = parseImportJson(
  JSON.stringify({ seriesList: [{ name: 'Tên khớp', totalChapters: 1 }, { name: 'Mới', totalChapters: 2 }] }),
);
const nameMerged = mergeImportedSeries([nameKeep, nameOther], nameParsed.list, nameParsed.generatedIds);
assert(nameMerged.list.length === 3, 'vị trí: khớp tên (id tự sinh) + thêm mới đủ 3 bộ');
assert(
  nameMerged.list[0].id === 'pos-name-keep' &&
    nameMerged.list[1].id === nameParsed.list[1].id &&
    nameMerged.list[2].id === 'pos-name-other',
  'vị trí: bộ mới chen ngay sau bộ khớp theo tên (dùng resolvedId = id bộ có sẵn)',
);

// ---- 11. Bộ gốc không có anh chị em: chèn chỉ số 0. ----
const loneA = makeSeries({ id: 'pos-lone-a', name: 'A cũ' });
const loneB = makeSeries({ id: 'pos-lone-b', name: 'B cũ' });
const loneNew = makeSeries({ id: 'pos-lone-new', name: 'Bộ mới' });
const loneMerged = mergeImportedSeries([loneA, loneB], [loneNew]);
assert(loneMerged.added === 1 && loneMerged.list[0].id === 'pos-lone-new', 'vị trí: bộ gốc không có anh chị em chèn đầu danh sách (chỉ số 0)');

// ---- 12. Trộn cùng file lần hai: no-op, thứ tự ổn định. ----
const stableFile = buildExportJson([chainA, chainB, chainC, chainD]);
const stableP1 = parseImportJson(stableFile);
const stableM1 = mergeImportedSeries([], stableP1.list, stableP1.generatedIds);
const stableP2 = parseImportJson(stableFile);
const stableM2 = mergeImportedSeries(stableM1.list, stableP2.list, stableP2.generatedIds);
assert(stableM2.added === 0 && stableM2.updated === 0 && stableM2.unchanged === 4, 'vị trí: trộn lần hai no-op (added 0 / updated 0 / unchanged 4)');
assert(diffSeriesLists(stableM1.list, stableM2.list).length === 0, 'vị trí: trộn lần hai diff rỗng, thứ tự ổn định');

// ---- 13. added/updated/unchanged giống hệt trước khi đổi (so với ca cũ). ----
const countA = makeSeries({ id: 'pos-count-a', name: 'A', totalChapters: 3, chapters: missingChapters(3) });
const countB = makeSeries({ id: 'pos-count-b', name: 'B' });
const countMerged = mergeImportedSeries([countA], [countA, countB]);
assert(countMerged.added === 1 && countMerged.updated === 0 && countMerged.unchanged === 1, 'vị trí: added/updated/unchanged giữ nguyên như cũ (1/0/1)');

// ---- 14. Nhiều con liền nhau bị xóa trong cùng bộ lớn: giữ đúng thứ tự file. ----
const ccG = makeSeries({ id: 'pos-cc-g', name: 'Bộ lớn', isGroup: true, totalChapters: 0, chapters: [] });
const cc1 = makeSeries({ id: 'pos-cc-1', name: 'Con 1', parentId: 'pos-cc-g' });
const cc2 = makeSeries({ id: 'pos-cc-2', name: 'Con 2', parentId: 'pos-cc-g' });
const cc3 = makeSeries({ id: 'pos-cc-3', name: 'Con 3', parentId: 'pos-cc-g' });
const ccMerged = mergeImportedSeries([ccG], [ccG, cc1, cc2, cc3]);
assert(posIds(ccMerged.list) === 'pos-cc-g,pos-cc-1,pos-cc-2,pos-cc-3', 'vị trí: nhiều con liền nhau bị xóa giữ đúng thứ tự file');

// ---- buildRestoreList (khôi phục thay thế từ Google Sheets) ----
function withoutImages(s: MangaSeries): MangaSeries {
  const { coverImageUri, galleryImageUris, ...rest } = s;
  return rest;
}

// 1. Ảnh bìa + ảnh thư viện được giữ theo id khi sao lưu thiếu ảnh.
const brImg = makeSeries({ id: 'br-img', name: 'Có ảnh', coverImageUri: 'cover://a', galleryImageUris: ['g1', 'g2'] });
const brImgRes = buildRestoreList([brImg], [withoutImages(brImg)]);
assert(brImgRes.list.length === 1 && brImgRes.list[0].coverImageUri === 'cover://a', 'buildRestoreList: giữ ảnh bìa theo id');
assert((brImgRes.list[0].galleryImageUris ?? []).join(',') === 'g1,g2', 'buildRestoreList: giữ ảnh thư viện theo id');
assert(brImgRes.imagesCarried === 1 && brImgRes.unchanged === 1 && brImgRes.removed === 0 && brImgRes.added === 0, 'buildRestoreList: giữ ảnh đếm đúng');

// 2. Ảnh trong sao lưu (nếu có) thắng ảnh cũ.
const brWinCur = makeSeries({ id: 'br-win', name: 'Ảnh mới thắng', coverImageUri: 'old-cover', galleryImageUris: ['old-g'] });
const brWinRes = { ...makeSeries({ id: 'br-win', name: 'Ảnh mới thắng' }), coverImageUri: 'new-cover', galleryImageUris: ['new-g'] };
const brWin = buildRestoreList([brWinCur], [brWinRes]);
assert(brWin.list[0].coverImageUri === 'new-cover' && (brWin.list[0].galleryImageUris ?? []).join(',') === 'new-g', 'buildRestoreList: ảnh sao lưu thắng ảnh cũ');
assert(brWin.imagesCarried === 0, 'buildRestoreList: sao lưu có ảnh => không chở ảnh cũ');

// 3. Bộ chỉ có trên máy => removed, không có trong list.
const brOnlyCur = makeSeries({ id: 'br-only-current', name: 'Chỉ trên máy' });
const brBoth = makeSeries({ id: 'br-both', name: 'Cả hai' });
const brRemoved = buildRestoreList([brOnlyCur, brBoth], [withoutImages(brBoth)]);
assert(brRemoved.removed === 1, 'buildRestoreList: bộ chỉ trên máy tính vào removed');
assert(!brRemoved.list.some((s) => s.id === 'br-only-current'), 'buildRestoreList: bộ chỉ trên máy không có trong list');

// 4. Bộ chỉ có trong sao lưu => added.
const brExist = makeSeries({ id: 'br-existing', name: 'Đang có' });
const brNewOnly = makeSeries({ id: 'br-new', name: 'Mới trong sao lưu' });
const brAdded = buildRestoreList([brExist], [withoutImages(brExist), brNewOnly]);
assert(brAdded.added === 1 && brAdded.list.some((s) => s.id === 'br-new'), 'buildRestoreList: bộ chỉ trong sao lưu vào added');
assert(brAdded.removed === 0, 'buildRestoreList: bộ có trên máy không bị xóa');

// 5. Thứ tự đúng thứ tự sao lưu.
const brOA = makeSeries({ id: 'br-o-a', name: 'A' });
const brOB = makeSeries({ id: 'br-o-b', name: 'B' });
const brOC = makeSeries({ id: 'br-o-c', name: 'C' });
const brOrder = buildRestoreList([brOA, brOB, brOC], [withoutImages(brOC), withoutImages(brOA), withoutImages(brOB)]);
assert(brOrder.list.map((s) => s.id).join(',') === 'br-o-c,br-o-a,br-o-b', 'buildRestoreList: thứ tự đúng thứ tự sao lưu');

// 6. Hai bộ trùng tên khác id đều giữ.
const brDupA = makeSeries({ id: 'br-dup-1', name: 'Truyện trùng' });
const brDupB = makeSeries({ id: 'br-dup-2', name: 'Truyện trùng' });
const brDup = buildRestoreList([brDupA, brDupB], [withoutImages(brDupA), withoutImages(brDupB)]);
assert(brDup.list.length === 2 && brDup.added === 0 && brDup.removed === 0, 'buildRestoreList: hai bộ trùng tên khác id đều giữ');

// 7. Id tự sinh khớp tên một-một, dùng id bộ đang có.
const brNameKeep = makeSeries({ id: 'br-name-keep', name: 'One Piece', coverImageUri: 'cover.jpg' });
const brGenA = makeSeries({ id: 'br-gen-1', name: 'one piece' });
const brGenB = makeSeries({ id: 'br-gen-2', name: 'ONE PIECE' });
const brGen = buildRestoreList([brNameKeep], [brGenA, brGenB], new Set(['br-gen-1', 'br-gen-2']));
assert(brGen.list.length === 2 && brGen.list[0].id === 'br-name-keep', 'buildRestoreList: id tự sinh khớp tên, dùng id bộ đang có');
assert(brGen.list[1].id === 'br-gen-2' && brGen.added === 1, 'buildRestoreList: id tự sinh thứ hai không còn bộ khớp => thêm mới');
assert(brGen.updated === 1 && brGen.removed === 0 && brGen.imagesCarried === 1, 'buildRestoreList: khớp tên giữ ảnh bìa + đếm đúng');

// 8. Bộ lớn kèm con giữ parentId.
const brGroup = makeSeries({ id: 'br-group', name: 'Bộ lớn', isGroup: true });
const brChild = makeSeries({ id: 'br-child', name: 'Con', parentId: 'br-group' });
const brGroupRes = buildRestoreList([brGroup, brChild], [withoutImages(brGroup), withoutImages(brChild)]);
assert(brGroupRes.list.length === 2 && brGroupRes.list.find((s) => s.id === 'br-child')?.parentId === 'br-group', 'buildRestoreList: bộ lớn kèm con giữ parentId');

// 9. Danh sách hiện tại rỗng => thêm hết.
const brEmptyCur = buildRestoreList([], [regularEmpty, regularOwned]);
assert(brEmptyCur.list.length === 2 && brEmptyCur.added === 2 && brEmptyCur.removed === 0 && brEmptyCur.imagesCarried === 0, 'buildRestoreList: danh sách hiện tại rỗng => thêm hết');


// 10. Khôi phục lại chính danh sách hiện tại.
const brSelfA = makeSeries({ id: 'br-self-a', name: 'Self A', coverImageUri: 'c1', galleryImageUris: ['g1', 'g2'] });
const brSelfB = makeSeries({ id: 'br-self-b', name: 'Self B', coverImageUri: 'c2' });
const brSelf = buildRestoreList([brSelfA, brSelfB], [withoutImages(brSelfA), withoutImages(brSelfB)]);
assert(brSelf.removed === 0 && brSelf.added === 0 && brSelf.unchanged === 2 && brSelf.updated === 0, 'buildRestoreList: khôi phục chính danh sách => removed 0, added 0, unchanged tất cả');
assert(brSelf.imagesCarried === 2, 'buildRestoreList: khôi phục chính danh sách => imagesCarried đúng');

// 11. Sao lưu nhỏ hơn máy => removed đúng.
const brBigA = makeSeries({ id: 'br-big-a', name: 'A' });
const brBigB = makeSeries({ id: 'br-big-b', name: 'B' });
const brBigC = makeSeries({ id: 'br-big-c', name: 'C' });
const brSmall = buildRestoreList([brBigA, brBigB, brBigC], [withoutImages(brBigA)]);
assert(brSmall.list.length === 1 && brSmall.removed === 2, 'buildRestoreList: sao lưu nhỏ hơn máy => removed đúng');

// 12. Không có ảnh nào => imagesCarried 0.
const brNoImg = buildRestoreList([makeSeries({ id: 'br-noimg', name: 'A' })], [makeSeries({ id: 'br-noimg', name: 'A' })]);
assert(brNoImg.imagesCarried === 0 && brNoImg.unchanged === 1, 'buildRestoreList: không ảnh nào => imagesCarried 0');

// 13. Sao lưu thiếu gallery nhưng có ảnh bìa => giữ gallery cũ.
const brPartCur = makeSeries({ id: 'br-part', name: 'P', coverImageUri: 'old-cover', galleryImageUris: ['old-g'] });
const brPartRes = { ...makeSeries({ id: 'br-part', name: 'P' }), coverImageUri: 'old-cover' };
const brPart = buildRestoreList([brPartCur], [brPartRes]);
assert((brPart.list[0].galleryImageUris ?? []).join(',') === 'old-g', 'buildRestoreList: sao lưu thiếu gallery => giữ gallery cũ');
assert(brPart.list[0].coverImageUri === 'old-cover' && brPart.imagesCarried === 1, 'buildRestoreList: giữ gallery cũ + imagesCarried 1');

// 14. Nội dung đổi => updated.
const brUpdCur = makeSeries({ id: 'br-upd', name: 'U', totalChapters: 3 });
const brUpdRes = makeSeries({ id: 'br-upd', name: 'U', totalChapters: 5 });
const brUpd = buildRestoreList([brUpdCur], [brUpdRes]);
assert(brUpd.updated === 1 && brUpd.unchanged === 0, 'buildRestoreList: nội dung đổi => updated 1');

// 15. Sao lưu rỗng (mảng) => list rỗng, removed toàn bộ.
const brEmptyRest = buildRestoreList([makeSeries({ id: 'br-e-a', name: 'A' }), makeSeries({ id: 'br-e-b', name: 'B' })], []);
assert(brEmptyRest.list.length === 0 && brEmptyRest.removed === 2 && brEmptyRest.added === 0, 'buildRestoreList: sao lưu rỗng => list rỗng, removed toàn bộ');

// 16. Id tự sinh khớp tên một-một với hai bộ trùng tên hai phía.
const brSameCurA = makeSeries({ id: 'br-same-a', name: 'Giống' });
const brSameCurB = makeSeries({ id: 'br-same-b', name: 'Giống' });
const brSameGenA = makeSeries({ id: 'br-gen-a', name: 'giống' });
const brSameGenB = makeSeries({ id: 'br-gen-b', name: 'giống' });
const brSame = buildRestoreList([brSameCurA, brSameCurB], [brSameGenA, brSameGenB], new Set(['br-gen-a', 'br-gen-b']));
assert(brSame.list.length === 2 && brSame.list[0].id === 'br-same-a' && brSame.list[1].id === 'br-same-b', 'buildRestoreList: id tự sinh khớp tên một-một cả hai bộ');
assert(brSame.added === 0 && brSame.removed === 0, 'buildRestoreList: khớp tên một-một không mất bộ');

// 17. Id tự sinh không khớp tên => thêm mới, bộ cũ bị xóa.
const brNoMatchCur = makeSeries({ id: 'br-nomatch', name: 'Khác' });
const brNoMatchGen = makeSeries({ id: 'br-gen-nomatch', name: 'Mới' });
const brNoMatch = buildRestoreList([brNoMatchCur], [brNoMatchGen], new Set(['br-gen-nomatch']));
assert(brNoMatch.added === 1 && brNoMatch.removed === 1 && brNoMatch.list.length === 1 && brNoMatch.list[0].id === 'br-gen-nomatch', 'buildRestoreList: id tự sinh không khớp tên => thêm mới + bộ cũ bị xóa');

// 18. Chỉ ảnh bìa được giữ khi không có gallery.
const brCoverOnly = makeSeries({ id: 'br-cover-only', name: 'C', coverImageUri: 'c' });
const brCoverOnlyRes = buildRestoreList([brCoverOnly], [withoutImages(brCoverOnly)]);
assert(brCoverOnlyRes.imagesCarried === 1 && brCoverOnlyRes.list[0].coverImageUri === 'c' && (brCoverOnlyRes.list[0].galleryImageUris ?? []).length === 0, 'buildRestoreList: chỉ ảnh bìa được giữ, imagesCarried 1');

// ---- Import JSON: trường lịch sử bị bỏ qua an toàn (quyết định: KHÔNG đọc lịch sử từ file) ----

// (a) File THIẾU trường lịch sử — chế độ Trộn: parse thành công.
const noHistoryFile = JSON.stringify({
  exportedAt: '2026-11-12T00:00:00.000Z',
  seriesList: [{ id: 'nh', name: 'Thiếu lịch sử', totalChapters: 1 }],
});
const parsedNoHistory = parseImportJson(noHistoryFile);
assert(parsedNoHistory.list.length === 1 && parsedNoHistory.list[0].id === 'nh', 'file thiếu lịch sử (Trộn): parse thành công');
assert(!('history' in parsedNoHistory), 'file thiếu lịch sử: kết quả không chứa trường history');

// (b) File THIẾU trường lịch sử — chế độ Ghi đè (thay toàn bộ): parse + khôi phục thành công.
const overwriteNoHistory = buildRestoreList([], parseImportJson(noHistoryFile).list);
assert(overwriteNoHistory.list.length === 1 && overwriteNoHistory.list[0].id === 'nh', 'file thiếu lịch sử (Ghi đè): parse + khôi phục thành công');

// (c) File định dạng app cũ nhất: MẢNG THUẦN các bộ truyện (không có wrapper object).
const plainArrayFile = JSON.stringify([{ id: 'old1', name: 'Bộ cũ 1', totalChapters: 2 }]);
const parsedPlain = parseImportJson(plainArrayFile);
assert(parsedPlain.list.length === 1 && parsedPlain.list[0].name === 'Bộ cũ 1', 'file mảng thuần (định dạng cũ nhất): parse thành công');

// (d) File CÓ trường lịch sử hợp lệ: parse thành công, lịch sử trong file KHÔNG lọt vào kết quả trả về.
const withGoodHistory = JSON.stringify({
  seriesList: [{ id: 'wh', name: 'Có lịch sử', totalChapters: 1 }],
  history: [{ timestamp: '2026-11-12T00:00:00.000Z', action: 'Tạo', seriesId: 'wh' }],
});
const parsedGoodHistory = parseImportJson(withGoodHistory);
assert(parsedGoodHistory.list.length === 1 && parsedGoodHistory.list[0].id === 'wh', 'file có lịch sử hợp lệ: parse thành công');
assert(!('history' in parsedGoodHistory), 'file có lịch sử hợp lệ: lịch sử file không xuất hiện trong kết quả trả về');

// (e) File có lịch sử HỎNG (null/chuỗi/số/object/mảng phần tử sai kiểu): thành công, không ném lỗi.
const brokenHistories: unknown[] = [null, 'abc', 42, { notArray: true }, [{ timestamp: 1, action: 2 }, 7, 'x']];
brokenHistories.forEach((badHistory, i) => {
  const raw = JSON.stringify({
    seriesList: [{ id: `bh${i}`, name: 'Hỏng lịch sử', totalChapters: 1 }],
    history: badHistory,
  });
  let threw = false;
  let res: ReturnType<typeof parseImportJson> | null = null;
  try {
    res = parseImportJson(raw);
  } catch {
    threw = true;
  }
  assert(!threw, `file lịch sử hỏng dạng ${i}: không ném lỗi`);
  assert(res?.list.length === 1 && res.list[0].id === `bh${i}`, `file lịch sử hỏng dạng ${i}: parse thành công`);
  assert(res !== null && !('history' in res), `file lịch sử hỏng dạng ${i}: không có trường history trong kết quả`);
});

// (f) Vòng tròn export → import cho dữ liệu y nguyên (Trộn và Ghi đè) với export KHÔNG chứa lịch sử.
const rtExport = buildExportJson([regularOwned]);
const rtParsed = parseImportJson(rtExport);
const rtMerged = mergeImportedSeries([], rtParsed.list, rtParsed.generatedIds);
assert(rtMerged.list.length === 1, 'vòng tròn (Trộn): đúng 1 bộ');
const rtMergedSeries = rtMerged.list[0];
assert(
  rtMergedSeries.id === 'series-reg-owned' && rtMergedSeries.name === 'Naruto' && rtMergedSeries.totalChapters === 2,
  'vòng tròn (Trộn): id/tên/số tập y nguyên',
);
assert(
  rtMergedSeries.chapters.length === 2 && rtMergedSeries.chapters[0].status === 'owned' && rtMergedSeries.chapters[1].status === 'missing',
  'vòng tròn (Trộn): trạng thái tập y nguyên',
);
assert(JSON.stringify(rtMergedSeries.tags) === JSON.stringify(['ninja']), 'vòng tròn (Trộn): tags y nguyên');

const rtOverwrite = buildRestoreList([], rtParsed.list);
assert(rtOverwrite.list.length === 1, 'vòng tròn (Ghi đè): đúng 1 bộ');
const rtOverwriteSeries = rtOverwrite.list[0];
assert(
  rtOverwriteSeries.id === 'series-reg-owned' && rtOverwriteSeries.name === 'Naruto' && rtOverwriteSeries.totalChapters === 2,
  'vòng tròn (Ghi đè): id/tên/số tập y nguyên',
);
assert(
  rtOverwriteSeries.chapters.length === 2 && rtOverwriteSeries.chapters[0].status === 'owned' && rtOverwriteSeries.chapters[1].status === 'missing',
  'vòng tròn (Ghi đè): trạng thái tập y nguyên',
);

// ---- resolveRestoredHistory: giữ lịch sử cục bộ khi bản sao lưu thiếu/hỏng history ----
const histLocalA = { timestamp: '2026-11-01T00:00:00.000Z', action: 'Tạo', seriesId: 'a' };
const histLocalB = { timestamp: '2026-11-02T00:00:00.000Z', action: 'Sửa' };
const histLocal = [histLocalA, histLocalB];
const histGood1 = { timestamp: '2026-11-03T00:00:00.000Z', action: 'Backup 1' };
const histGood2 = { timestamp: '2026-11-04T00:00:00.000Z', action: 'Backup 2' };
const histLocalJson = JSON.stringify(histLocal);

assert(JSON.stringify(resolveRestoredHistory(undefined, histLocal)) === histLocalJson, 'resolveRestoredHistory: backup thiếu/undefined => giữ local');
assert(JSON.stringify(resolveRestoredHistory(null, histLocal)) === histLocalJson, 'resolveRestoredHistory: backup null => giữ local');
assert(JSON.stringify(resolveRestoredHistory({ timestamp: 'x', action: 'y' }, histLocal)) === histLocalJson, 'resolveRestoredHistory: backup object (không phải mảng) => giữ local');
assert(JSON.stringify(resolveRestoredHistory('abc', histLocal)) === histLocalJson, 'resolveRestoredHistory: backup chuỗi => giữ local');
assert(JSON.stringify(resolveRestoredHistory(42, histLocal)) === histLocalJson, 'resolveRestoredHistory: backup số => giữ local');

const histEmptyBackup = resolveRestoredHistory([], histLocal);
assert(histEmptyBackup.length === 0, 'resolveRestoredHistory: backup mảng rỗng => []');

const histAllGood = resolveRestoredHistory([histGood1, histGood2], histLocal);
assert(histAllGood.length === 2, 'resolveRestoredHistory: toàn hợp lệ => giữ nguyên 2 mục');
assert(histAllGood[0] === histGood1 && histAllGood[1] === histGood2, 'resolveRestoredHistory: toàn hợp lệ giữ đúng thứ tự');

const histMixed = resolveRestoredHistory([histGood1, null, histGood2, 42, 'x', { name: 'thiếu trường' }], histLocal);
assert(histMixed.length === 2, 'resolveRestoredHistory: lẫn hợp lệ + hỏng => chỉ giữ 2 mục hợp lệ');
assert(histMixed[0] === histGood1 && histMixed[1] === histGood2, 'resolveRestoredHistory: lẫn hợp lệ + hỏng giữ đúng thứ tự');

assert(JSON.stringify(resolveRestoredHistory([null, 42, 'x', { name: 'thiếu trường' }], histLocal)) === histLocalJson, 'resolveRestoredHistory: toàn hỏng => giữ local');
assert(JSON.stringify(resolveRestoredHistory([{ action: 'Thiếu timestamp' }, { timestamp: '2026-11-05T00:00:00.000Z' }], histLocal)) === histLocalJson, 'resolveRestoredHistory: object thiếu trường bắt buộc => coi là hỏng => giữ local');

const histBackupForMutate = [histGood1, null];
const histBackupBefore = JSON.stringify(histBackupForMutate);
const histLocalForMutate = [histLocalA, histLocalB];
const histLocalBefore = JSON.stringify(histLocalForMutate);
resolveRestoredHistory(histBackupForMutate, histLocalForMutate);
assert(JSON.stringify(histBackupForMutate) === histBackupBefore, 'resolveRestoredHistory: không mutate backupHistory');
assert(JSON.stringify(histLocalForMutate) === histLocalBefore, 'resolveRestoredHistory: không mutate localHistory');

assert(resolveRestoredHistory(undefined, []).length === 0, 'resolveRestoredHistory: local rỗng + backup thiếu => []');

// ---- Nhãn nhóm (groupTag): parse / trộn / ghi đè / khôi phục ----

// 1. File có groupTag 3 => bộ sau parse có 3.
const parsedTag3 = parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-p3', name: 'P3', totalChapters: 0, groupTag: 3 }] }));
assert(parsedTag3.list[0].groupTag === 3, 'nhãn: file groupTag 3 => parse ra 3');

// 2. File thiếu => KHÔNG có khóa groupTag.
const parsedTagMiss = parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-pm', name: 'PM', totalChapters: 0 }] }));
assert(!('groupTag' in parsedTagMiss.list[0]), 'nhãn: file thiếu => không có khóa groupTag');

// 3. Giá trị không hợp lệ (0, 6, '3', null) => không có khóa.
for (const bad of [0, 6, '3', null]) {
  const p = parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-bad', name: 'Bad', totalChapters: 0, groupTag: bad }] }));
  assert(!('groupTag' in p.list[0]), `nhãn: giá trị không hợp lệ (${JSON.stringify(bad)}) => không có khóa`);
}

// 4. Trộn khớp id: file 3 đè hiện có 1 => 3.
const mergeOver = mergeImportedSeries(
  [makeSeries({ id: 'gt-m1', name: 'M1', groupTag: 1 })],
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-m1', name: 'M1', totalChapters: 0, groupTag: 3 }] })).list,
);
assert(mergeOver.list[0].groupTag === 3, 'nhãn trộn: file 3 đè hiện có 1');

// 5. Trộn khớp id: file thiếu + hiện có 4 => giữ 4.
const gtMergeKeep = mergeImportedSeries(
  [makeSeries({ id: 'gt-m2', name: 'M2', groupTag: 4 })],
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-m2', name: 'M2', totalChapters: 0 }] })).list,
);
assert(gtMergeKeep.list[0].groupTag === 4, 'nhãn trộn: file thiếu + hiện có 4 => giữ 4');

// 6. Trộn khớp id: file 5 + hiện có thiếu => 5.
const mergeAddTag = mergeImportedSeries(
  [makeSeries({ id: 'gt-m3', name: 'M3' })],
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-m3', name: 'M3', totalChapters: 0, groupTag: 5 }] })).list,
);
assert(mergeAddTag.list[0].groupTag === 5, 'nhãn trộn: file 5 + hiện có thiếu => 5');

// 7. Bộ mới có nhãn 2 => 2.
const mergeNewTag = mergeImportedSeries([], parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-new', name: 'Mới', totalChapters: 0, groupTag: 2 }] })).list);
assert(mergeNewTag.list[0].groupTag === 2, 'nhãn trộn: bộ mới nhãn 2 => 2');

// 8. Bộ mới thiếu => thiếu.
const mergeNewMiss = mergeImportedSeries([], parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-newm', name: 'Mới thiếu', totalChapters: 0 }] })).list);
assert(!('groupTag' in mergeNewMiss.list[0]), 'nhãn trộn: bộ mới thiếu => thiếu');

// 9. Các trường khác của kết quả trộn không đổi so với hành vi cũ (chỉ nhãn thay đổi).
const mergeOther = mergeImportedSeries(
  [makeSeries({ id: 'gt-other', name: 'Other', groupTag: 1, tags: ['t'], coverImageUri: 'c' })],
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-other', name: 'Other', totalChapters: 2, tags: ['t2'], groupTag: 3 }] })).list,
);
assert(mergeOther.list[0].groupTag === 3, 'nhãn trộn: file đổi nhãn được áp dụng');
assert(
  mergeOther.list[0].name === 'Other' && mergeOther.list[0].totalChapters === 2 && JSON.stringify(mergeOther.list[0].tags) === JSON.stringify(['t2']),
  'nhãn trộn: các trường khác vẫn theo file như cũ',
);
assert(mergeOther.list[0].coverImageUri === 'c', 'nhãn trộn: ảnh cũ vẫn được giữ');

// 10. Ghi đè: parse + normalizeSeriesList giữ nhãn hợp lệ, thiếu vẫn thiếu.
const owParsed = parseImportJson(JSON.stringify({
  seriesList: [
    { id: 'gt-ow1', name: 'OW1', totalChapters: 0, groupTag: 3 },
    { id: 'gt-ow2', name: 'OW2', totalChapters: 0 },
  ],
}));
const owList = normalizeSeriesList(owParsed.list);
assert(owList.find((s) => s.id === 'gt-ow1')?.groupTag === 3, 'nhãn ghi đè: nhãn 3 giữ nguyên');
assert(!('groupTag' in owList.find((s) => s.id === 'gt-ow2')!), 'nhãn ghi đè: thiếu vẫn thiếu');

// 11. buildRestoreList: backup có 3 => 3, thiếu => thiếu, ảnh vẫn giữ như cũ.
const brTagCur = makeSeries({ id: 'gt-br', name: 'BR', coverImageUri: 'c', galleryImageUris: ['g'], groupTag: 1 });
const brTagBackup = makeSeries({ id: 'gt-br', name: 'BR', groupTag: 3 });
const brTagRes = buildRestoreList([brTagCur], [brTagBackup]);
assert(brTagRes.list[0].groupTag === 3, 'nhãn khôi phục: backup 3 => 3');
assert(
  brTagRes.list[0].coverImageUri === 'c' && (brTagRes.list[0].galleryImageUris ?? []).join(',') === 'g',
  'nhãn khôi phục: ảnh vẫn giữ như cũ',
);

const brTagMissCur = makeSeries({ id: 'gt-br2', name: 'BR2', groupTag: 2 });
const brTagMissBackup = makeSeries({ id: 'gt-br2', name: 'BR2' });
const brTagMissRes = buildRestoreList([brTagMissCur], [brTagMissBackup]);
assert(!('groupTag' in brTagMissRes.list[0]), 'nhãn khôi phục: backup thiếu => thiếu');

// 12. Phát hiện "đã đổi": local thiếu vs backup 1 => KHÔNG đổi; local 1 vs backup 2 => đổi.
const chMissLocal = makeSeries({ id: 'gt-ch1', name: 'CH1' });
const chOneBackup = makeSeries({ id: 'gt-ch1', name: 'CH1', groupTag: 1 });
const chMiss = buildRestoreList([chMissLocal], [chOneBackup]);
assert(chMiss.unchanged === 1 && chMiss.updated === 0, 'nhãn đã đổi: local thiếu vs backup 1 => KHÔNG đổi');

const chOneLocal = makeSeries({ id: 'gt-ch2', name: 'CH2', groupTag: 1 });
const chTwoBackup = makeSeries({ id: 'gt-ch2', name: 'CH2', groupTag: 2 });
const chDiff = buildRestoreList([chOneLocal], [chTwoBackup]);
assert(chDiff.updated === 1 && chDiff.unchanged === 0, 'nhãn đã đổi: local 1 vs backup 2 => đổi');

// 13. Bộ lớn (container) mang nhãn: round-trip Trộn/Ghi đè giữ nhãn 3, thiếu vẫn thiếu.
const bigGroupTagged = makeSeries({ id: 'gt-bg', name: 'Bộ lớn có nhãn', isGroup: true, groupTag: 3 });
const bgMerged = mergeImportedSeries([], parseImportJson(buildExportJson([bigGroupTagged])).list);
assert(bgMerged.list[0].isGroup === true, 'nhãn bộ lớn: trộn giữ isGroup true');
assert(bgMerged.list[0].groupTag === 3, 'nhãn bộ lớn: trộn giữ nhãn 3');

const bgOverwrite = buildRestoreList([], parseImportJson(buildExportJson([bigGroupTagged])).list);
assert(bgOverwrite.list[0].groupTag === 3 && bgOverwrite.list[0].isGroup === true, 'nhãn bộ lớn: ghi đè giữ nhãn 3');

const bigGroupMiss = makeSeries({ id: 'gt-bgm', name: 'Bộ lớn thiếu', isGroup: true });
const bgMissMerged = mergeImportedSeries([], parseImportJson(buildExportJson([bigGroupMiss])).list);
assert(!('groupTag' in bgMissMerged.list[0]), 'nhãn bộ lớn: bộ lớn thiếu nhãn giữ thiếu');

// 14. Quy tắc Trộn (file thiếu nhãn => giữ nhãn hiện có) áp cho bộ lớn.
const bgKeep = mergeImportedSeries(
  [makeSeries({ id: 'gt-bgk', name: 'Bộ lớn giữ nhãn', isGroup: true, groupTag: 4 })],
  parseImportJson(JSON.stringify({ seriesList: [{ id: 'gt-bgk', name: 'Bộ lớn giữ nhãn', totalChapters: 0, isGroup: true }] })).list,
);
assert(bgKeep.list[0].groupTag === 4 && bgKeep.list[0].isGroup === true, 'nhãn bộ lớn: file thiếu + hiện có 4 => giữ 4');

// 15. normalizeSeriesList giữ nhãn bộ lớn.
const bgNorm = normalizeSeriesList([makeSeries({ id: 'gt-bgn', name: 'Bộ lớn chuẩn hóa', isGroup: true, groupTag: 3 })]);
assert(bgNorm[0].groupTag === 3 && bgNorm[0].isGroup === true, 'nhãn bộ lớn: normalizeSeriesList giữ nhãn 3');


// 16. Tương thích bộ 0 tập thường: totalChapters 0 + chapters [] giữ 0.
const zeroReg = parseImportJson(JSON.stringify({ seriesList: [{ id: 'zero-reg', name: 'Zero', totalChapters: 0, chapters: [] }] }));
assert(zeroReg.list[0].totalChapters === 0 && zeroReg.list[0].chapters.length === 0, 'import: totalChapters 0 + chapters [] giữ 0');

// 17. totalChapters 0 + chỉ tập đặc biệt giữ 0 tập thường.
const zeroSpec = parseImportJson(JSON.stringify({
  seriesList: [{ id: 'zero-sp', name: 'Zero ĐB', totalChapters: 0, chapters: [], specialChapters: [{ id: 'sp1', name: 'ĐB', status: 'owned' }] }],
}));
assert(zeroSpec.list[0].totalChapters === 0 && zeroSpec.list[0].chapters.length === 0, 'import: totalChapters 0 + chỉ tập đặc biệt giữ 0');
assert(zeroSpec.list[0].specialChapters?.length === 1, 'import: bộ 0 tập thường vẫn giữ tập đặc biệt');

// 18. totalChapters thiếu + có chapters suy ra length (hành vi cũ).
const inferTotal = parseImportJson(JSON.stringify({
  seriesList: [{ id: 'zero-inf', name: 'Suy ra', chapters: [{ number: 1, status: 'owned' }, { number: 2, status: 'missing' }] }],
}));
assert(inferTotal.list[0].totalChapters === 2, 'import: totalChapters thiếu + 2 chapters => suy ra 2');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
