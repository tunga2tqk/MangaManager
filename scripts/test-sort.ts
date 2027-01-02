import { chooseSortOption, compareNames, defaultSortDirection, sortByKey, sortByName, type SortDirection, type SortMode } from '../utils/sortOps';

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

function lt(a: string, b: string): boolean {
  return compareNames(a, b) < 0;
}

// SortMode phải export đúng kiểu.
const abc: SortMode = 'abc';
assert(abc === 'abc', 'SortMode: kiểu "abc" được export');

// Số theo giá trị (không theo chuỗi ký tự).
assert(lt('Tập 2', 'Tập 10'), 'số: "Tập 2" < "Tập 10"');
assert(lt('Doremon 5', 'Doremon 1992'), 'số: "Doremon 5" < "Doremon 1992"');

// Thứ tự chữ cái tiếng Việt.
assert(lt('a', 'ă') && lt('ă', 'â'), 'chữ: a < ă < â');
assert(lt('d', 'đ') && lt('đ', 'e') && lt('e', 'ê'), 'chữ: d < đ < e < ê');
assert(lt('o', 'ô') && lt('ô', 'ơ'), 'chữ: o < ô < ơ');
assert(lt('u', 'ư'), 'chữ: u < ư');

// Đủ 6 thanh đúng thứ tự.
assert(
  lt('ma', 'mà') && lt('mà', 'mả') && lt('mả', 'mã') && lt('mã', 'má') && lt('má', 'mạ'),
  'thanh: ngang < huyền < hỏi < ngã < sắc < nặng',
);

// Chữ cái quan trọng hơn thanh.
assert(lt('mà', 'mả'), 'thanh: "mà" < "mả" (cùng chữ, khác thanh)');
assert(lt('má', 'mb'), 'chữ quan trọng hơn thanh: "má" < "mb"');

// ậ/ệ/ặ được nhận đúng chữ cái (nặng có thể đứng trước mũ/trăng).
assert(lt('ă', 'ặ') && lt('ặ', 'ậ'), 'chữ: ặ nhận đúng ă; ă < ặ < ậ');
assert(lt('â', 'ậ') && lt('ậ', 'b'), 'chữ: ậ nhận đúng â');
assert(lt('ê', 'ệ') && lt('ệ', 'f'), 'chữ: ệ nhận đúng ê');

// NFC và NFD của cùng một tên phải bằng nhau.
assert(compareNames('ậ', 'ậ'.normalize('NFD')) === 0, 'NFC/NFD: "ậ" bằng nhau');
assert(compareNames('Đệ nhị', 'Đệ nhị'.normalize('NFD')) === 0, 'NFC/NFD: "Đệ nhị" bằng nhau');

// Hoa/thường: chữ thường đứng trước chữ hoa.
assert(lt('a', 'A'), 'hoa/thường: "a" < "A"');
assert(lt('abc', 'Abc'), 'hoa/thường: "abc" < "Abc"');

// Dấu câu là ranh giới đoạn, không nối số.
assert(compareNames('1.2.3', '123') < 0, 'dấu câu: "1.2.3" khác "123" (ba số 1, 2, 3)');
assert(lt('1.2.3', '1.10'), 'số: "1.2.3" < "1.10"');

// Số 0 đầu: ít số 0 hơn đứng trước.
assert(lt('1', '01'), 'số 0 đầu: "1" < "01"');
assert(lt('1.1', '1.01'), 'số 0 đầu: "1.1" < "1.01"');

// Số dài hơn 20 chữ số (không ép Number).
assert(lt('123456789012345678901', '123456789012345678902'), 'số 21 chữ số: so đúng từng chữ số');
assert(lt('99999999999999999999', '100000000000000000000'), 'số dài: 20 số 9 < 21 chữ số');

// Chuỗi rỗng.
assert(compareNames('', '') === 0, 'chuỗi rỗng bằng chuỗi rỗng');
assert(lt('', 'a'), 'chuỗi rỗng đứng trước chữ');
assert(lt('', '0'), 'chuỗi rỗng đứng trước số');

// Khoảng trắng thừa: phân biệt ở mức 5 (mã ký tự).
assert(lt('Tập  2', 'Tập 2'), 'khoảng trắng thừa: phân biệt theo mã ký tự');

// Tên tiền tố: tên ngắn hơn đứng trước.
assert(lt('Tập', 'Tập 1'), 'tiền tố: "Tập" < "Tập 1"');
assert(lt('ab', 'abc'), 'tiền tố: "ab" < "abc"');

// Tên thật: "Đố vui 2009 1.2.3" trước "Kỷ niệm về bà".
assert(lt('Đố vui 2009 1.2.3', 'Kỷ niệm về bà'), 'tên thật: "Đố vui 2009 1.2.3" < "Kỷ niệm về bà"');

// Dấu câu/ký hiệu/khoảng trắng ngoài ASCII là ranh giới đoạn (không phải chữ).
assert(lt('a\u00a0b', 'ab'), 'ranh giới: U+00A0 tách đoạn nên "a\u00a0b" < "ab"');
assert(lt('a…b', 'ab'), 'ranh giới: "…" tách đoạn nên "a…b" < "ab"');
assert(lt('a“b', 'ab'), 'ranh giới: "“" tách đoạn nên "a“b" < "ab"');
assert(lt('a”b', 'ab'), 'ranh giới: "”" tách đoạn nên "a”b" < "ab"');

// Chữ Nhật vẫn là chữ (tạo đoạn chữ), không phải ranh giới.
assert(compareNames('あ', '…') > 0, 'chữ Nhật: "あ" là chữ, "…" là ranh giới');

