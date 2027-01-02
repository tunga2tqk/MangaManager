/**
 * Logic sắp xếp tên theo bảng chữ cái tiếng Việt (thuần ABC).
 * Không import React/React Native; chỉ là hàm thuần chạy được bằng tsx.
 * Không dùng localeCompare, Intl hay regex \p{...}.
 */

export type SortMode = 'abc';

/** Chiều sắp xếp: 'asc' = tăng (A→Z), 'desc' = giảm (Z→A). */
export type SortDirection = 'asc' | 'desc';

/** Chiều mặc định của từng mục sắp xếp; sau này thêm mục ngày chỉ cần thêm 'date': 'desc'. */
const SORT_MODE_DEFAULT_DIRECTION: Readonly<Record<SortMode, SortDirection>> = {
  abc: 'asc',
};

/** Chiều mặc định của một mục (mục chưa khai báo → 'asc'). */
export function defaultSortDirection(mode: SortMode): SortDirection {
  return SORT_MODE_DEFAULT_DIRECTION[mode] ?? 'asc';
}

/**
 * Tính lựa chọn khi bấm một mục sắp xếp:
 * - bấm mục đang chọn → đảo chiều;
 * - bấm mục khác → mục đó với chiều mặc định của nó.
 * Hàm thuần, không sửa tham số vào.
 */
export function chooseSortOption(
  currentMode: SortMode,
  currentDirection: SortDirection,
  clickedMode: SortMode,
): { mode: SortMode; direction: SortDirection } {
  if (clickedMode === currentMode) {
    return { mode: clickedMode, direction: currentDirection === 'asc' ? 'desc' : 'asc' };
  }
  return { mode: clickedMode, direction: defaultSortDirection(clickedMode) };
}

/** Xếp hạng thanh điệu: ngang < huyền < hỏi < ngã < sắc < nặng. */
const TONE_NONE = 0;
const TONE_HUYEN = 1;
const TONE_HOI = 2;
const TONE_NGA = 3;
const TONE_SAC = 4;
const TONE_NANG = 5;

/**
 * Bảng chữ cái tiếng Việt + f/j/w/z (theo đề bài): tổng 33 chữ.
 * Thứ tự chỉ số dùng để so chữ cái ở mức 1.
 */
const LETTER_ORDER: Readonly<Record<string, number>> = {
  a: 0,
  'ă': 1,
  'â': 2,
  b: 3,
  c: 4,
  d: 5,
  'đ': 6,
  e: 7,
  'ê': 8,
  f: 9,
  g: 10,
  h: 11,
  i: 12,
  j: 13,
  k: 14,
  l: 15,
  m: 16,
  n: 17,
  o: 18,
  'ô': 19,
  'ơ': 20,
  p: 21,
  q: 22,
  r: 23,
  s: 24,
  t: 25,
  u: 26,
  'ư': 27,
  v: 28,
  w: 29,
  x: 30,
  y: 31,
  z: 32,
};

/** Dấu tạo chữ cái riêng: ă (U+0306), â/ê/ô (U+0302), ơ/ư (U+031B). */
const LETTER_FORMING = new Set(['\u0306', '\u0302', '\u031b']);

/** Dấu thanh: huyền, sắc, ngã, hỏi, nặng. */
const TONE_MARK_RANK: Readonly<Record<string, number>> = {
  '\u0300': TONE_HUYEN,
  '\u0301': TONE_SAC,
  '\u0303': TONE_NGA,
  '\u0309': TONE_HOI,
  '\u0323': TONE_NANG,
};

interface LetterInfo {
  /** 0..32 với chữ trong bảng; -1 với chữ ngoài bảng. */
  rank: number;
  /** Mã các ký tự của chữ ngoài bảng (để so theo mã Unicode). */
  codes: number[];
  /** 0..5 theo bảng thanh điệu. */
  tone: number;
  /** 0 = thường, 1 = hoa. */
  upper: number;
}

interface NumberSegment {
  kind: 'number';
  /** Dãy số đã bỏ số 0 đầu (giữ ít nhất 1 ký tự). */
  value: string;
  /** Số chữ số 0 đứng đầu. */
  leadingZeros: number;
}

interface LetterSegment {
  kind: 'letter';
  letters: LetterInfo[];
}

type Segment = NumberSegment | LetterSegment;

interface Prepared {
  segments: Segment[];
  tones: number[];
  cases: number[];
  nfc: string;
}

function isCombiningMark(ch: string): boolean {
  const code = ch.codePointAt(0) as number;
  return code >= 0x0300 && code <= 0x036f;
}

function isFullwidthPunctuation(code: number): boolean {
  return (
    (code >= 0xff01 && code <= 0xff0f) ||
    (code >= 0xff1a && code <= 0xff20) ||
    (code >= 0xff3b && code <= 0xff40) ||
    (code >= 0xff5b && code <= 0xff65) ||
    (code >= 0xffe0 && code <= 0xffee)
  );
}

function isEmojiBase(code: number): boolean {
  return code >= 0x1f000 && code <= 0x1faff;
}

