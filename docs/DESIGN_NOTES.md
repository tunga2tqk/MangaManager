# DESIGN_NOTES — Ghi chú thiết kế & quy ước

Tài liệu ngắn cho người duy trì và AI. Mọi khẳng định về mã đều đối chiếu code thật và
dẫn file (kèm số dòng gần đúng); chỗ chưa xác minh được đánh dấu "(CẦN XÁC MINH)".

## 1. Mục đích & cách kiểm

- File này tóm tắt mô hình dữ liệu, quy ước nháp/nhãn/cỡ hiển thị và các quyết định đã
  chốt/đã đổi để đối chiếu nhanh khi sửa mã.
- Kiểm toàn bộ: `npm run verify` — chạy `tsx scripts/verify.ts` (gõ type + chạy mọi
  `scripts/test-*.ts` + `git grep -n TEMP-` + `git status --short`).
- Bước git grep TEMP- của `npm run verify` loại trừ hai file `scripts/verify.ts` và
  `docs/DESIGN_NOTES.md` vì chính chúng nhắc chữ đó; file mới tự khớp thì bổ sung danh sách loại trừ.
- Quy ước test: chỉ file khớp mẫu `scripts/test-*.ts` mới là script test được verify tự
  chạy. `scripts/verify.ts` và `scripts/make-history-fixture.ts` không khớp mẫu nên không chạy.
- Quy ước log: mã ứng dụng không dùng console.log/debug/info; console.error/warn được giữ cho lỗi thật.

## 2. Mô hình dữ liệu (types/index.ts)

- `MangaSeries` (types/index.ts:26-38): `id`, `name`, `totalChapters`, `tags?`,
  `chapters: Chapter[]`, `specialChapters?`, `coverImageUri?`, `galleryImageUris?`,
  `parentId?` (id bộ lớn chứa bộ này; null/undefined = bộ độc lập), `isGroup?`
  (true = bộ lớn), `groupTag?` (Nhóm 1–5).
- `Chapter` (types/index.ts:9-14): `number: number` (khóa tập thường; theo quy ước luôn
  là số nguyên dương), `status`, `tags?`, `count?` (số bản đã có, nếu > 1 là bản trùng).
- `SpecialChapter` (types/index.ts:16-22): `id: string` (khóa), `name`, `status`,
  `tags?`, `count?` (bản trùng).
- `GroupTag = 1 | 2 | 3 | 4 | 5` (types/index.ts:24).
- `totalChapters` là số tập thường, hợp lệ từ 0 trở lên: bộ có thể 0 tập thường (chỉ có
  tập đặc biệt, hoặc chưa có tập nào). Tổng theo dõi = `totalChapters` + số tập đặc biệt
  (components/MangaCard.tsx:21-23, `getTrackedCount`).

## 3. Nháp (mô hình A)

- Chỉ có nháp khi bấm nút Nháp: `setDraftModeOn` bật `draftMode` + reset nhóm nháp về
  không chia (hooks/useMangaData.ts:373-379).
- Khi bật, mọi thao tác trừ ảnh và nhãn Nhóm 1–5 đều thành nháp: `record` ép `deferred`
  khi `draftModeRef.current && historyMode !== 'none'` (hooks/useMangaData.ts:284-287).
  Ảnh và nhãn đi kênh `history:'none'` (nhãn qua `setSeriesGroupTag`, useMangaData.ts:347-371;
  đang chia nhóm thì còn dời cả cụm nháp sang nhóm nhãn mới, :355-364).
- Tắt khi rỗng → tắt luôn: `exitDraftIfEmpty` (useMangaData.ts:408-420). Tắt khi còn nháp
  → Áp dụng (`exitDraftApply`, :381-395) / Xóa nháp (`exitDraftDiscard`, :397-406) / Hủy
  (đóng panel, không gọi hàm).
- Bất biến: `draftMode` tắt ⇒ không còn op `deferred` và không còn nhóm nháp
  (useMangaData.ts:408-420; nhóm reset về `EMPTY_DRAFT_GROUPS`).
