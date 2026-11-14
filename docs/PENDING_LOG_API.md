# PENDING_LOG_API — Nhật ký thao tác chờ (op log)

Tài liệu này chép **chính xác** từ code thật (không viết theo trí nhớ) và mô tả API
nhật ký thao tác chờ dùng cho các yêu cầu YC4, YC6, YC7.

Nguồn tham chiếu:

- `utils/opLog.ts` — logic thuần, không import React/RN/expo.
- `hooks/useMangaData.ts` — hook quản lý state + các hàm `record`/`undo`/`commit`/...
- `contexts/AppDataContext.tsx` — interface `AppDataContextValue` public cho UI.

---

## 1. Các kiểu trong `utils/opLog.ts`

```ts
import type { MangaSeries } from '@/types';
import { generateId } from '@/utils/groupOps';

// ---------- Kiểu dữ liệu ----------

/** Một thay đổi của một bộ truyện giữa hai danh sách before/after. */
export interface SeriesChange {
  id: string;
  /** Trạng thái trước; null = mới tạo. */
  before: MangaSeries | null;
  /** Trạng thái sau; null = bị xóa. */
  after: MangaSeries | null;
  /** Vị trí của bộ trong danh sách "before"; null = mới tạo. */
  indexBefore: number | null;
}

/** Chế độ ghi vào lịch sử chính của một thao tác chờ. */
export type HistoryMode = 'now' | 'deferred' | 'none';

/** Một thao tác đang chờ (chưa áp dụng / chưa chốt vào lịch sử). */
export interface PendingOp {
  id: string;
  label: string;
  detail?: string;
  at: number;
  historyMode: HistoryMode;
  changes: SeriesChange[];
}

/** Tóm tắt số lượng thêm/xóa/sửa. */
export interface ChangeSummary {
  added: number;
  removed: number;
  modified: number;
}

/** Trạng thái nhật ký thao tác chờ. */
export interface JournalState {
  ops: PendingOp[];
  truncated: boolean;
}
```

Hằng khởi tạo:

```ts
export const INITIAL_JOURNAL: JournalState = { ops: [], truncated: false };
```

### Các hàm thuần trong `utils/opLog.ts`

```ts
/** So sánh hai danh sách, trả về các thay đổi theo thứ tự xác định. */
export function diffSeriesLists(before: MangaSeries[], after: MangaSeries[]): SeriesChange[]

/** Áp ngược các thay đổi lên danh sách hiện tại để khôi phục trạng thái "before". */
export function applyInverseChanges(changes: SeriesChange[], current: MangaSeries[]): MangaSeries[]

/** Tóm tắt một danh sách thay đổi. */
export function summarizeChanges(changes: SeriesChange[]): ChangeSummary

/** Gộp tác dụng ròng của nhiều thao tác theo id. */
export function netChanges(ops: PendingOp[]): SeriesChange[]

/** Tóm tắt tác dụng ròng của nhiều thao tác. */
export function summarizePendingOps(ops: PendingOp[]): ChangeSummary

/** Tạo một thao tác chờ với các giá trị mặc định. */
export function createPendingOp(
  label: string,
  changes: SeriesChange[],
  opts?: { detail?: string; historyMode?: HistoryMode; now?: number; id?: string },
): PendingOp
```

```ts
/** Đẩy một op vào nhật ký; vượt cap thì bỏ op cũ nhất và đánh dấu truncated. */
export function journalPush(state: JournalState, op: PendingOp, cap = 200): JournalState

/** Lấy op mới nhất ra khỏi nhật ký (LIFO); rỗng thì undoneOp = null. */
export function journalUndo(state: JournalState): { state: JournalState; undoneOp: PendingOp | null }

/** Xóa trắng nhật ký. */
export function journalClear(_state: JournalState): JournalState
```

Quy ước quan trọng (từ header `utils/opLog.ts`):

> Mọi hàm đều thuần: không sửa đối số đầu vào.

---

## 2. Danh sách field / hàm public (từ `AppDataContextValue`)

```ts
pendingOps: PendingOp[];
pendingSummary: ChangeSummary;
pendingNetChanges: SeriesChange[];
sessionOpCount: number;
getSeriesList: () => MangaSeries[];
beginSession: () => void;
record: (label: string, after: MangaSeries[], opts?: { detail?: string; history?: boolean | 'none'; historyAction?: string; historySeries?: MangaSeries }) => boolean;
undo: () => boolean;
undoAll: () => boolean;
commit: (historyLabel?: string) => void;
discard: () => boolean;
clear: () => void;
```

### Ý nghĩa & cách tính từng field

