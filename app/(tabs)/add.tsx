// Route giả cho nút "+" trên thanh tab. Tab này không bao giờ được focus:
// listener `tabPress` trong _layout.tsx chặn điều hướng rồi chuyển về Home
// để mở form tạo bộ. Component trả về null để không hiện màn hình trắng.
export default function AddScreen() {
  return null;
}