- Tạm tắt nháp (`draftPaused`): bấm tab Nháp khi đang bật → `pauseDraft`
  (useMangaData.ts:472-492) tắt `draftMode`, bật `draftPaused`, giữ nguyên nháp + nhóm
  (hết mục nháp thì tắt hẳn). Khi tạm tắt, thao tác mới ghi thẳng: `record` dịch bản gốc nháp
  qua `rebaseDraftOps` (draftOps.ts:1116-1150) rồi mới ghi op mới (useMangaData.ts:318).
  Bấm tab lần nữa → `setDraftModeOn` bật lại GIỮ nhóm (useMangaData.ts:411-419).
  Còn nháp (bật hoặc tạm tắt) thì chặn Import/Khôi phục mẫu/Khôi phục Sheets (Alert "Đang có nháp").
  Back khi tạm tắt KHÔNG hỏi thoát nháp (index.tsx:611 chỉ xét `draftMode`).
- Export JSON và Sao lưu Sheets KHÔNG mang metadata nháp (không có `draftMode/draftGroups/draftItems`):
  Export chỉ `seriesList` + `attributeGroups` (utils/exportOps.ts:7-24); payload Sheets gồm
  `seriesList/history/attributeGroups/user`, không có `draft` (contexts/AppDataContext.tsx:516-529).
  Nhưng `seriesList` xuất/sao lưu chính là dữ liệu HIỆN TẠI (mô hình A áp ngay) nên SỐ LIỆU gồm cả
  phần nháp CHƯA áp dụng (contexts/AppDataContext.tsx:379 dùng `seriesList`, :518 dùng
  `seriesList.map(seriesWithoutImages)`).
- `utils/draftOps.ts` (hàm thuần; test ở scripts/test-draft.ts): `MAX_DRAFT_GROUPS = 5`
  (:33); `DraftGroupsState` = `{ mode:'none'|'groups', groups, seriesToGroup }`
  (:41-45), `seriesToGroup` là nguồn chân lý duy nhất (comment :44). `revertSeries` hoàn
  nguyên cả cụm cha-con (`seriesComponent`, :571-599); revert từng phần dựng op
  gộp `"draft-remaining-<seriesId>"` (:1031). `totalChapters` là thông tin cấp bộ
  (`infoChanged` không tính nhãn/ảnh, :105). Mọi hàm revert GIỮ ảnh + `groupTag` hiện
  tại (`withImages`/`preserveImages`, :84-105). Khóa tập: `Chapter.number` và
  `SpecialChapter.id` (revertChapterList/revertSpecialList, :122-147). Viền vàng suy từ
  `touchedDraftItems` (:205). `normalizeDeferredOps` loại op net-zero (:171).
- `record()` (hooks/useMangaData.ts:270-336): `history:'none'` (ảnh, nhãn) không bị ép
  deferred và không gán nhóm nháp; đang nháp mà `history !== 'none'` thì ép `deferred`
  (:284-287) và (mode `groups`) gán nhóm qua `assignSeriesToGroup` (:309-327). `record`
  đọc `seriesListRef.current` (:289), `commitSeriesList` gán ref đồng bộ (:220-224) nên
  hai lời gọi liên tiếp cộng dồn đúng.
- Chia nhóm nháp: nhóm nháp n ≙ nhãn Nhóm n; id cố định `g1..g5` (`groupIdForTag`,
  utils/draftOps.ts:441), nhãn La Mã I–V suy từ id (`groupTagOfId`, :446; `getGroupLabel`,
  :461). `groups` luôn sắp theo nhãn tăng dần, cho phép thiếu nhóm giữa chừng;
  `MAX_DRAFT_GROUPS = 5` (:33). `seriesToGroup` là nguồn chân lý duy nhất (seriesId →
  groupId, :44).
