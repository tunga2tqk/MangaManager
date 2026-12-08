import { isSheetEndpointConfigured } from '../utils/sheetsEndpoint';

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

// ---- isSheetEndpointConfigured: "đã cấu hình hay chưa" (URL trống = chưa cấu hình) ----
assert(isSheetEndpointConfigured('') === false, 'endpoint: chuỗi rỗng => chưa cấu hình');
assert(isSheetEndpointConfigured('   ') === false, 'endpoint: chỉ dấu cách => chưa cấu hình');
assert(isSheetEndpointConfigured(undefined) === false, 'endpoint: undefined => chưa cấu hình');
assert(
  isSheetEndpointConfigured('https://script.google.com/macros/s/abc/exec') === true,
  'endpoint: URL hợp lệ => đã cấu hình',
);
assert(
  isSheetEndpointConfigured('  https://script.google.com/macros/s/abc/exec  ') === true,
  'endpoint: URL có khoảng trắng bao quanh => đã cấu hình (trim)',
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
