# PENDING_LOG_API — Nhật ký thao tác chờ (op log) & chế độ Nháp

> Tài liệu đã được viết lại cho hệ thống NHÁP mới (mô hình A — U3-0/U3b/U3c).
> Cơ chế cũ (`undo`/`undoAll`/`commit`/`discard`/`sessionOpCount`/`sessionBase`, phản hồi
> hoàn tác `undoFeedback*`, nháp tự động ở kết quả tìm kiếm) đã bị gỡ khỏi code lẫn giao diện.
> Tên file giữ nguyên để không phá liên kết ngoài; nội dung đã chỉnh cho khớp code thật.

Nguồn tham chiếu:

- `utils/opLog.ts` — logic thuần cho op chờ (không import React/RN/expo).
- `utils/draftOps.ts` — logic thuần cho chế độ Nháp + chia nhóm nháp.
- `hooks/useMangaData.ts` — hook quản lý state + `record` + vòng đời Nháp.
- `contexts/AppDataContext.tsx` — interface `AppDataContextValue` public cho UI.

---

## 1. Mô hình dữ liệu (mô hình A)

- `seriesList` **đã chứa** thay đổi nháp: `record()` áp dụng ngay (`commitSeriesList(after)`).
- "Nháp" = các `PendingOp` có `historyMode === 'deferred'` chưa chốt. Op `'now'`/`'none'` KHÔNG thuộc nháp.
- Ảnh (`historyMode 'none'`) không bao giờ là mục nháp.
- Bất biến: **`draftMode` tắt ⇒ không còn op `deferred`**.
- Nguồn chân lý "bộ nào có nháp" là `listDraftItems(...)` — cùng nguồn với "Nháp (n)" và trang nháp.
- Back KHÔNG bao giờ đổi dữ liệu, chỉ quay lại màn hình trước.

## 2. Các kiểu trong `utils/opLog.ts`

```ts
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

/** Một thao tác đang chờ (chưa chốt vào lịch sử). */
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

/** Các tập bị chạm của một bộ. */
export interface TouchedChapters {
  numbers: Set<number>;
  specialIds: Set<string>;
}

/** Tổng hợp bộ/tập đang thật sự có mục nháp (dùng vẽ viền vàng). */
export interface TouchedByDeferred {
  seriesIds: Set<string>;
  chapters: Map<string, TouchedChapters>;
}
```

### Các hàm thuần trong `utils/opLog.ts`

```ts
export function diffSeriesLists(before: MangaSeries[], after: MangaSeries[]): SeriesChange[]
export function applyInverseChanges(changes: SeriesChange[], current: MangaSeries[]): MangaSeries[]
export function netChanges(ops: PendingOp[]): SeriesChange[]
export function netChangesOfMode(ops: PendingOp[], mode: HistoryMode): SeriesChange[]
export function summarizeChanges(changes: SeriesChange[]): ChangeSummary
export function summarizePendingOps(ops: PendingOp[]): ChangeSummary
export function resolveHistoryMode(requested: HistoryMode, ops: PendingOp[]): HistoryMode
export function changedChapterNumbers(change: SeriesChange): Set<number>
export function changedSpecialChapterIds(change: SeriesChange): Set<string>
export function createPendingOp(label: string, changes: SeriesChange[], opts?: { detail?: string; historyMode?: HistoryMode; now?: number; id?: string }): PendingOp
export function journalPush(state: JournalState, op: PendingOp, cap = 200): JournalState
export function journalClear(_state: JournalState): JournalState
```

Quy ước quan trọng (từ header `utils/opLog.ts`):

> Mọi hàm đều thuần: không sửa đối số đầu vào.

## 3. Danh sách field / hàm public (từ `AppDataContextValue`)