- Nháp KHÔNG tự chia: bật nháp giữ `mode:'none'` dù có nhiều nhãn. Nút chia (`startSplitGroups`,
  useMangaData.ts:466-477 → `splitDraftByTags`, draftOps.ts:701-730) chia theo các nhãn đang có
  trong nháp; cụm cha-con lấy nhãn của bộ vào nháp ĐẦU TIÊN (bộ bị xóa lấy nhãn từ `baseListOf`);
  chỉ 1 nhãn n (hoặc nháp rỗng, n=1) → vẫn tạo 2 nhóm n và n+1 (n=5 thì 4), nhóm kế rỗng.
- Bộ mới vào nháp ở mode `groups`: `assignSeriesToGroup` (:601-635) gán theo nhãn (thiếu ≡ 1),
  tạo nhóm nếu thiếu; cụm đã có nhóm giữ nhóm.
- Đổi nhãn khi đang Nháp (`setSeriesGroupTag` → record `'none'` → `retagClusterInGroups`,
  :731-756): chỉ khi mode `groups` và bộ đã có trong `seriesToGroup` thì dời CẢ CỤM sang nhóm
  nhãn mới (tạo nhóm nếu thiếu), KHÔNG đổi nhãn thật của thành viên khác; nhóm cũ bỏ trống vẫn
  giữ. Không viền vàng/mục nháp/lịch sử.
- Chuyển nhóm thủ công (`moveDraftSeriesToGroup`, useMangaData.ts:511-539): `moveSeriesToGroup`
  (:637-653) + ĐỔI NHÃN THẬT cả cụm qua `getTagMovesForGroupMove` (:758-786), một lần record
  `'none'`. Gộp nhóm (`mergeDraftGroups`, :542-561): nhãn thật các bộ trong nhóm bị gộp đổi sang
  nhãn nhóm đích qua `getTagMovesForGroupMerge` (:788-811).
- QUYẾT ĐỊNH 2026-12-06 (3b-fix): gộp/xóa/relabel mà còn 1 nhóm → GIỮ mode `groups` với nhóm đó
  (kể cả rỗng); 0 nhóm → `'none'` (`EMPTY_DRAFT_GROUPS`); thoát chế độ chia bằng nút "Không chia"
  tường minh (`ungroupDraft`, useMangaData.ts:480-487, về `'none'` giữ nguyên mọi mục nháp và nhãn
  thật); `sanitizeDraftGroups` (:854-877) cho phép `groups` với 1 nhóm; `splitDraftByTags` vẫn
  luôn ra ≥2 nhóm.
- Ràng buộc bất biến: dữ liệu toàn nhãn 1 + mode `'none'` ⇒ hành vi y hệt trước Lát 3; lọc Nhóm
  không bị ảnh hưởng. `DraftPanel.tsx` (UI): mode `'none'` chỉ có nút "Chia theo nhãn"; mode `'groups'` có một hàng chip cuộn ngang (Tất cả + I–V + "+") và menu "⋯" (Áp dụng nhóm này / Gộp / Xóa nhóm / Không chia); mỗi bộ có huy hiệu nhóm chạm để chuyển; lọc danh sách dùng state cục bộ `selectedGroupId`; "Bỏ cả bộ" là icon ở header thẻ.
- Chạm TÊN bộ trong thẻ nháp → mở chi tiết bộ để xem/sửa (prop `onOpenSeries`; index.tsx đặt cờ
  `returnToDraft`, ẩn panel `showDraftPanel=false`, KHÔNG gọi exitDraft*, nháp nguyên vẹn); đóng chi tiết
  (nút back header hoặc Back Android, hoặc xóa bộ trong chi tiết) mà cờ còn bật → mở lại Nháp và xóa cờ
  (qua `goToMainScreen`). Bộ `deleted` (không còn trong seriesList) không chạm được (không Pressable);
  bộ `created`/`modified` mở bình thường. Bỏ tag "Sửa" (kind `modified`), giữ "Tạo mới"/"Đã xóa";
  huy hiệu nhóm to hơn (minHeight 36, minWidth 64) để dễ ấn.