| Field / hàm | Định nghĩa (code thật) |
| --- | --- |
| `pendingOps` | `const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);` |
| `pendingSummary` | `useMemo(() => summarizePendingOps(pendingOps), [pendingOps])` |
| `pendingNetChanges` | `useMemo(() => netChanges(pendingOps), [pendingOps])` |
| `sessionOpCount` | `Math.max(0, pendingOps.length - sessionBase)` |
| `getSeriesList` | `useCallback((): MangaSeries[] => seriesListRef.current, [])` |

### `record`

```ts
const record = useCallback(
  (
    label: string,
    after: MangaSeries[],
    opts?: {
      detail?: string;
      history?: boolean | 'none';
      historyAction?: string;
      historySeries?: MangaSeries;
    },
  ): boolean => {
    const historyMode: HistoryMode =
      opts?.history === 'none' ? 'none' : opts?.history === false ? 'deferred' : 'now';

    const cur = seriesListRef.current;
    if (after === cur) return false;
    const diff = diffSeriesLists(cur, after);
    if (diff.length === 0) return false;

    commitSeriesList(after);

    const op = createPendingOp(label, diff, { detail: opts?.detail, historyMode });
    const prev = pendingOpsRef.current;
    const next = journalPush({ ops: prev, truncated: false }, op);
    const dropped = prev.length + 1 - next.ops.length;
    if (dropped > 0) {
      sessionBaseRef.current = Math.max(0, sessionBaseRef.current - dropped);
      setSessionBase(sessionBaseRef.current);
    }
    commitPendingOps(next.ops);

    if (historyMode === 'now') {
      addHistory(opts?.historyAction ?? label, opts?.detail, opts?.historySeries);
    }

    if (__DEV__) console.log('[OPLOG]', label, next.ops.length); // TEMP-OPLOG

    return true;
  },
  [addHistory, commitSeriesList, commitPendingOps],
);
```

### `undo`

```ts
const undo = useCallback((): boolean => {
  const prev = pendingOpsRef.current;
  if (prev.length === 0) return false;
  const { state, undoneOp } = journalUndo({ ops: prev, truncated: false });
  if (!undoneOp) return false;
  commitSeriesList(applyInverseChanges(undoneOp.changes, seriesListRef.current));
  commitPendingOps(state.ops);
  if (undoneOp.historyMode === 'now') {
    addHistory('Đã hoàn tác', undoneOp.label);
  }
  if (__DEV__) console.log('[OPLOG]', `undo ${undoneOp.label}`, state.ops.length); // TEMP-OPLOG
  return true;
}, [addHistory, commitSeriesList, commitPendingOps]);
```

### `undoAll`

```ts
const undoAll = useCallback((): boolean => {
  const ops = pendingOpsRef.current;
  if (ops.length === 0) return false;
  let working = seriesListRef.current;
  let nowCount = 0;
  for (let i = ops.length - 1; i >= 0; i--) {
    working = applyInverseChanges(ops[i].changes, working);
    if (ops[i].historyMode === 'now') nowCount += 1;
  }
  commitSeriesList(working);
  commitPendingOps([]);
  sessionBaseRef.current = 0;
  setSessionBase(0);
  if (nowCount > 0) {
    addHistory(`Đã hoàn tác ${ops.length} thao tác`);
  }
  if (__DEV__) console.log('[OPLOG]', 'undoAll', 0); // TEMP-OPLOG
  return true;
}, [addHistory, commitSeriesList, commitPendingOps]);
```

### `commit`

```ts
const commit = useCallback(
  (historyLabel?: string) => {
    const ops = pendingOpsRef.current;
    const deferred = ops.filter((op) => op.historyMode === 'deferred');
    if (deferred.length === 0) return;
    const summary = summarizePendingOps(deferred);
    const details = `+${summary.added} / −${summary.removed} / ~${summary.modified}`;
    addHistory(historyLabel ?? 'Đã chốt thay đổi', details);
    commitPendingOps([]);
    sessionBaseRef.current = 0;
    setSessionBase(0);
  },
  [addHistory, commitPendingOps],
);
```

### `discard`

```ts
const discard = useCallback((): boolean => {
  if (pendingOpsRef.current.length === 0) return false;
  undoAll();
  if (pendingOpsRef.current.length > 0) {
    commitPendingOps([]);
    sessionBaseRef.current = 0;
    setSessionBase(0);
  }
  return true;
}, [undoAll, commitPendingOps]);
```

### `clear`

```ts
const clear = useCallback(() => {
  commitPendingOps([]);
  sessionBaseRef.current = 0;
  setSessionBase(0);
}, [commitPendingOps]);
```

---

## 3. Quy ước `historyMode` (`'now' | 'deferred' | 'none'`)

Quy ước được suy ra trực tiếp từ `record`:

```ts
const historyMode: HistoryMode =
  opts?.history === 'none' ? 'none' : opts?.history === false ? 'deferred' : 'now';
```

