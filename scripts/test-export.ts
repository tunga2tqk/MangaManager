import { makeBackupFileName } from '../utils/exportFileName';
import { buildExportJsonContent, buildExportJsonPayload } from '../utils/exportOps';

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

// Đệm số 0 cho tháng/ngày/giờ/phút một chữ số
assert(
  makeBackupFileName('json', new Date(2026, 2, 5, 9, 5)) === 'MangaManager_2026-03-05_0905.json',
  'đệm số 0: tháng/ngày/giờ/phút một chữ số (json)',
);
assert(
  makeBackupFileName('csv', new Date(2026, 2, 5, 9, 5)) === 'MangaManager_2026-03-05_0905.csv',
  'đệm số 0: tháng/ngày/giờ/phút một chữ số (csv)',
);

// Cả hai đuôi
assert(
  makeBackupFileName('json', new Date(2026, 10, 11, 12, 30)).endsWith('.json'),
  'đuôi .json',
);
assert(
  makeBackupFileName('csv', new Date(2026, 10, 11, 12, 30)).endsWith('.csv'),
  'đuôi .csv',
);

// Nửa đêm 00:05
assert(
  makeBackupFileName('json', new Date(2026, 0, 1, 0, 5)) === 'MangaManager_2026-01-01_0005.json',
  'nửa đêm 00:05',
);

// Cuối năm 31/12 23:59
assert(
  makeBackupFileName('json', new Date(2026, 11, 31, 23, 59)) === 'MangaManager_2026-12-31_2359.json',
  'cuối năm 31/12 23:59',
);

// Không chứa ký tự cấm trong tên file
const forbiddenChars = /[\\/:*?"<>|]/;
const sample = makeBackupFileName('json', new Date(2026, 0, 1, 0, 0));
assert(!forbiddenChars.test(sample), 'không chứa ký tự cấm trong tên file');

// ---- Payload export JSON KHÔNG chứa lịch sử và KHÔNG chứa nháp ----
const exportPayload = buildExportJsonPayload([], []);
assert(!('history' in exportPayload), 'export JSON: không chứa khóa history');
assert(!('draftMode' in exportPayload), 'export JSON: không chứa khóa draftMode');
assert(!('draftGroups' in exportPayload), 'export JSON: không chứa khóa draftGroups');
assert(!('draftItems' in exportPayload), 'export JSON: không chứa khóa draftItems');
assert(
  'exportedAt' in exportPayload && 'seriesList' in exportPayload && 'attributeGroups' in exportPayload,
  'export JSON: có exportedAt/seriesList/attributeGroups',
);

const exportContent = buildExportJsonContent([], []);
const reparsed = JSON.parse(exportContent);
assert(
  !('history' in reparsed) && !('draftMode' in reparsed) && !('draftGroups' in reparsed) && !('draftItems' in reparsed),
  'export JSON nội dung: không chứa history/nháp sau khi stringify',
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
