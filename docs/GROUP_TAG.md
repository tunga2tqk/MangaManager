# Nhãn nhóm (groupTag) — Lát dữ liệu

Mỗi bộ truyện (`MangaSeries`) có thể mang một nhãn nhóm `groupTag?: GroupTag`,
với `GroupTag = 1 | 2 | 3 | 4 | 5`.

## Quy ước dữ liệu

- Giá trị hợp lệ = kiểu `number`, số nguyên, trong `1..5`.
- Mọi giá trị khác (0, 6, -1, 1.5, NaN, Infinity, '3', null, boolean, object, mảng)
  đều KHÔNG hợp lệ và coi như **thiếu**.
- **Thiếu ⇒ đọc là 1** (qua `getGroupTag`/`normalizeGroupTag`).
- Nhưng trường thiếu thì **giữ nguyên là thiếu** trong dữ liệu: tuyệt đối KHÔNG tự
  ghi `groupTag: 1` vào các bộ chưa có trường, và KHÔNG thêm khóa `groupTag: undefined`
  tường minh (dùng spread có điều kiện).

Các hàm thuần nằm trong `utils/groupTagOps.ts`:
`parseGroupTag`, `normalizeGroupTag`, `getGroupTag`, `matchesGroupTags`,
`filterByGroupTags`, `countByGroupTag`, `sanitizeGroupTagField`.

## Các đường dữ liệu nhãn đi qua

| Đường | Hành vi |
| --- | --- |
| Export JSON | Ghi `groupTag` nguyên vẹn (có thì ghi, thiếu thì không có khóa). |
| Import Trộn (khớp id) | File CÓ nhãn hợp lệ → ghi đè nhãn hiện tại; file THIẾU → giữ nhãn hiện có. Bộ mới lấy theo file (thiếu thì thiếu). |
| Import Ghi đè | Dữ liệu file thắng hoàn toàn (thiếu ⇒ thiếu ⇒ đọc là 1). |
| Khôi phục Google Sheets | Như Ghi đè: dữ liệu backup thắng hoàn toàn. |
| CSV | KHÔNG mang nhãn; nhập CSV ⇒ nhãn thiếu ⇒ 1. |

## Quy tắc Trộn khi file thiếu nhãn

- Bản trong file có nhãn hợp lệ → ghi đè nhãn hiện tại của bộ khớp id.
- Bản trong file thiếu nhãn → GIỮ nhãn hiện có của bộ đó (nếu có).
- Bộ mới (không khớp id) → lấy theo file (thiếu thì vẫn thiếu).

Chữ ký nội dung (`contentSignature` trong `utils/importOps.ts`) chuẩn hóa nhãn để
**thiếu ≡ 1** và **1 ≠ 2**, nên việc đếm "bộ đã đổi" khi trộn/khôi phục không báo
sai khi chỉ khác nhau giữa "thiếu" và "1".

## Ghi chú cho người duy trì Apps Script

Payload sao lưu gửi lên Google Sheets là JSON nguyên bộ truyện. Apps Script phải
truyền **nguyên vẹn mọi trường** (đặc biệt là `groupTag`). Nếu làm rơi `groupTag`,
nhãn chỉ trở về mặc định 1 — không làm mất dữ liệu khác.

## Lát 2 — Nhãn dính (sticky) + giao diện

Nhãn nhóm được xử lý **đối xứng với ảnh** (coverImageUri/galleryImageUris) như một
trường "dính" (`historyMode: 'none'`), KHÔNG phải dữ liệu nháp.

### Quy tắc nhãn dính

- Đổi nhãn (form tạo/sửa hoặc nút nhanh trong trang chi tiết) ghi **NGAY** vào dữ
  liệu thật qua kênh `record(..., { history: 'none' })` — đúng kênh mà ảnh bìa/ảnh phụ
  đang dùng. Nhờ `historyMode === 'none'`:
  - KHÔNG bị ép thành op nháp khi đang bật Nháp,
  - KHÔNG sinh viền vàng, KHÔNG sinh mục nháp, KHÔNG ghi lịch sử,
  - vẫn kích hoạt tự lưu như ảnh.