- "Áp dụng tất cả" nhiều nhóm = một mục lịch sử gộp (`exitDraftApply`, useMangaData.ts:381-395);
  "Áp dụng nhóm này" nháp vẫn bật, mục lịch sử có tên nhóm (`applyDraftGroup`, :579-598).
- `revertSeriesInfo` chỉ hoàn nguyên thông tin cấp bộ (name/tags/totalChapters/parentId/isGroup),
  không đụng chapters (utils/draftOps.ts:1059-1065); "Xóa nháp" (revertAll) và
  "Bỏ cả bộ" (revertSeries) khôi phục đủ tập; "Bỏ" riêng mục thông tin bộ khi đã đổi
  total về 0 để lại trạng thái trung gian totalChapters=N, chapters=[] (đúng thiết kế,
  vẫn khôi phục được bằng cách bỏ tiếp các mục tập hoặc Bỏ cả bộ).
- Nút Nháp nay nằm trên thanh tab (thứ tự Thêm bộ, Nháp, Trang chủ, Lịch sử, Cài đặt) qua route giả
  `app/(tabs)/draft.tsx`; bấm tab Nháp thì `_layout.tsx` chặn điều hướng (`e.preventDefault()`), chuyển về
  `index` rồi gọi `requestDraftToggle()` — index.tsx nhận `draftRequestCount` và gọi lại `handleToggleDraft`
  mới nhất (qua ref). NHẤN GIỮ tab Nháp thì listener `tabLongPress` (_layout.tsx) gọi `requestDraftPanel()`
  để mở bảng Nháp (còn nháp mới mở). Bảng Nháp vẫn là Modal nên mở được trên màn chi tiết (DraftPanel.tsx:343).


## 4. Cỡ hiển thị

- `seriesSize`/`chapterSize` (mức 1–10, mặc định 5) cùng `searchShowSpecial`/`searchShowSeries`
  (mặc định true) lưu trong `mangamanager-settings.json` (contexts/AppDataContext.tsx:30),
  KHÔNG nằm trong export/import/Sheets (exportOps.ts:18-24, AppDataContext.tsx:556-568,
  importOps chỉ đọc seriesList).
- `utils/sizeOps.ts`: `getSeriesColumns` (:24), `getChapterGridMetrics` (:105) dùng chung
  ở `components/MangaDetailModal.tsx:193` và `components/FilterModal.tsx:125`.
- `getSeriesCardMetrics` (utils/sizeOps.ts) là nguồn kích thước thẻ bộ truyện dùng chung
  cho lưới chính và thẻ kết quả tìm kiếm (app/(tabs)/index.tsx).
- Bộ lọc mở mượt: dựng lũy tiến theo ngân sách ô (`utils/progressiveOps.ts`:
  `countBoxesForBudget`/`initialBoxCount`/`nextBoxCount`); `FilterModal` bọc
  `memo(FilterModal)` với props ổn định (components/FilterModal.tsx:727).

## 5. Nhóm 1–5 (groupTag)

- Chi tiết đầy đủ: xem docs/GROUP_TAG.md.
- Quy ước: hợp lệ = số nguyên 1..5; thiếu ⇒ đọc là 1 nhưng GIỮ nguyên là thiếu trong dữ
  liệu (docs/GROUP_TAG.md:8-14; types/index.ts:24).
- Đổi nhãn ghi NGAY qua `record(..., {history:'none'})` — không viền vàng/mục nháp/lịch sử
  (hooks/useMangaData.ts:342-348; docs/GROUP_TAG.md:53-59).
- Import Trộn: file có nhãn hợp lệ ghi đè, file thiếu giữ nhãn hiện có (GROUP_TAG.md:25).
- Bộ lớn CŨNG có nhãn (GROUP_TAG.md:93-102).
- Lọc theo Nhóm: hàng "Nhóm" 5 nút trong Bộ lọc, mặt nạ bit, OR giữa các nhóm, AND với
  lọc tag; áp cho lưới chính và panel "Còn thiếu"/"Tất cả" trong Bộ lọc; KHÔNG áp cho
  ô tìm kiếm Trang chủ; chỉ trong phiên (GROUP_TAG.md: Lát 4).