```ts
pendingOps: PendingOp[];
pendingSummary: ChangeSummary;
pendingNetChanges: SeriesChange[];
pendingDeferredNetChanges: SeriesChange[];
pendingDeferredSummary: ChangeSummary;
pendingTouched: TouchedByDeferred;
hasDeferredOps: boolean;
draftMode: boolean;
countDraft: number;
baseList: MangaSeries[];
draftItems: DraftItem[];
setDraftModeOn: () => void;
exitDraftApply: () => void;
exitDraftDiscard: () => void;
exitDraftIfEmpty: () => void;
revertDraftItem: (item: DraftItem) => void;
revertDraftSeries: (seriesId: string) => { affectedSeriesIds: string[] };
draftGroups: DraftGroupsState;
startSplitGroups: () => void;
ungroupDraft: () => void;
addDraftGroup: () => boolean;
setActiveDraftGroup: (id: string) => void;
moveDraftSeriesToGroup: (seriesId: string, groupId: string) => { movedCount: number };
mergeDraftGroups: (fromId: string, intoId: string) => void;
removeDraftGroup: (groupId: string) => void;
applyDraftGroup: (groupId: string) => void;
flushNow: () => Promise<void>;
getSeriesList: () => MangaSeries[];
record: (label: string, after: MangaSeries[], opts?: { detail?: string; history?: boolean | 'none'; historyAction?: string; historySeries?: MangaSeries }) => boolean;
clear: () => void;
```

### Ý nghĩa & cách tính một số field

| Field | Định nghĩa (code thật) |
| --- | --- |
| `pendingOps` | `const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);` |
| `pendingSummary` | `useMemo(() => summarizePendingOps(pendingOps), [pendingOps])` |
| `pendingNetChanges` | `useMemo(() => netChanges(pendingOps), [pendingOps])` |
| `pendingDeferredNetChanges` | `useMemo(() => netChangesOfMode(pendingOps, 'deferred'), [pendingOps])` |
| `pendingTouched` | `useMemo(() => touchedDraftItems(seriesList, pendingOps), [seriesList, pendingOps])` |
| `hasDeferredOps` | `pendingOps.some((op) => op.historyMode === 'deferred')` |
| `countDraft` | `countDraftItems(seriesList, pendingOps)` |
| `baseList` | `baseListOf(seriesList, pendingOps)` (danh sách "trước nháp", giữ ảnh) |
| `draftItems` | `listDraftItems(seriesList, pendingOps)` |
| `getSeriesList` | `useCallback((): MangaSeries[] => seriesListRef.current, [])` |

### `record` và op `'deferred'`

```ts
const record = useCallback(
  (label, after, opts): boolean => {
    const requestedMode: HistoryMode =
      opts?.history === 'none' ? 'none' : opts?.history === false ? 'deferred' : 'now';
    let historyMode: HistoryMode = resolveHistoryMode(requestedMode, pendingOpsRef.current);
    // Chế độ nháp: mọi op không phải ảnh ('none') đều thành deferred (nháp), kể cả 'now'.
    if (draftModeRef.current && historyMode !== 'none') historyMode = 'deferred';

    const cur = seriesListRef.current;
    if (after === cur) return false;
    const diff = diffSeriesLists(cur, after);
    if (diff.length === 0) return false;

    commitSeriesList(after);                 // mô hình A: áp dụng ngay vào seriesList

    const op = createPendingOp(label, diff, { detail: opts?.detail, historyMode });
    let nextOps = journalPush({ ops: pendingOpsRef.current, truncated: false }, op).ops;
    if (draftModeRef.current && historyMode === 'deferred') {
      nextOps = normalizeDeferredOps(nextOps);   // loại op deferred triệt tiêu (net-zero)
    }
    commitPendingOps(nextOps);

    if (historyMode === 'now') {
      addHistory(opts?.historyAction ?? label, opts?.detail, opts?.historySeries);
    }
    return true;
  },
  [addHistory, commitSeriesList, commitPendingOps],
);
```

| `opts.history` | `historyMode` | Hành vi ghi lịch sử |
| --- | --- | --- |
| `true` hoặc bỏ trống | `'now'` | Ghi ngay: `addHistory(...)`. |
| `false` | `'deferred'` | Chưa ghi; op nằm trong `pendingOps` (nháp). |
| `'none'` | `'none'` | Không bao giờ ghi (ảnh). |

Lưu ý:

- `record` trả `false` (không tạo op) khi `after === cur` hoặc `diffSeriesLists` rỗng.
- Trong chế độ nháp, `resolveHistoryMode` biến op `'now'` thành `'deferred'` khi đang có op `deferred`.

### Vòng đời chế độ Nháp

Nháp chỉ tồn tại khi bấm nút "Nháp".