- Khi đang chia nhóm nháp (mode `groups`), ĐỔI NHÃN còn dời CẢ CỤM nháp sang nhóm nhãn mới
  qua `retagClusterInGroups` — KHÔNG đổi nhãn thật của thành viên khác (xem mục "Nháp ↔ nhãn
  (Việc 3)").
- Hủy nháp / Áp dụng nháp / Xóa nháp **KHÔNG** kéo nhãn về giá trị cũ: các hàm
  revert (`baseListOf`, `revertSeriesSet`, `revertSeries`, `revertGroup`,
  `removeGroupAndRevert`, `revertSeriesInfo`, …) giữ `groupTag` HIỆN TẠI của bộ,
  giống cách giữ ảnh (`withImages`/`preserveImages` trong `utils/draftOps.ts`).
  - Bộ hiện tại có nhãn hợp lệ → kết quả giữ đúng giá trị đó.
  - Bộ hiện tại THIẾU khóa → kết quả THIẾU khóa (dùng `delete`, không gán
    `groupTag: undefined`).
- Các phép so sánh "bộ/tập có khác trước khi nháp không" (`infoChanged`,
  `changedInfoFieldLabels`, `contentSignature`) không tính nhãn ⇒ đổi nhãn một mình
  không sinh viền vàng/mục nháp; bộ có thay đổi thật khác vẫn bị tính đúng như cũ.
- Nhãn ↔ nhóm nháp giờ đồng bộ: xem mục "Nháp ↔ nhãn (Việc 3)" (đã cài ở Lát 3a/3b/3b-fix).

### Hàm mới (utils/groupTagOps.ts)

| Hàm | Mô tả |
| --- | --- |
| `setGroupTagInList(list, seriesId, tag)` | Đặt nhãn cho đúng một bộ (kể cả bộ lớn), không đột biến, giữ tham chiếu bộ khác. Trả CHÍNH list khi tag không hợp lệ / không tìm thấy / no-op (thiếu→1). |
| `sameSeriesIgnoringGroupTag(a, b)` | So sánh hai bộ bỏ qua khóa `groupTag`. |
| `sameSeriesListIgnoringGroupTag(a, b)` | So sánh hai danh sách theo id bỏ qua khóa `groupTag`. |

### Nơi dùng

- `hooks/useMangaData.ts` — `setSeriesGroupTag(seriesId, tag)`: lấy danh sách hiện
  tại từ `seriesListRef.current`, gọi `setGroupTagInList`, no-op nếu không đổi, ngược
  lại `record('Đổi nhóm bộ truyện', next, { history: 'none' })`.
- `contexts/AppDataContext.tsx` — phơi `setSeriesGroupTag` ra context.
- `app/(tabs)/index.tsx` — form tạo/sửa có hàng "Nhóm" 1–5 cho MỌI bộ (kể cả bộ lớn);
  `handleSaveSeries` thêm `groupTag` cho bộ MỚI (kể cả bộ lớn), và với bộ SỬA thì đổi nhãn qua
  `setSeriesGroupTag` (không đưa nhãn mới vào `record(history:true)`).
- `components/MangaDetailModal.tsx` — hàng "Nhóm" 5 nút ở header (một hàng, chia đều), gọi
  `onGroupTagChange(tag)`.

## Lát 2b — Đảo quyết định: bộ lớn CŨNG có nhãn

- Quyết định cũ "bộ lớn (container) không có nhãn" bị **ĐẢO**: MỌI bộ, kể cả bộ lớn
  (`isGroup === true`), đều hiện và ghi nhãn Nhóm 1–5 trong form tạo/sửa và trang chi tiết.
- `setGroupTagInList` không còn bỏ qua bộ lớn; hàm `canHaveGroupTag` đã bị **XÓA** (không còn nơi dùng).
- Đường dữ liệu (Export JSON / Import Trộn / Import Ghi đè / Khôi phục Sheets /
  `normalizeSeriesList`) **KHÔNG phân biệt bộ lớn**: nhãn của bộ lớn đi qua y hệt bộ thường
  (xem bảng "Các đường dữ liệu nhãn đi qua" ở trên).
- Bộ lớn tạo **không qua form** (`computeCreateGroup`) vẫn KHÔNG ghi nhãn (thiếu ≡ 1);
  bộ lớn tạo/sửa qua form ghi `groupTag` như bộ thường.

### Đã làm (Lát 3)

- Đồng bộ nhãn ↔ nhóm nháp (I–V) đã cài ở Lát 3a/3b/3b-fix: xem mục "Nháp ↔ nhãn (Việc 3)".

## Lát 4 — Lọc theo Nhóm (Bộ lọc)

- Hàng "Nhóm" 5 nút 1–5 trong Bộ lọc, chọn nhiều; trạng thái lưu trong `selectedGroupMask`
  (mặt nạ bit: bit (tag − 1) ứng với nhãn 1..5, giá trị 0..31; 0 = không lọc).
- Nhiều nhóm chọn cùng lúc là **OR**; lọc Nhóm kết hợp **AND** với lọc tag hiện có.
- Áp cho lưới chính và panel "Còn thiếu"/"Tất cả" trong Bộ lọc; KHÔNG áp cho ô tìm kiếm
  Trang chủ. (Thay đổi Việc 8, ngày 2026-12-05: trước đó panel không bị lọc nhóm.)
- Chỉ trong phiên (useState), KHÔNG lưu bền, KHÔNG vào export/import/Sheets/settings.
- Chỉ xét nhãn của CHÍNH bộ đó, KHÔNG kế thừa từ cha/con; bộ lớn tính theo nhãn của chính nó.
- Nút ↺ Đặt lại xóa luôn mask nhóm (về 0).
- Hàm thuần nằm trong `utils/groupFilterOps.ts`: `toggleGroupBit`, `hasGroupFilter`,
  `maskToTags`, `matchesGroupMask`, `filterByGroupMask` (test ở scripts/test-groupfilter.ts).

## Nháp ↔ nhãn (Việc 3)

- Nhóm nháp n ≙ nhãn Nhóm n; id cố định `g1..g5` (`groupIdForTag`, utils/draftOps.ts:441),
  nhãn La Mã I–V suy từ id (`groupTagOfId`, :446; `getGroupLabel`, :461). `groups` luôn sắp
  theo nhãn tăng dần, cho phép thiếu nhóm giữa chừng; `MAX_DRAFT_GROUPS = 5` (:33).
  `seriesToGroup` là nguồn chân lý duy nhất (seriesId → groupId, :44); `activeGroupId` còn
  trong state nhưng KHÔNG dùng để gán nhóm cho bộ mới vào nháp.
- Nháp KHÔNG tự chia: bật nháp giữ `mode:'none'` dù có nhiều nhãn. Nút chia
  (`startSplitGroups`, hooks/useMangaData.ts:466 → `splitDraftByTags`, utils/draftOps.ts:701)
  chia theo các nhãn đang có trong nháp; cụm cha-con lấy nhãn của bộ vào nháp ĐẦU TIÊN (bộ
  bị xóa lấy nhãn từ `baseListOf`); chỉ 1 nhãn n (hoặc nháp rỗng, n=1) → vẫn tạo 2 nhóm n và
  n+1 (n=5 thì 4), nhóm kế rỗng.
- Bộ mới vào nháp ở mode `groups`: `assignSeriesToGroup` (utils/draftOps.ts:601) gán theo nhãn
  (thiếu ≡ 1), tạo nhóm nếu thiếu; cụm đã có nhóm giữ nhóm.
- Đổi nhãn khi đang Nháp (`setSeriesGroupTag` → record `'none'` → `retagClusterInGroups`,
  utils/draftOps.ts:731): chỉ khi mode `groups` và bộ đã có trong `seriesToGroup` thì dời CẢ
  CỤM sang nhóm nhãn mới (tạo nhóm nếu thiếu), KHÔNG đổi nhãn thật của thành viên khác; nhóm
  cũ bỏ trống vẫn giữ. Không viền vàng/mục nháp/lịch sử.
- Chuyển nhóm thủ công (`moveDraftSeriesToGroup`, hooks/useMangaData.ts:511):
  `moveSeriesToGroup` (utils/draftOps.ts:637) + ĐỔI NHÃN THẬT cả cụm qua
  `getTagMovesForGroupMove` (:758), một lần record `'none'`. Gộp nhóm (`mergeDraftGroups`,
  hooks/useMangaData.ts:542): nhãn thật các bộ trong nhóm bị gộp đổi sang nhãn nhóm đích qua
  `getTagMovesForGroupMerge` (utils/draftOps.ts:788).
- QUYẾT ĐỊNH 2026-12-06 (3b-fix): gộp/xóa/relabel mà còn 1 nhóm → GIỮ mode `groups` với nhóm
  đó (kể cả rỗng); 0 nhóm → `'none'` (`EMPTY_DRAFT_GROUPS`); thoát chế độ chia bằng nút
  "Không chia" tường minh (`ungroupDraft`, hooks/useMangaData.ts:480, về `'none'` giữ nguyên
  mọi mục nháp và nhãn thật); `sanitizeDraftGroups` (utils/draftOps.ts:854) cho phép `groups`
  với 1 nhóm; `splitDraftByTags` vẫn luôn ra ≥2 nhóm.
- Ràng buộc bất biến: dữ liệu toàn nhãn 1 + mode `'none'` ⇒ hành vi y hệt trước Lát 3; lọc Nhóm
  (Lát 4) không bị ảnh hưởng.
