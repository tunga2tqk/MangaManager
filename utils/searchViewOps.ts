/**
 * Logic hiển thị kết quả tìm kiếm trên màn hình Home.
 * Thuần (không import React/RN): chạy được bằng tsx.
 */

export interface SearchViewInput {
  /** Số kết quả tập đặc biệt. */
  specialCount: number;
  /** Số kết quả bộ truyện. */
  seriesCount: number;
  /** Số kết quả tập thường. */
  regularCount: number;
  /** Nút bật/tắt khối tập đặc biệt. */
  showSpecial: boolean;
  /** Nút bật/tắt khối bộ truyện. */
  showSeries: boolean;
}

export interface SearchViewState {
  /** Hiện khối tập đặc biệt: bật VÀ có kết quả. */
  showSpecialBlock: boolean;
  /** Hiện khối bộ truyện: bật VÀ có kết quả. */
  showSeriesBlock: boolean;
  /** Hiện khối tập thường: có kết quả (không có nút tắt). */
  showRegularBlock: boolean;
  /** Cả hai nút tập đặc biệt + bộ truyện đều đang tắt. */
  bothOff: boolean;
  /** Hiện trạng thái rỗng "Không tìm thấy kết quả". */
  showEmpty: boolean;
}

/**
 * Tính trạng thái hiển thị các khối kết quả tìm kiếm.
 * Trạng thái rỗng = KHÔNG phải cả hai đang tắt VÀ không khối nào hiển thị.
 */
export function computeSearchView(input: SearchViewInput): SearchViewState {
  const showSpecialBlock = input.showSpecial && input.specialCount > 0;
  const showSeriesBlock = input.showSeries && input.seriesCount > 0;
  const showRegularBlock = input.regularCount > 0;
  const bothOff = !input.showSpecial && !input.showSeries;
  const showEmpty =
    !bothOff && !showSpecialBlock && !showSeriesBlock && !showRegularBlock;

  return { showSpecialBlock, showSeriesBlock, showRegularBlock, bothOff, showEmpty };
}