## 6. Quyết định đã chốt

- Back chỉ quay lại, không đổi dữ liệu.
- Không ghi lịch sử vào JSON xuất (exportOps.ts:7-16).
- Ảnh luôn ghi ngay (`history:'none'`).
- Đổi nhãn không ghi lịch sử (`history:'none'`).
- CSV không mang nhãn (GROUP_TAG.md:28).
- Ô chọn nhãn có ở cả form tạo/sửa lẫn trang chi tiết (GROUP_TAG.md:87-91).

## 7. Quyết định ĐÃ ĐỔI (ghi ngày)

- (a) 2026-12-01: bộ lớn (container) CŨNG có nhãn Nhóm (trước đó là không) — ĐÃ cài ở
  Lát 2b (docs/GROUP_TAG.md:93-102).
- (b) 2026-11-30: khi đang Nháp, đổi nhãn một bộ trong nháp sẽ dời cụm sang nhóm nháp
  tương ứng; nháp không tự chia; nút chia = chia theo nhãn hiện có; đổi nhóm nháp thì đổi
  luôn nhãn thật; nhóm nháp n ≙ nhãn n — ĐÃ cài ở Lát 3a/3b (2026-12-06).
- (c) 2026-12-01: bộ lọc Tất cả/Đã có/Chưa có ở trang chi tiết chuyển xuống hàng
  "Thêm tập đặc biệt" (Lát 2c).
- (d) 2026-12-02: tập thường tùy chọn — totalChapters = 0 hợp lệ (ô trống = 0); giảm
  total có Alert khi mất tập đã có; "Chưa có tập" khi tổng theo dõi = 0 — ĐÃ CÀI.
- (e) 2026-12-04: header chi tiết gọn lại (back góc trên trái, bỏ ảnh đại diện và "N/M tập";
  ba nút Chưa có/Đã có/Tất cả hai dòng kèm số đếm ở bên trái; nút "+ Thêm" bên phải;
  tiêu đề hộp thoại thêm đổi tên).
- (f) 2026-12-05: lọc Nhóm mở rộng sang panel "Còn thiếu"/"Tất cả" (đảo quyết định Lát 4
  phần panel); tìm kiếm Trang chủ vẫn không lọc nhóm.
- (g) 2026-12-06 (3b-fix): gộp/xóa/relabel nhóm nháp mà còn 1 nhóm → GIỮ mode `groups` với
  nhóm đó (kể cả rỗng); 0 nhóm → `'none'`; thoát chế độ chia bằng nút "Không chia" tường minh
  (về `'none'`, giữ nguyên mọi mục nháp và nhãn thật); gộp nhóm đổi nhãn thật của các bộ trong
  nhóm bị gộp sang nhãn nhóm đích.

- (h) 2026-12-07: form tạo/sửa bộ truyện đặt "Thuộc bộ" và "Bộ nhỏ" cùng một hàng hai cột
  flex:1 (minWidth 0), chữ nút/ô/tên bộ nhỏ xuống dòng (numberOfLines 2), nút giữ minHeight
  44; hai khối luôn hiện cùng nhau khi sửa nên không phát sinh nhánh "khối đứng một mình
  full width" (app/(tabs)/index.tsx, styles/homeStyles.ts).