// Phản đối xứng trên một tập tên mẫu.
{
  const samples = [
    '', 'a', 'A', 'ă', 'â', 'ậ', 'b', 'đ', 'e', 'ê', 'o', 'ô', 'ơ', 'u', 'ư',
    'ma', 'mà', 'mả', 'mã', 'má', 'mạ', 'mb',
    'Tập 2', 'Tập 10', 'Doremon 5', 'Doremon 1992',
    '1', '01', '1.2.3', '123', '1.10', '1.1', '1.01',
    'Đố vui 2009 1.2.3', 'Kỷ niệm về bà', 'Tập', 'Tập 1', 'Tập  2', 'Tập 2',
  ];
  let ok = true;
  for (const x of samples) {
    for (const y of samples) {
      if (compareNames(x, y) !== -compareNames(y, x)) ok = false;
    }
  }
  assert(ok, 'phản đối xứng: compare(a,b) = -compare(b,a) trên tập mẫu');
}

// sortByName: trả mảng mới, không sửa mảng vào.
{
  const input = [
    { id: 'b', name: 'Zeta' },
    { id: 'a', name: 'Anpha' },
    { id: 'c', name: 'Beta' },
  ];
  const result = sortByName(input);
  assert(
    input.length === 3 && input[0].id === 'b' && input[1].id === 'a' && input[2].id === 'c',
    'sortByName: không sửa mảng vào',
  );
  assert(result !== input, 'sortByName: trả mảng mới');
  assert(
    result[0].name === 'Anpha' && result[1].name === 'Beta' && result[2].name === 'Zeta',
    'sortByName: sắp theo tên ABC',
  );
}

// Tên trùng xếp theo id, không phụ thuộc thứ tự đầu vào.
{
  const make = () => [
    { id: 'z', name: 'Trùng' },
    { id: 'a', name: 'Trùng' },
    { id: 'm', name: 'Trùng' },
  ];
  const r1 = sortByName(make());
  const r2 = sortByName(make().reverse());
  assert(r1.map((x) => x.id).join(',') === 'a,m,z', 'sortByName: trùng tên xếp theo id');
  assert(r2.map((x) => x.id).join(',') === 'a,m,z', 'sortByName: trùng tên ổn định dù đảo đầu vào');
}

// sortByKey: không sửa mảng vào, sắp theo tên/id nằm ở trường lồng.
{
  const input = [
    { series: { id: 's1', name: 'X' }, chapter: { id: 'c1', name: 'Tập 10' } },
    { series: { id: 's1', name: 'X' }, chapter: { id: 'c2', name: 'Tập 2' } },
  ];
  const result = sortByKey(input, (x) => x.chapter.name, (x) => x.chapter.id);
  assert(
    input.length === 2 && input[0].chapter.id === 'c1' && input[1].chapter.id === 'c2',
    'sortByKey: không sửa mảng vào',
  );
  assert(
    result !== input && result[0].chapter.id === 'c2' && result[1].chapter.id === 'c1',
    'sortByKey: sắp theo tên lồng (Tập 2 < Tập 10)',
  );
}

// SortDirection: 'asc' là chiều mặc định của ABC.
{
  const d: SortDirection = 'asc';
  assert(d === 'asc', 'SortDirection: kiểu "asc" được export');
  assert(defaultSortDirection('abc') === 'asc', 'defaultSortDirection: abc → asc');
}

// sortByName desc: đảo hoàn toàn asc, không sửa mảng vào.
{
  const input = [
    { id: 'b', name: 'Zeta' },
    { id: 'a', name: 'Anpha' },
    { id: 'c', name: 'Beta' },
  ];
  const result = sortByName(input, 'desc');
  assert(
    input.length === 3 && input[0].id === 'b' && input[1].id === 'a' && input[2].id === 'c',
    'sortByName desc: không sửa mảng vào',
  );
  assert(result !== input, 'sortByName desc: trả mảng mới');
  assert(
    result[0].name === 'Zeta' && result[1].name === 'Beta' && result[2].name === 'Anpha',
    'sortByName desc: sắp Z→A',
  );
}

// Tên trùng desc: phần tie theo id cũng đảo.
{
  const make = () => [
    { id: 'z', name: 'Trùng' },
    { id: 'a', name: 'Trùng' },
    { id: 'm', name: 'Trùng' },
  ];
  const r = sortByName(make(), 'desc');
  assert(r.map((x) => x.id).join(',') === 'z,m,a', 'sortByName desc: trùng tên xếp theo id giảm dần');
}

// sortByKey desc: đảo hoàn toàn, kể cả trường lồng.
{
  const input = [
    { series: { id: 's1', name: 'X' }, chapter: { id: 'c1', name: 'Tập 10' } },
    { series: { id: 's1', name: 'X' }, chapter: { id: 'c2', name: 'Tập 2' } },
  ];
  const result = sortByKey(input, (x) => x.chapter.name, (x) => x.chapter.id, 'desc');
  assert(
    result !== input && result[0].chapter.id === 'c1' && result[1].chapter.id === 'c2',
    'sortByKey desc: Tập 10 trước Tập 2',
  );
}

// chooseSortOption: bấm mục đang chọn → đảo chiều.
{
  const flipAsc = chooseSortOption('abc', 'asc', 'abc');
  assert(flipAsc.mode === 'abc' && flipAsc.direction === 'desc', 'chooseSortOption: đang asc bấm abc → desc');
  const flipDesc = chooseSortOption('abc', 'desc', 'abc');
  assert(flipDesc.mode === 'abc' && flipDesc.direction === 'asc', 'chooseSortOption: đang desc bấm abc → asc');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
