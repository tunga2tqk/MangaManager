// scripts/verify.ts
// Lệnh kiểm tổng hợp cho MangaManager. Chạy bằng: npm run verify (tsx scripts/verify.ts).
// Chỉ đọc và thực thi test; KHÔNG sửa file, KHÔNG ghi git. Hoạt động trên Windows/PowerShell.
//
// Các bước:
//   1. npx tsc --noEmit  (in tối đa 30 dòng lỗi đầu)
//   2. Chạy lần lượt mọi scripts/test-*.ts (sắp theo tên) bằng npx tsx;
//      verify.ts và make-history-fixture.ts không khớp mẫu test-*.ts nên không chạy.
//   3. git grep -n TEMP-  (rỗng = tốt; thoát 1 khi không khớp => không phải lỗi; loại trừ
//      scripts/verify.ts và docs/DESIGN_NOTES.md vì chính chúng nhắc chữ đó)
//   4. git status --short  (in nguyên văn, chỉ đọc)
//   5. Bảng tổng kết (nhãn thuần ASCII) và thoát mã 1 nếu có bước thất bại.
//
// Nhãn in ra console là thuần ASCII để tránh méo chữ trên console Windows.

// @ts-expect-error — dự án chưa cài @types/node; script chỉ chạy bằng tsx (Node).
import { spawnSync } from 'node:child_process';
// @ts-expect-error — dự án chưa cài @types/node; script chỉ chạy bằng tsx (Node).
import { readdirSync } from 'node:fs';
// @ts-expect-error — dự án chưa cài @types/node; script chỉ chạy bằng tsx (Node).
import { join } from 'node:path';

const ROOT = process.cwd();
const SCRIPTS_DIR = join(ROOT, 'scripts');

interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCommand(cmd: string, args: string[]): CommandResult {
  const res = spawnSync(cmd, args, { shell: true, encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

interface Summary {
  passed: number | null;
  failed: number | null;
}

// Chịu nhiều mẫu dòng tổng kết: "N passed, M failed" (passed trước),
// hoặc "N failed, M passed". Không khớp => passed/failed là null (hiển thị "?").
function parseSummary(output: string): Summary {
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    const a = line.match(/(\d+)\s+passed\s*,\s*(\d+)\s+failed/i);
    if (a) return { passed: Number(a[1]), failed: Number(a[2]) };
    const b = line.match(/(\d+)\s+failed\s*,\s*(\d+)\s+passed/i);
    if (b) return { passed: Number(b[2]), failed: Number(b[1]) };
  }
  return { passed: null, failed: null };
}

function pad(s: string, w: number): string {
  return s.length >= w ? s : s + ' '.repeat(w - s.length);
}

function main(): void {
  let overallFailed = false;

  // ---- 1. TypeScript ----
  console.log('== 1. TypeScript (npx tsc --noEmit) ==');
  const tsc = runCommand('npx', ['tsc', '--noEmit']);
  const tscCombined = (tsc.stdout + '\n' + tsc.stderr).trim();
  const tscErrorLines = tscCombined.split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
  const tscOk = tsc.status === 0 && tscErrorLines.length === 0;
  if (!tscOk) overallFailed = true;
  if (tscErrorLines.length > 0) {
    console.log('tsc: ' + tscErrorLines.length + ' error(s)');
    for (const l of tscErrorLines.slice(0, 30)) console.log(l);
    if (tscErrorLines.length > 30) {
      console.log('... (' + (tscErrorLines.length - 30) + ' more error lines)');
    }
  } else if (tsc.status !== 0) {
    console.log('tsc: FAIL (exit ' + tsc.status + ')');
    console.log(tscCombined.slice(0, 2000));
  } else {
    console.log('tsc: OK');
  }

  // ---- 2. Test scripts ----
  console.log('');
  console.log('== 2. Test scripts (scripts/test-*.ts) ==');
  let files: string[] = [];
  try {
    files = readdirSync(SCRIPTS_DIR)
      .filter((f: string) => /^test-.*\.ts$/.test(f))
      .sort();
  } catch (e) {
    console.error('Cannot list scripts directory: ' + SCRIPTS_DIR);
    process.exit(1);
  }

  interface ScriptResult {
    name: string;
    passed: number | null;
    failed: number | null;
    exit: number | null;
  }
  const nameW = Math.max(6, ...files.map((f) => f.length));
  const results: ScriptResult[] = [];
  let totalPassed = 0;
  let totalFailed = 0;
  let anyUnknown = false;

  for (const file of files) {
    const full = join(SCRIPTS_DIR, file);
    const r = runCommand('npx', ['tsx', full]);
    const s = parseSummary(r.stdout);
    const ok = r.status === 0 && (s.failed === null || s.failed === 0);
    if (!ok) overallFailed = true;
    if (s.passed !== null && s.failed !== null) {
      totalPassed += s.passed;
      totalFailed += s.failed;
    } else {
      anyUnknown = true;
    }
    results.push({ name: file, passed: s.passed, failed: s.failed, exit: r.status });
    console.log(
      pad(file, nameW) +
        '  ' +
        (s.passed === null ? '?' : String(s.passed)) +
        ' passed, ' +
        (s.failed === null ? '?' : String(s.failed)) +
        ' failed  (exit ' +
        (r.status === null ? 'signal' : String(r.status)) +
        ')',
    );
  }

  // ---- 3. git grep TEMP- ----
  console.log('');
  console.log('== 3. git grep -n TEMP- ==');
  const grep = runCommand('git', ['grep', '-n', 'TEMP-', '--', ':(exclude)scripts/verify.ts', ':(exclude)docs/DESIGN_NOTES.md']);
  const tempFound = grep.status === 0;
  if (tempFound) {
    overallFailed = true;
    console.log('TEMP-: FOUND');
    if (grep.stdout.trim()) console.log(grep.stdout.trim());
  } else {
    console.log('TEMP-: clean');
  }

  // ---- 4. git status ----
  console.log('');
  console.log('== 4. git status --short ==');
  const status = runCommand('git', ['status', '--short']);
  const statusOut = status.stdout.trim();
  console.log(statusOut.length > 0 ? statusOut : '(clean)');

  // ---- 5. Bảng tổng kết ----
  console.log('');
  console.log('== 5. Summary ==');
  const row = (a: string, b: string, c: string, d: string) =>
    pad(a, nameW) + '  ' + pad(b, 6) + '  ' + pad(c, 6) + '  ' + d;
  const sep = '-'.repeat(nameW + 6 + 6 + 8);
  console.log(row('script', 'passed', 'failed', 'exit'));
  console.log(sep);
  for (const r of results) {
    console.log(
      row(
        r.name,
        r.passed === null ? '?' : String(r.passed),
        r.failed === null ? '?' : String(r.failed),
        r.exit === null ? 'signal' : String(r.exit),
      ),
    );
  }
  console.log(sep);
  console.log(
    row(
      'total',
      anyUnknown ? totalPassed + '+?' : String(totalPassed),
      anyUnknown ? totalFailed + '+?' : String(totalFailed),
      '',
    ),
  );
  console.log('');
  console.log('tsc: ' + (tscOk ? 'OK' : 'FAIL'));
  console.log('TEMP-: ' + (tempFound ? 'FOUND' : 'clean'));
  console.log('');
  console.log('VERIFY: ' + (overallFailed ? 'FAIL' : 'OK'));

  process.exit(overallFailed ? 1 : 0);
}

main();
