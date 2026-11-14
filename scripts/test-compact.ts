import type { MangaSeries } from '../types';
import { getCompactPath } from '../utils/groupOps';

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

// Cây Doremon nhiều cấp, trùng tiền tố.
const doremon = makeSeries({ id: 'doremon', name: 'Doremon', isGroup: true });
const doremon1992 = makeSeries({ id: 'doremon-1992', name: 'Doremon 1992', parentId: 'doremon' });
const doremon1999 = makeSeries({ id: 'doremon-1999', name: 'Doremon 1999', parentId: 'doremon' });
const doremon2009 = makeSeries({ id: 'doremon-2009', name: 'Doremon 2009', parentId: 'doremon' });
const truyenNgan = makeSeries({ id: 'truyen-ngan', name: 'Truyện ngắn', parentId: 'doremon-1992' });
const truyenDai = makeSeries({ id: 'truyen-dai', name: 'Truyện dài', parentId: 'doremon-1992' });
const plus = makeSeries({ id: 'plus', name: 'Plus', parentId: 'doremon-2009' });

const doremonTree: MangaSeries[] = [
  doremon,
  doremon1992,
  doremon1999,
  doremon2009,
  truyenNgan,
  truyenDai,
  plus,
];

// 1. Trùng tiền tố (có/không includeSelf, có/không leading).
assert(
  getCompactPath('truyen-ngan', doremonTree, { includeSelf: true }) === 'Doremon 1992 › Truyện ngắn',
  'getCompactPath: includeSelf=true lược tiền tố ra "Doremon 1992 › Truyện ngắn"',
);
assert(
  getCompactPath('truyen-ngan', doremonTree, { includeSelf: false, leading: 'thuộc ' }) ===
    'thuộc Doremon 1992',
  'getCompactPath: includeSelf=false + leading ra "thuộc Doremon 1992"',
);
assert(
  getCompactPath('doremon-1992', doremonTree, { includeSelf: false }) === 'Doremon',
  'getCompactPath: chỉ tổ tiên của Doremon 1992 là "Doremon"',
);

// 7. Bộ gốc.
assert(
  getCompactPath('doremon', doremonTree, { includeSelf: false }) === null,
  'getCompactPath: bộ gốc includeSelf=false => null',
);
assert(
  getCompactPath('doremon', doremonTree, { includeSelf: true }) === 'Doremon',
  'getCompactPath: bộ gốc includeSelf=true => "Doremon"',
);

// 2. Biên ký tự.
const hoa = makeSeries({ id: 'hoa', name: 'Hoa' });
const hoang = makeSeries({ id: 'hoang', name: 'Hoàng', parentId: 'hoa' });
assert(
  getCompactPath('hoang', [hoa, hoang], { includeSelf: true }) === 'Hoa › Hoàng',
  'biên ký tự: "Hoa"+"Hoàng" không lược',
);

const dx = makeSeries({ id: 'dx', name: 'Doremon' });
const dxChild = makeSeries({ id: 'dx-child', name: 'DoremonX', parentId: 'dx' });
assert(
  getCompactPath('dx-child', [dx, dxChild], { includeSelf: true }) === 'Doremon › DoremonX',
  'biên ký tự: "Doremon"+"DoremonX" không lược',
);

const d1 = makeSeries({ id: 'd1', name: 'Doremon 1' });
const d19 = makeSeries({ id: 'd19', name: 'Doremon 19', parentId: 'd1' });
assert(
  getCompactPath('d19', [d1, d19], { includeSelf: true }) === 'Doremon 1 › Doremon 19',
  'biên ký tự: "Doremon 1"+"Doremon 19" không lược',
);

const dash = makeSeries({ id: 'dash', name: 'Doremon' });
const dashChild = makeSeries({ id: 'dash-child', name: 'Doremon - 1992', parentId: 'dash' });
assert(
  getCompactPath('dash-child', [dash, dashChild], { includeSelf: true }) === 'Doremon - 1992',
  'biên ký tự: "Doremon"+"Doremon - 1992" có lược',
);

const colon = makeSeries({ id: 'colon', name: 'Doremon' });
const colonChild = makeSeries({ id: 'colon-child', name: 'Doremon: Plus', parentId: 'colon' });
assert(
  getCompactPath('colon-child', [colon, colonChild], { includeSelf: true }) === 'Doremon: Plus',
  'biên ký tự: "Doremon"+"Doremon: Plus" có lược',
);

const comma = makeSeries({ id: 'comma', name: 'Doremon' });
const commaChild = makeSeries({ id: 'comma-child', name: 'Doremon, 1999', parentId: 'comma' });
assert(
  getCompactPath('comma-child', [comma, commaChild], { includeSelf: true }) === 'Doremon, 1999',
  'biên ký tự: "Doremon"+"Doremon, 1999" có lược',
);

// 3. Hoa/thường, dấu, đ/Đ.
const lower = makeSeries({ id: 'lower', name: 'doremon' });
const lowerChild = makeSeries({ id: 'lower-child', name: 'Doremon 1992', parentId: 'lower' });
assert(
  getCompactPath('lower-child', [lower, lowerChild], { includeSelf: true }) === 'Doremon 1992',
  'hoa/thường: "doremon"+"Doremon 1992" lược đúng',
);

const doi = makeSeries({ id: 'doi', name: 'Đội quân' });
const doiChild = makeSeries({ id: 'doi-child', name: 'đội quân Doremon', parentId: 'doi' });
assert(
  getCompactPath('doi-child', [doi, doiChild], { includeSelf: true }) === 'đội quân Doremon',
  'đ/Đ và dấu: "Đội quân"+"đội quân Doremon" lược đúng',
);