| Hàm | Hành vi |
| --- | --- |
| `setDraftModeOn()` | Bật `draftMode`, reset nhóm nháp về không chia. |
| `exitDraftIfEmpty()` | Nháp rỗng (`countDraft === 0`): bỏ mọi op `deferred`, tắt `draftMode`. |
| `exitDraftApply()` | Áp dụng toàn bộ nháp: ghi **một** mục lịch sử `"Đã áp dụng nháp"` (`+X / −Y / ~Z`), bỏ op `deferred`, tắt `draftMode`. |
| `exitDraftDiscard()` | Xóa nháp: `revertAll` đưa `seriesList` về trước nháp (giữ ảnh), bỏ op `deferred`, tắt `draftMode`. |
| `revertDraftItem(item)` / `revertDraftSeries(id)` | Bỏ một mục nháp / cả bộ (nháp vẫn bật). |

Mọi hàm tắt nháp đều `flushNow()` để lưu bền ngay.

### Lưu bền nháp

Payload autosave: `{ seriesList, history, attributeGroups, draft }` với
`draft = serializeDraft({ draftMode, ops: pendingOps, groups: draftGroups })`.

- `serializeDraft` gộp mọi thay đổi của một bộ thành **một op duy nhất**
  (`before` = trước nháp, `after` = hiện tại, giữ `at` sớm nhất).
- `parseDraft` đọc lại chịu được file cũ/thiếu trường/sai kiểu; đếm `droppedCount` cho mục hỏng.
- Chỉ op `deferred` được lưu; op `'now'`/`'none'` không nằm trong nháp.

### Chia nhóm nháp I–V

- Tối đa `MAX_DRAFT_GROUPS = 5`, nhãn hiển thị I..V (`getGroupLabel`).
- Nhóm nháp n ≙ nhãn Nhóm n: id cố định `g1..g5`, nhãn La Mã suy từ id (`groupIdForTag`/`groupTagOfId`).
- `DraftGroupsState.seriesToGroup` là **nguồn chân lý duy nhất**: `seriesId → groupId`.
- Nháp KHÔNG tự chia (`mode:'none'`); nút chia `startSplitGroups` → `splitDraftByTags` chia theo
  các nhãn đang có trong nháp (cụm cha-con lấy nhãn của bộ vào nháp ĐẦU TIÊN).
- Bộ mới vào nháp ở mode `groups` gán theo nhãn (`assignSeriesToGroup`, thiếu ≡ 1), tạo nhóm nếu thiếu.
- Xem thêm docs/GROUP_TAG.md mục "Nháp ↔ nhãn (Việc 3)".

### Áp dụng nháp (applyAll / applyGroup)

- `applyAll(list, ops, groups)`: bỏ mọi op `deferred` (trả về làm `applied`), giữ op `'now'`/`'none'`, xóa `seriesToGroup`.
- `exitDraftApply` dùng `applyAll` và ghi **một mục lịch sử gộp** `"Đã áp dụng nháp"`.
- `applyGroup(list, ops, groups, groupId)`: chỉ áp dụng op `deferred` của nhóm đó (kèm cụm cha-con), trả `applied` + phần còn lại.
- `applyDraftGroup(groupId)` (hook) ghi **một mục lịch sử mang tên nhóm** (giờ lúc áp dụng):
  `"Đã áp dụng nhóm nháp"` → `Nhóm {I..V}: +X / −Y / ~Z`.

### Export & Back

- Export JSON/Sheets **không chứa nháp** và **không chứa lịch sử**:
  payload chỉ có `{ exportedAt, seriesList, attributeGroups }` (`buildExportJsonPayload`).
- Back (Android) khi ở màn chi tiết → quay lại màn trước; khi đang có nháp → hộp thoại
  Giữ nháp & thoát / Áp dụng & thoát / Xóa nháp & thoát; Back **không đổi dữ liệu**.

### Ghi chú bulk operation

Thao tác thay thế toàn bộ danh sách gọi `clear()` ngay sau `setSeriesList(...)` để xóa trắng
op đang chờ: `resetToSeed` (`hooks/useMangaData.ts`), `restoreFromGoogleSheets`
(`contexts/AppDataContext.tsx`), Import "Ghi đè" (`app/(tabs)/settings.tsx`).