- (i) 2026-12-08: nút "Đồng bộ Sheet" khi URL trống giờ báo "Vui lòng nhập URL Google Apps Script." (Alert "Thiếu URL") như Sao lưu/Khôi phục — ĐÃ CÀI (app/(tabs)/settings.tsx, utils/sheetsEndpoint.ts, scripts/test-sheets-endpoint.ts).
- (j) 2026-12-09: bỏ khái niệm `activeGroupId` và hàm `setActiveDraftGroup` khỏi state nháp — `DraftGroupsState` giờ = `{ mode, groups, seriesToGroup }`; lọc nhóm trong DraftPanel dùng state cục bộ `selectedGroupId`; file nháp cũ còn trường thừa thì được bỏ qua, lần ghi sau tự hết.
- (k) 2026-12-12: `ChapterCell` được `React.memo`; `onPress`/`onLongPress` nhận số tập (không dùng closure theo ô); handler truyền vào lưới chi tiết phải ổn định tham chiếu và đọc dữ liệu qua `getSeriesList()`, không phụ thuộc `selectedSeries`; thêm call site mới phải tuân theo.
- (l) 2026-12-13: khôi phục đường sửa ảnh đại diện trong FORM SỬA BỘ TRUYỆN (kể cả bộ lớn `isGroup`), KHÔNG đưa lại vào header chi tiết (giữ quyết định (e)). Khối "Ảnh đại diện" trong form sửa gọi lại `pickSeriesImage('cover')` (app/(tabs)/index.tsx:286) và `removeSeriesImage('cover')` (:325), ghi NGAY qua `record(..., { history: 'none' })` (:269, :333) nên không thành nháp/viền vàng/lịch sử kể cả đang Nháp; xóa ảnh có hộp xác nhận `confirmRemoveCover`. Mọi revert giữ ảnh (`withImages`/`preserveImages`, utils/draftOps.ts:82-100). Form tạo bộ mới KHÔNG có đường chọn ảnh (giữ nguyên, không phát minh).
- (m) 2026-12-13: đổi tên hiển thị app thành Librarian Cat (app.json name + chuỗi UI); slug/scheme/package/key lưu dữ liệu giữ nguyên để không mất dữ liệu và không đứt liên kết EAS; APK build bằng eas build -p android --profile preview.
- (n) 2026-12-15: lọc Chưa có/Đã có áp dụng cả tập đặc biệt cùng tiêu chí với lưới thường (chỉ so sánh status, không xét count/tags); số đếm ba nút khớp danh sách hiển thị; hàm thuần `filterByChapterFilter`/`countByChapterFilter` ở utils/chapterFilterOps.ts, test scripts/test-chapterfilter.ts.
- (o) 2026-12-24 (Việc 17): lưới tập trong FORM SỬA bộ thường do `components/FormChapterGrid.tsx` vẽ
  (render trong app/(tabs)/index.tsx:2083-2094). Thay đổi lưới được giữ dạng overrides `FormOverrides`
  (regular theo `Chapter.number`, special theo `SpecialChapter.id` — utils/formChapterOps.ts:11-14) và chỉ áp
  vào dữ liệu thật khi bấm Lưu: `applyOverrides` gọi trong `doSave` (index.tsx:1019, hàm thuần
  formChapterOps.ts:191-220). Chạm ô 0↔1 qua `toggleRegularOverride`/`toggleSpecialOverride`
  (formChapterOps.ts:69-88; handler form index.tsx:1170-1196); nhấn giữ mở modal đặt số bản 0–99
  (FormChapterGrid.tsx:91-118, ghi qua `setRegularOverride`/`setSpecialOverride` formChapterOps.ts:34-63).
  Ô cut (number > total còn trong baseline) hiển thị mờ và không chạm được (`dimmed={cell.cut}` + bỏ onPress/onLongPress,
  FormChapterGrid.tsx:137-141; dựng cut ở `buildRegularCells` formChapterOps.ts:141-146). Lưu khi Nháp TẮT và có ô
  thay đổi thì xác nhận `Có N thay đổi tập` (index.tsx:1131-1142, đếm bằng `countChangedCells`
  formChapterOps.ts:223-232, không tính ô cut/ô mới chưa chạm); Nháp BẬT thì bỏ xác nhận và đi thẳng vào Nháp
  (record ép deferred khi draftMode, hooks/useMangaData.ts:284-287). Cả lưới chỉ ghi MỘT lần record trong
  `doSave` (index.tsx:1099 hoặc :1111), không ghi từng ô. `buildChaptersForTotal` giữ NGUYÊN mọi trường tập cũ
  (kể cả `count`) khi dựng lại theo total — sửa lỗi mất số bản (utils/seriesTotal.ts:24-37, đặc biệt :30).