/**
 * Ký tự ngoài ASCII không phải chữ (dấu câu/ký hiệu/khoảng trắng/emoji) — chỉ là ranh giới đoạn.
 * Chữ thật (đ, chữ Latin có dấu, Nhật, Hàn, Trung) nằm ngoài các khoảng này nên vẫn là chữ.
 */
function isNonAsciiBoundary(code: number): boolean {
  if (code >= 0x0080 && code <= 0x00bf) return true;
  if (code === 0x00d7 || code === 0x00f7) return true; // × ÷
  if (code >= 0x2000 && code <= 0x2bff) return true;
  if (code >= 0x3000 && code <= 0x303f) return true;
  if (isFullwidthPunctuation(code)) return true;
  if (code === 0xfeff) return true;
  if (isEmojiBase(code)) return true;
  return false;
}

function isLetterBase(base: string): boolean {
  const code = base.codePointAt(0) as number;
  if (code >= 0x61 && code <= 0x7a) return true;
  if (code < 0x80) return false;
  return !isNonAsciiBoundary(code);
}

function isForeignBase(base: string): boolean {
  return !((base >= 'a' && base <= 'z') || base === 'đ');
}

/** Ghép dấu tạo chữ cái riêng vào chữ gốc (đã hạ thường). */
function formVietnameseLetter(base: string, marks: readonly string[]): string {
  if (base === 'a') {
    if (marks.includes('\u0306')) return 'ă';
    if (marks.includes('\u0302')) return 'â';
    return 'a';
  }
  if (base === 'e') {
    if (marks.includes('\u0302')) return 'ê';
    return 'e';
  }
  if (base === 'o') {
    if (marks.includes('\u031b')) return 'ơ';
    if (marks.includes('\u0302')) return 'ô';
    return 'o';
  }
  if (base === 'u') {
    if (marks.includes('\u031b')) return 'ư';
    return 'u';
  }
  return base; // b, c, d, đ, f, ... không đổi.
}

function buildLetterInfo(base: string, marks: readonly string[], upper: number): LetterInfo {
  let tone = TONE_NONE;
  for (const m of marks) {
    const t = TONE_MARK_RANK[m];
    if (t !== undefined) {
      tone = t;
      break;
    }
  }

  const foreignMark = marks.some(
    (m) => !LETTER_FORMING.has(m) && TONE_MARK_RANK[m] === undefined,
  );
  const foreign = isForeignBase(base) || foreignMark;

  if (!foreign) {
    const letter = formVietnameseLetter(base, marks);
    return { rank: LETTER_ORDER[letter] ?? -1, codes: [], tone, upper };
  }

  const codes = [base.codePointAt(0) as number, ...marks.map((m) => m.codePointAt(0) as number)];
  return { rank: -1, codes, tone: TONE_NONE, upper };
}

/** Bỏ số 0 ở đầu dãy số nhưng giữ ít nhất 1 chữ số. */
function stripLeadingZeros(digits: string): string {
  let i = 0;
  while (i < digits.length - 1 && digits[i] === '0') i += 1;
  return digits.slice(i);
}

/** Tách tên thành các đoạn chữ/số; khoảng trắng và dấu câu chỉ là ranh giới đoạn. */
function prepare(name: string): Prepared {
  const segments: Segment[] = [];
  const tones: number[] = [];
  const cases: number[] = [];
  let letterBuf: LetterInfo[] = [];
  let digitBuf: string[] = [];

  const flushLetters = (): void => {
    if (letterBuf.length > 0) {
      segments.push({ kind: 'letter', letters: letterBuf });
      letterBuf = [];
    }
  };
  const flushDigits = (): void => {
    if (digitBuf.length > 0) {
      const digits = digitBuf.join('');
      const value = stripLeadingZeros(digits);
      segments.push({ kind: 'number', value, leadingZeros: digits.length - value.length });
      digitBuf = [];
    }
  };

  let currentBase: string | null = null;
  let currentMarks: string[] = [];
  let currentUpper = 0;

  const flushCluster = (): void => {
    if (currentBase === null) return;
    const code = currentBase.codePointAt(0) as number;
    if (code >= 0x30 && code <= 0x39) {
      flushLetters();
      digitBuf.push(currentBase);
    } else if (isLetterBase(currentBase)) {
      flushDigits();
      const info = buildLetterInfo(currentBase, currentMarks, currentUpper);
      letterBuf.push(info);
      tones.push(info.tone);
      cases.push(info.upper);
    } else {
      flushLetters();
      flushDigits();
    }
    currentBase = null;
    currentMarks = [];
    currentUpper = 0;
  };

  for (const ch of name) {
    if (isCombiningMark(ch)) {
      currentMarks.push(ch);
      continue;
    }
    flushCluster();
    const lower = ch.toLowerCase();
    const nfd = Array.from(lower.normalize('NFD'));
    currentBase = nfd[0] ?? ch;
    currentMarks = nfd.slice(1);
    currentUpper = ch !== lower ? 1 : 0;
  }
  flushCluster();

  flushLetters();
  flushDigits();

  return { segments, tones, cases, nfc: name.normalize('NFC') };
}

