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