- (p) 2026-12-26 (Việc 18): nút Nháp chuyển từ toolbar Trang chủ xuống thanh tab (route giả draft, thứ tự
  Thêm bộ/Nháp/Trang chủ/Lịch sử/Cài đặt); tab Nháp bật/tắt đúng `handleToggleDraft` cũ, icon `create-outline`,
  bật thì chữ/icon #b45309 + nền tab #fef3c7 và chấm vàng PENDING_GOLD khi chia nhóm; Tabs dùng
  `unstable_settings.anchor='index'` + `backBehavior='initialRoute'` để vẫn mở Trang chủ và Back về Trang chủ.
  Nút "+ Thêm tập đặc biệt" chỉ còn icon (size 20, minWidth/minHeight 44). Cửa sổ số tập thêm `quantityModalContent`
  paddingBottom 56. Hàng tag đang lọc một hàng cuộn ngang + nút xóa hết (>=44x44); chạm đúp chip tag (≤300ms) bỏ
  riêng tag đó. Thêm effect dọn màn chi tiết khi bộ đang xem bị mất (vd "Xóa nháp").
- (q) 2026-12-29 (Việc 18b Lát 3+4): thêm trạng thái TẠM TẮT nháp (`draftPaused`). Bấm tab Nháp khi đang bật
  → `pauseDraft()` tạm tắt (giữ nháp/nhóm, hết mục nháp thì tắt hẳn); bấm khi tắt/tạm tắt → `setDraftModeOn()`
  bật lại giữ nhóm (app/(tabs)/index.tsx `handleToggleDraft`). NHẤN GIỮ tab Nháp → mở bảng Nháp (listener
  `tabLongPress` ở app/(tabs)/_layout.tsx → `requestDraftPanel`), còn nháp mới mở. Khi tạm tắt: sửa thẳng ghi
  vào dữ liệu thật, bản gốc nháp được dịch qua `rebaseDraftOps` (dịch bản gốc, số chốt không âm, số đang thấy
  giữ đúng số vừa nhập). Còn nháp (bật hoặc tạm tắt) thì chặn Import/Khôi phục mẫu/Khôi phục Sheets bằng Alert
  chung "Đang có nháp". Back giữ nguyên: khi tạm tắt KHÔNG hỏi thoát nháp (chỉ hỏi khi `draftMode` bật).
  Export/Sheets không mang metadata nháp nhưng số liệu seriesList gồm cả phần chưa áp dụng.
- (r) 2027-01-01 (Việc 19): tìm kiếm Trang chủ có hai nút bật/tắt "Tập đặc biệt" và "Bộ truyện"
  (khối tập thường không có nút tắt), thứ tự khối: tập đặc biệt → bộ truyện → tập thường; logic
  hiển thị thuần ở `computeSearchView` (utils/searchViewOps.ts:36-44; nút ở app/(tabs)/index.tsx:1572-1575,
  thứ tự khối :1594/:1648/:1727). Trạng thái hai nút lưu trong file settings cùng cỡ hiển thị qua
  `parseAppSettings`/`serializeAppSettings` (utils/settingsOps.ts:30-43/:46-53, thiếu/sai kiểu → true ở
  :20-22), ghi tuần tự qua `writeChainRef` (contexts/AppDataContext.tsx:287, saveSettings :337-354),
  không nằm trong Export/Sheets (exportOps.ts:18-24, AppDataContext.tsx:556-568). Cửa sổ số bản không
  còn phụ thuộc màn chi tiết: dùng `quantitySeriesId` + `openQuantityModalForSpecial(seriesId,
  specialChapterId)` (index.tsx:165, :1269-1280), đặt số bản qua `setChapterCount`/`setSpecialChapterCount`
  (utils/chapterOps.ts:72-87/:96-112). Dòng tập đặc biệt trong kết quả tìm kiếm hiện ô số bản
  (chưa có = 0; `specialChapterCount` utils/formChapterOps.ts:26-28), ấn mở cửa sổ số bản có nút
  "Xóa tập này" (index.tsx:1624-1638, :1497-1538); dòng tập thường vẫn "Đã có/Chưa có" (index.tsx:1760-1773).
  `toggleSpecialChapterStatus` còn giữ cho test (utils/chapterOps.ts:8-24).