| `opts.history` | `historyMode` | Hành vi ghi lịch sử |
| --- | --- | --- |
| `true` hoặc bỏ trống | `'now'` | Ghi ngay vào lịch sử: `addHistory(opts?.historyAction ?? label, opts?.detail, opts?.historySeries)`. |
| `false` | `'deferred'` | Chưa ghi; op nằm trong `pendingOps` chờ `commit()` ghi 1 mục tóm tắt. |
| `'none'` | `'none'` | Không bao giờ ghi vào lịch sử (dùng cho thao tác nền như lưu/xóa ảnh). |

Lưu ý:

- `record` trả `false` (không tạo op) khi `after === cur` hoặc `diffSeriesLists` rỗng.
- Op `deferred` chỉ được chốt bằng `commit()`; `commit()` tự trả về (không làm gì) nếu
  không có op `deferred` nào.
- `undo()`/`undoAll()` chỉ ghi mục "Đã hoàn tác" khi op bị hoàn tác có `historyMode === 'now'`.

---

## 4. Quy tắc `beginSession`

```ts
const beginSession = useCallback(() => {
  const ops = pendingOpsRef.current;
  if (!ops.some((op) => op.historyMode === 'deferred')) {
    clear();
  } else {
    sessionBaseRef.current = ops.length;
    setSessionBase(ops.length);
  }
}, [clear]);
```

Diễn giải:

- Nếu **không có** op `deferred` nào đang chờ → `clear()` (xóa trắng pending ops, đặt
  `sessionBase = 0`).
- Nếu **có** op `deferred` đang chờ (từ phiên trước chưa chốt, ví dụ YC6/YC7) →
  đặt `sessionBase = pendingOps.length`, tức `sessionOpCount = Math.max(0, pendingOps.length - sessionBase)`
  chỉ còn đếm các op **mới** phát sinh trong phiên hiện tại, không tính phần dự bị cũ.

---

## 5. Ba ví dụ dùng cho YC4, YC6, YC7

### YC4 — "Thay đổi chờ xác nhận" (thêm bớt rồi mới lưu hoặc hủy)

```ts
// Bắt đầu phiên: đặt mốc sessionBase (hoặc clear nếu không còn op deferred).
beginSession();

// Mỗi thao tác thêm/bớt là một op "chờ" — chưa ghi vào lịch sử chính.
record('Thêm tập', nextListSauKhiThem, { history: false });
record('Bớt tập', nextListSauKhiBot, { history: false, detail: 'Bớt tập 12' });

// Lưu toàn bộ thay đổi đã chờ => ghi 1 mục lịch sử tóm tắt.
commit('Đã xác nhận thay đổi');

// Hoặc hủy toàn bộ => quay về trạng thái trước phiên.
discard();
```

### YC6 — "Danh sách thử" (trial list)

```ts
// Tạo danh sách thử: bắt đầu phiên, mọi thay đổi chỉ là "chờ".
beginSession();

// Thêm/bớt tập vào danh sách thử nhưng chưa chốt vào dữ liệu chính thức.
record('Thêm vào danh sách thử', nextList, { history: false });
record('Bớt khỏi danh sách thử', nextList, { history: false });

// UI đánh dấu các tập trong danh sách thử (viền vàng) và cho phép lọc
// "chỉ hiện những tập có trong danh sách": dùng pendingNetChanges / pendingSummary.

// Nếu mua => chốt: các thay đổi thật sự được cập nhật.
commit('Đã mua: chốt danh sách thử');

// Nếu không mua => loại bỏ/hủy toàn bộ danh sách thử.
discard();
```

### YC7 — Nút "quay lại" Android (undo / thoát khi chưa xác nhận)

```ts
// Nhấn "quay lại" lần đầu => hoàn tác một thao tác gần nhất.
undo();

// Thoát khi chưa xác nhận: KHÔNG gọi commit()/discard()/clear().
// Các op deferred vẫn nằm trong pendingOps; cơ chế tự lưu sẽ đóng gói phần
// chưa xác nhận thành một "danh sách dự bị" như ở YC6.

// Khi mở lại: beginSession() thấy còn op deferred => giữ sessionBase,
// sessionOpCount phản ánh số thao tác chưa xác nhận.
beginSession();
```

---

## 6. Ghi chú bulk operation (không thể hoàn tác xuyên qua)

Các thao tác thay thế toàn bộ danh sách phải gọi `clear()` ngay sau `setSeriesList(...)`
để xóa trắng các op đang chờ, tránh hoàn tác "xuyên qua" thao tác ghi đè hàng loạt:

```ts
setSeriesList(normalizeSeriesList(importedList));
clear();
```

Áp dụng cho:

- `resetToSeed` (`hooks/useMangaData.ts`) — đã gọi `clear()`.
- `restoreFromGoogleSheets` (`contexts/AppDataContext.tsx`) — đã gọi `clear()`.
- Import "Ghi đè" (`app/(tabs)/settings.tsx`) — đã gọi `clear()`.
