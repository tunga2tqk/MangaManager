// Route giả cho nút "Nháp" trên thanh tab. Tab này không bao giờ được focus:
// listener `tabPress` trong _layout.tsx chặn điều hướng rồi chuyển về Home
// để bật/tắt chế độ Nháp. Component trả về null để không hiện màn hình trắng.
export default function DraftScreen() {
  return null;
}