- (s) 2027-01-01 (Việc 20a Lát 2): thêm nút sắp xếp dùng chung (components/SortButton.tsx, icon swap-vertical,
  modal giữa màn hình, mục "ABC"); bấm mục đang chọn → đảo chiều, mục đang chọn hiện mũi tên chiều (arrow-up = A→Z,
  arrow-down = Z→A), áp dụng rồi đóng bảng (components/SortButton.tsx:52-61). Trang chủ đặt ở ô giữ chỗ giữa ô tìm
  kiếm và nút lọc (app/(tabs)/index.tsx:1826-1831), chi tiết bộ thường đặt giữa nút "Tất cả" và "+", chi tiết bộ lớn
  một hàng riêng căn phải trên "Bộ nhỏ" (components/MangaDetailModal.tsx:273-278/:370-375). Settings thêm 4 trường
  `homeSortMode`/`detailSortMode` (SortMode, mặc định 'abc', thiếu/sai → 'abc') và `homeSortDirection`/`detailSortDirection`
  (SortDirection 'asc'|'desc', mặc định 'asc', thiếu/sai → 'asc') đọc/ghi cùng cỡ hiển thị qua
  `parseAppSettings`/`serializeAppSettings` (utils/settingsOps.ts:6-15/:50-80) và `saveSettings` (contexts/AppDataContext.tsx:
  360-374); setter `setHomeSort`/`setDetailSort` ghi một lần (contexts/AppDataContext.tsx:409-423), không nằm trong
  Export/Sheets. `sortByName`/`sortByKey` nhận chiều (mặc định 'asc'), 'desc' là đảo hoàn toàn của 'asc' kể cả tie theo id,
  không sửa mảng vào (utils/sortOps.ts:394-422); `chooseSortOption`/`defaultSortDirection` là hàm thuần chọn mục
  (utils/sortOps.ts:7-37, thêm mục ngày mặc định 'desc' sau này chỉ sửa SortMode + SORT_MODE_DEFAULT_DIRECTION + SORT_OPTIONS).
  `isLetterBase` chỉ coi chữ thật là chữ: dấu câu/ký hiệu/khoảng trắng ngoài ASCII (U+0080–U+00BF, ×÷, U+2000–U+2BFF,
  U+3000–U+303F, dấu câu fullwidth, U+FEFF, emoji) là ranh giới đoạn; đ, chữ Latin có dấu, Nhật/Hàn/Trung vẫn là chữ;
  `sortByName`/`sortByKey` mỗi tên prepare MỘT lần rồi mới sort. Phạm vi áp dụng: homeSortMode/homeSortDirection → lưới
  Trang chủ (kể cả lọc tag/nhóm) + kết quả tìm bộ truyện/tập đặc biệt (app/(tabs)/index.tsx:734/:747/:756);
  detailSortMode/detailSortDirection → bộ nhỏ chi tiết (index.tsx:271), tập đặc biệt chi tiết (MangaDetailModal.tsx:186),
  tập đặc biệt lưới form sửa (FormChapterGrid.tsx:71), bộ nhỏ form sửa (formChildren index.tsx:229); luôn ABC không nút →
  thẻ Bộ lọc (FilterModal.tsx) và SeriesPickerModal.tsx; KHÔNG đổi tập thường, kết quả tìm tập thường, lịch sử, Nháp.





## 8. Việc kế tiếp (chỉ danh sách)

(không có)

(File này KHÔNG ghi số ca test — đã có `npm run verify`; KHÔNG ghi URL/token/email/sao
lưu/bảo mật.)