// 4. Tên rỗng/chỉ khoảng trắng.
const emptyRoot = makeSeries({ id: 'empty-root', name: '   ' });
const emptyChild = makeSeries({ id: 'empty-child', name: 'Child', parentId: 'empty-root' });
assert(
  getCompactPath('empty-child', [emptyRoot, emptyChild], { includeSelf: false }) === null,
  'tên rỗng: tổ tiên trống => null',
);
assert(
  getCompactPath('empty-child', [emptyRoot, emptyChild], { includeSelf: true }) === 'Child',
  'tên rỗng: bỏ đoạn rỗng, còn "Child"',
);

const midRoot = makeSeries({ id: 'mid-root', name: 'Doremon' });
const midEmpty = makeSeries({ id: 'mid-empty', name: '   ', parentId: 'mid-root' });
const midChild = makeSeries({ id: 'mid-child', name: 'Doremon 1992', parentId: 'mid-empty' });
assert(
  getCompactPath('mid-child', [midRoot, midEmpty, midChild], { includeSelf: true }) ===
    'Doremon 1992',
  'node giữa rỗng: không crash và lược đúng',
);

// 5. Cha và con trùng tên hoàn toàn.
const sameRoot = makeSeries({ id: 'same-root', name: 'Doremon' });
const sameChild = makeSeries({ id: 'same-child', name: 'Doremon', parentId: 'same-root' });
assert(
  getCompactPath('same-child', [sameRoot, sameChild], { includeSelf: true }) === 'Doremon',
  'trùng tên hoàn toàn: không ra chuỗi rỗng',
);

// 6. Cây sâu 4 cấp toàn tiền tố.
const bs = makeSeries({ id: 'bs', name: 'Bộ sưu tập' });
const bsVn = makeSeries({ id: 'bs-vn', name: 'Bộ sưu tập VN', parentId: 'bs' });
const bsVn2000 = makeSeries({ id: 'bs-vn-2000', name: 'Bộ sưu tập VN 2000', parentId: 'bs-vn' });
const tap = makeSeries({ id: 'tap-dac-biet', name: 'Tập đặc biệt', parentId: 'bs-vn-2000' });
const bsTree: MangaSeries[] = [bs, bsVn, bsVn2000, tap];
assert(
  getCompactPath('tap-dac-biet', bsTree, { includeSelf: true }) ===
    'Bộ sưu tập VN 2000 › Tập đặc biệt',
  'cây 4 cấp: includeSelf=true lược còn 2 đoạn cuối',
);
assert(
  getCompactPath('tap-dac-biet', bsTree, { includeSelf: false, leading: 'thuộc ' }) ===
    'thuộc Bộ sưu tập VN 2000',
  'cây 4 cấp: includeSelf=false + leading',
);

// 8. maxLength.
const alpha = makeSeries({ id: 'alpha', name: 'Alpha' });
const beta = makeSeries({ id: 'beta', name: 'Beta', parentId: 'alpha' });
const gamma = makeSeries({ id: 'gamma', name: 'Gamma', parentId: 'beta' });
const alphaTree: MangaSeries[] = [alpha, beta, gamma];
assert(
  getCompactPath('gamma', alphaTree, { includeSelf: true, maxLength: 10 }) === '… › Beta › Gamma',
  'maxLength: giữ đoạn cuối, có "…" ở đầu',
);

const longRoot = makeSeries({ id: 'long-root', name: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' });
assert(
  getCompactPath('long-root', [longRoot], { includeSelf: true, maxLength: 10 }) === 'ABCDEFGHI…',
  'maxLength: đoạn đơn quá dài bị cắt cứng có "…"',
);

// 9. Cấp giữa không trùng tiền tố.
const mid2Root = makeSeries({ id: 'mid2-root', name: 'Doremon' });
const mid2Year = makeSeries({ id: 'mid2-year', name: 'Năm 1992', parentId: 'mid2-root' });
const mid2Child = makeSeries({ id: 'mid2-child', name: 'Truyện ngắn', parentId: 'mid2-year' });
const mid2Tree: MangaSeries[] = [mid2Root, mid2Year, mid2Child];
assert(
  getCompactPath('mid2-child', mid2Tree, { includeSelf: true }) ===
    'Doremon › Năm 1992 › Truyện ngắn',
  'cấp giữa không trùng tiền tố: giữ nguyên các đoạn',
);

// 10. elide=false.
const elRoot = makeSeries({ id: 'el-root', name: 'Doremon' });
const elChild = makeSeries({ id: 'el-child', name: 'Doremon 1992', parentId: 'el-root' });
assert(
  getCompactPath('el-child', [elRoot, elChild], { includeSelf: true, elide: false }) ===
    'Doremon › Doremon 1992',
  'elide=false: không lược dù trùng tiền tố',
);

// 11. parentId trỏ id không tồn tại.
const orphan = makeSeries({ id: 'orphan', name: 'orphan', parentId: 'ghost' });
assert(
  getCompactPath('orphan', [orphan], { includeSelf: true }) === 'orphan',
  'parentId trỏ id không tồn tại: không crash',
);

// 12. Không làm thay đổi list đầu vào.
const before = JSON.stringify(doremonTree);
getCompactPath('truyen-ngan', doremonTree, { includeSelf: true });
getCompactPath('doremon', doremonTree, { includeSelf: false });
const after = JSON.stringify(doremonTree);
assert(before === after, 'getCompactPath: không thay đổi list đầu vào');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