function compareLetter(a: LetterInfo, b: LetterInfo): number {
  if (a.rank >= 0 && b.rank >= 0) return a.rank - b.rank;
  if (a.rank >= 0) return -1; // chữ trong bảng đứng trước chữ ngoài bảng.
  if (b.rank >= 0) return 1;
  const len = Math.min(a.codes.length, b.codes.length);
  for (let i = 0; i < len; i += 1) {
    if (a.codes[i] !== b.codes[i]) return a.codes[i] - b.codes[i];
  }
  return a.codes.length - b.codes.length;
}

function compareNumberValue(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return (a.codePointAt(i) as number) - (b.codePointAt(i) as number);
  }
  return 0;
}

function compareSegment(a: Segment, b: Segment): number {
  if (a.kind === 'number' && b.kind === 'number') return compareNumberValue(a.value, b.value);
  if (a.kind === 'number') return -1; // số đứng trước chữ.
  if (b.kind === 'number') return 1;
  const len = Math.min(a.letters.length, b.letters.length);
  for (let i = 0; i < len; i += 1) {
    const d = compareLetter(a.letters[i], b.letters[i]);
    if (d !== 0) return d;
  }
  return a.letters.length - b.letters.length;
}

function compareSequence(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function compareNfc(a: string, b: string): number {
  const ca = Array.from(a);
  const cb = Array.from(b);
  const len = Math.min(ca.length, cb.length);
  for (let i = 0; i < len; i += 1) {
    const x = ca[i].codePointAt(0) as number;
    const y = cb[i].codePointAt(0) as number;
    if (x !== y) return x - y;
  }
  return ca.length - cb.length;
}

/**
 * So sánh hai Prepared theo 5 mức: chữ/số (bỏ thanh) → thanh → số 0 đầu → hoa/thường → mã NFC.
 * Trả < 0 nếu a đứng trước b, > 0 nếu a đứng sau, 0 nếu bằng nhau.
 */
function comparePrepared(pa: Prepared, pb: Prepared): number {
  // Mức 1: so từng đoạn, bỏ qua thanh điệu.
  const segLen = Math.min(pa.segments.length, pb.segments.length);
  for (let i = 0; i < segLen; i += 1) {
    const d = compareSegment(pa.segments[i], pb.segments[i]);
    if (d !== 0) return d;
  }
  if (pa.segments.length !== pb.segments.length) {
    return pa.segments.length - pb.segments.length; // đoạn/tên ngắn hơn đứng trước.
  }

  // Mức 2: thanh điệu, xét từ trái sang phải.
  const toneDiff = compareSequence(pa.tones, pb.tones);
  if (toneDiff !== 0) return toneDiff;

  // Mức 3: số 0 ở đầu (ít hơn đứng trước).
  for (let i = 0; i < pa.segments.length; i += 1) {
    const sa = pa.segments[i];
    const sb = pb.segments[i];
    if (sa.kind === 'number' && sb.kind === 'number' && sa.leadingZeros !== sb.leadingZeros) {
      return sa.leadingZeros - sb.leadingZeros;
    }
  }

  // Mức 4: hoa/thường (chữ thường đứng trước).
  const caseDiff = compareSequence(pa.cases, pb.cases);
  if (caseDiff !== 0) return caseDiff;

  // Mức 5: so chuỗi gốc đã NFC theo mã ký tự.
  return compareNfc(pa.nfc, pb.nfc);
}

/**
 * So sánh hai tên theo 5 mức: chữ/số (bỏ thanh) → thanh → số 0 đầu → hoa/thường → mã NFC.
 * Trả < 0 nếu a đứng trước b, > 0 nếu a đứng sau, 0 nếu bằng nhau.
 */
export function compareNames(a: string, b: string): number {
  return comparePrepared(prepare(a), prepare(b));
}

/**
 * Sắp xếp danh sách theo tên, trả MẢNG MỚI, không sửa mảng vào.
 * Mỗi tên chỉ prepare MỘT lần rồi mới sort; tên bằng nhau (comparePrepared = 0) thì so id
 * để kết quả không phụ thuộc thứ tự đầu vào. getName/getId cho phép tên/id nằm ở trường lồng.
 * 'desc' là đảo hoàn toàn của 'asc' (kể cả phần tie theo id).
 */
export function sortByKey<T>(
  list: readonly T[],
  getName: (item: T) => string,
  getId: (item: T) => string,
  direction: SortDirection = 'asc',
): T[] {
  const sorted = list
    .map((item) => ({ item, prepared: prepare(getName(item)), id: getId(item) }))
    .sort((a, b) => {
      const d = comparePrepared(a.prepared, b.prepared);
      if (d !== 0) return d;
      return compareNfc(a.id, b.id);
    })
    .map((entry) => entry.item);
  return direction === 'desc' ? sorted.reverse() : sorted;
}

export function sortByName<T extends { id: string; name: string }>(
  list: readonly T[],
  direction: SortDirection = 'asc',
): T[] {
  return sortByKey(list, (item) => item.name, (item) => item.id, direction);
}
