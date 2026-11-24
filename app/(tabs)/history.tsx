import { Ionicons } from '@expo/vector-icons';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppData } from '@/contexts/AppDataContext';
import type { ChangeHistoryEntry } from '@/hooks/useMangaData';
import type { MangaSeries } from '@/types';
import { buildHistoryEntryKeys } from '@/utils/historyOps';

type DateRangeKey = 'all' | 'today' | '7days' | '30days' | 'custom';

// Một mục lịch sử không lưu tag, nhưng để phòng trường hợp tương lai có thêm tag vào mục.
type HistoryEntryWithTags = ChangeHistoryEntry & { tags?: string[] };

const QUICK_DATE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: 'today', label: 'Hôm nay' },
  { key: '7days', label: '7 ngày' },
  { key: '30days', label: '30 ngày' },
  { key: 'all', label: 'Tất cả' },
  { key: 'custom', label: 'Khoảng ngày' },
];

const PAGE_SIZE = 50;

interface HistoryRowData {
  key: string;
  timeText: string;
  bodyText: string;
}

/** Một dòng lịch sử — tách riêng + memo để tránh re-render toàn bộ danh sách. */
const HistoryRow = memo(function HistoryRow({
  timeText,
  bodyText,
}: {
  timeText: string;
  bodyText: string;
}) {
  return (
    <View style={styles.historyRow}>
      <Text style={styles.historyTime}>{timeText}</Text>
      <Text style={styles.historyText}>{bodyText}</Text>
    </View>
  );
});

function HistorySeparator() {
  return <View style={styles.separator} />;
}

/** Chuẩn hóa chuỗi tìm kiếm: bỏ hoa/thường và bỏ dấu tiếng Việt (kể cả đ/Đ). */
function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Chuẩn hóa tag để so sánh, nhất quán với bộ lọc chính (không phân biệt hoa thường). */
function normalizeTag(tag: string): string {
  return tag.toLowerCase().trim();
}

interface ParsedDate {
  valid: boolean;
  error: string | null;
  date: Date | null;
}

/** Kiểm tra ngày dd/mm/yyyy. Trả về date (giờ địa phương) nếu hợp lệ; ô trống được coi là hợp lệ. */
function parseDateInput(value: string): ParsedDate {
  const trimmed = value.trim();
  if (!trimmed) return { valid: true, error: null, date: null };

  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return { valid: false, error: 'Định dạng dd/mm/yyyy', date: null };

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  const date = new Date(year, month - 1, day);
  // new Date tự "tràn" ngày không tồn tại (31/02 -> 03/03) nên phải kiểm tra lại.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { valid: false, error: 'Ngày không hợp lệ', date: null };
  }

  return { valid: true, error: null, date };
}

function getQuickRange(range: DateRangeKey): { from: number | null; to: number | null } {
  if (range === 'all' || range === 'custom') return { from: null, to: null };

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (range === 'today') {
    return { from: startOfToday.getTime(), to: now.getTime() };
  }
  if (range === '7days') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { from: start.getTime(), to: now.getTime() };
  }
  // 30 ngày
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
  return { from: start.getTime(), to: now.getTime() };
}

export default function HistoryScreen() {
  const { changeHistory, seriesList } = useAppData();

  // Tìm kiếm: ô nhập giữ giá trị thô, debounce ~200ms mới áp vào truy vấn.
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [showTagChips, setShowTagChips] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const [dateRange, setDateRange] = useState<DateRangeKey>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  // Bộ lọc ngày đang được áp thật sự (giữ nguyên bộ lọc trước đó khi ô nhập đang sai).
  const [appliedDate, setAppliedDate] = useState<{ from: number | null; to: number | null }>({
    from: null,
    to: null,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Danh sách tag có trong dữ liệu (tag của bộ truyện).
  const allHistoryTags = useMemo(() => {
    const tags = new Set<string>();
    seriesList.forEach((series) => (series.tags || []).forEach((t) => t && tags.add(t)));
    return Array.from(tags).sort();
  }, [seriesList]);

  const seriesById = useMemo(() => {
    const map = new Map<string, MangaSeries>();
    seriesList.forEach((series) => map.set(series.id, series));
    return map;
  }, [seriesList]);

  // Tag của mỗi mục lịch sử: lấy từ mục nếu có, ngược lại tra theo id bộ truyện; bộ truyện đã xóa => không có tag.
  const historyTagsByEntry = useMemo(() => {
    const map = new Map<ChangeHistoryEntry, string[]>();
    changeHistory.forEach((entry) => {
      const withTags = entry as HistoryEntryWithTags;
      if (withTags.tags && withTags.tags.length > 0) {
        map.set(entry, withTags.tags);
        return;
      }
      const series = entry.seriesId ? seriesById.get(entry.seriesId) : undefined;
      map.set(entry, series ? series.tags ?? [] : []);
    });
    return map;
  }, [changeHistory, seriesById]);

  // Xử lý khoảng ngày tùy chỉnh: chỉ áp khi hợp lệ, giữ bộ lọc ngày trước đó nếu đang sai.
  useEffect(() => {
    if (dateRange !== 'custom') return;

    const from = parseDateInput(customFrom);
    const to = parseDateInput(customTo);

    let nextFromError = from.valid ? null : from.error;
    let nextToError = to.valid ? null : to.error;

    if (from.valid && to.valid && from.date && to.date) {
      const fromStart = new Date(from.date.getFullYear(), from.date.getMonth(), from.date.getDate(), 0, 0, 0, 0);
      const toEnd = new Date(to.date.getFullYear(), to.date.getMonth(), to.date.getDate(), 23, 59, 59, 999);
      if (fromStart.getTime() > toEnd.getTime()) {
        nextFromError = 'Từ ngày phải trước Đến ngày';
      }
    }

    setFromError(nextFromError);
    setToError(nextToError);

    if (from.valid && to.valid && !nextFromError && !nextToError) {
      const fromMs = from.date
        ? new Date(from.date.getFullYear(), from.date.getMonth(), from.date.getDate(), 0, 0, 0, 0).getTime()
        : null;
      const toMs = to.date
        ? new Date(to.date.getFullYear(), to.date.getMonth(), to.date.getDate(), 23, 59, 59, 999).getTime()
        : null;
      setAppliedDate({ from: fromMs, to: toMs });
    }
  }, [dateRange, customFrom, customTo]);

  const dateFilterActive = appliedDate.from != null || appliedDate.to != null;

  const normalizedQuery = useMemo(() => normalizeSearch(debouncedQuery), [debouncedQuery]);

  const filteredHistory = useMemo(() => {
    return changeHistory.filter((entry) => {
      if (debouncedQuery) {
        const haystack = normalizeSearch(
          `${entry.seriesName ?? ''} ${entry.action ?? ''} ${entry.details ?? ''}`,
        );
        if (!haystack.includes(normalizedQuery)) return false;
      }

      if (selectedTags.length > 0) {
        const entryTags = historyTagsByEntry.get(entry) ?? [];
        const matches = selectedTags.every((tag) =>
          entryTags.some((et) => normalizeTag(et) === normalizeTag(tag)),
        );
        if (!matches) return false;
      }

      if (dateFilterActive) {
        const ts = Date.parse(entry.timestamp);
        if (Number.isNaN(ts)) return false;
        if (appliedDate.from != null && ts < appliedDate.from) return false;
        if (appliedDate.to != null && ts > appliedDate.to) return false;
      }

      return true;
    });
  }, [changeHistory, debouncedQuery, selectedTags, historyTagsByEntry, dateFilterActive, appliedDate]);

  // Key duy nhất + ổn định cho từng mục lịch sử (timestamp có thể trùng).
  // Tính trên TOÀN BỘ changeHistory (không theo mảng đã lọc/phân trang) nên key cũ không đổi.
  const historyKeyByEntry = useMemo(() => {
    const keys = buildHistoryEntryKeys(changeHistory);
    const map = new Map<ChangeHistoryEntry, string>();
    changeHistory.forEach((entry, index) => map.set(entry, keys[index]));
    return map;
  }, [changeHistory]);

  const hasActiveFilter =
    debouncedQuery.length > 0 || selectedTags.length > 0 || dateFilterActive;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const applyQuickDate = (range: DateRangeKey) => {
    setDateRange(range);
    setCustomFrom('');
    setCustomTo('');
    setFromError(null);
    setToError(null);
    setAppliedDate(getQuickRange(range));
  };

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedTags([]);
    setShowTagChips(false);
    setDateRange('all');
    setCustomFrom('');
    setCustomTo('');
    setFromError(null);
    setToError(null);
    setAppliedDate({ from: null, to: null });
  };

  // Phân trang: hiện tối đa visibleCount mục; đổi bộ lọc/từ khóa thì quay về trang đầu.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [debouncedQuery, selectedTags, appliedDate.from, appliedDate.to]);

  // Tính sẵn chuỗi hiển thị (giờ định dạng + nội dung) để dòng chỉ render 2 chuỗi có sẵn.
  const visibleRows = useMemo<HistoryRowData[]>(
    () =>
      filteredHistory.slice(0, visibleCount).map((entry) => ({
        key: historyKeyByEntry.get(entry) ?? entry.timestamp,
        timeText: new Date(entry.timestamp).toLocaleString(),
        bodyText: `${entry.action}${entry.seriesName ? ` — ${entry.seriesName}` : ''}${
          entry.details ? `: ${entry.details}` : ''
        }`,
      })),
    [filteredHistory, visibleCount],
  );

  const renderItem = useCallback(
    ({ item }: { item: HistoryRowData }) => (
      <HistoryRow timeText={item.timeText} bodyText={item.bodyText} />
    ),
    [],
  );

  const loadMore = useCallback(() => setVisibleCount((count) => count + PAGE_SIZE), []);

  const remainingCount = filteredHistory.length - visibleRows.length;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Lịch sử thay đổi</Text>
      </View>

      <View style={styles.filterBar}>
        <View style={styles.searchRow}>
          <Ionicons name="search" size={18} color="#94a3b8" />
          <TextInput
            style={styles.searchInput}
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Tìm theo tên bộ truyện..."
            placeholderTextColor="#94a3b8"
            returnKeyType="search"
          />
          {searchInput.length > 0 && (
            <Pressable
              onPress={() => setSearchInput('')}
              hitSlop={12}
              style={styles.clearButton}
              accessibilityLabel="Xóa tìm kiếm">
              <Ionicons name="close-circle" size={18} color="#94a3b8" />
            </Pressable>
          )}
        </View>

        <View style={styles.filterRow}>
          <Pressable
            style={[styles.filterChip, showTagChips && styles.filterChipActive]}
            onPress={() => setShowTagChips((v) => !v)}>
            <Ionicons
              name="pricetag-outline"
              size={14}
              color={showTagChips ? '#4338ca' : '#475569'}
            />
            <Text style={[styles.filterChipText, showTagChips && styles.filterChipTextActive]}>
              Tag{selectedTags.length > 0 ? ` (${selectedTags.length})` : ''}
            </Text>
          </Pressable>

          {QUICK_DATE_OPTIONS.map((opt) => {
            const active = dateRange === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => applyQuickDate(opt.key)}>
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {showTagChips && (
          <View style={styles.tagChipsWrap}>
            {allHistoryTags.length === 0 ? (
              <Text style={styles.noTagText}>Không có tag trong dữ liệu</Text>
            ) : (
              allHistoryTags.map((tag) => {
                const selected = selectedTags.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    style={[styles.tagChip, selected && styles.tagChipActive]}
                    onPress={() => toggleTag(tag)}>
                    <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>
                      {tag}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </View>
        )}

        {dateRange === 'custom' && (
          <View style={styles.customDateRow}>
            <View style={styles.dateFieldWrap}>
              <TextInput
                style={[styles.dateInput, fromError ? styles.dateInputError : null]}
                value={customFrom}
                onChangeText={setCustomFrom}
                placeholder="Từ dd/mm/yyyy"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                maxLength={10}
              />
              {fromError ? <Text style={styles.errorText}>{fromError}</Text> : null}
            </View>
            <View style={styles.dateSeparator}>
              <Text style={styles.dateSeparatorText}>–</Text>
            </View>
            <View style={styles.dateFieldWrap}>
              <TextInput
                style={[styles.dateInput, toError ? styles.dateInputError : null]}
                value={customTo}
                onChangeText={setCustomTo}
                placeholder="Đến dd/mm/yyyy"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                maxLength={10}
              />
              {toError ? <Text style={styles.errorText}>{toError}</Text> : null}
            </View>
          </View>
        )}

        {hasActiveFilter && (
          <View style={styles.resultRow}>
            <Text style={styles.resultCount}>{filteredHistory.length} kết quả</Text>
            <Pressable onPress={clearFilters} hitSlop={8} style={styles.clearFilterButton}>
              <Text style={styles.clearFilterText}>Xóa lọc</Text>
            </Pressable>
          </View>
        )}
      </View>

      <FlatList
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        data={visibleRows}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ItemSeparatorComponent={HistorySeparator}
        ListEmptyComponent={
          changeHistory.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="time-outline" size={48} color="#cbd5e1" />
              <Text style={styles.emptyText}>Chưa có lịch sử thay đổi</Text>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="search-outline" size={48} color="#cbd5e1" />
              <Text style={styles.emptyText}>Không có kết quả phù hợp</Text>
            </View>
          )
        }
        ListFooterComponent={
          remainingCount > 0 ? (
            <Pressable
              onPress={loadMore}
              style={styles.loadMoreButton}
              accessibilityRole="button"
              accessibilityLabel="Tải thêm lịch sử">
              <Text style={styles.loadMoreText}>Tải thêm (còn {remainingCount})</Text>
            </Pressable>
          ) : undefined
        }
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  filterBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    gap: 8,
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1e293b',
    paddingVertical: 0,
  },
  clearButton: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: '#f1f5f9',
  },
  filterChipActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#4338ca',
  },
  tagChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tagChip: {
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tagChipActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  tagChipText: {
    fontSize: 13,
    color: '#475569',
    fontWeight: '600',
  },
  tagChipTextActive: {
    color: '#4338ca',
  },
  noTagText: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  customDateRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  dateFieldWrap: {
    flex: 1,
  },
  dateInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: '#f1f5f9',
    fontSize: 14,
    color: '#1e293b',
  },
  dateInputError: {
    borderColor: '#ef4444',
  },
  errorText: {
    marginTop: 4,
    fontSize: 11,
    color: '#dc2626',
  },
  dateSeparator: {
    minWidth: 16,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateSeparatorText: {
    fontSize: 14,
    color: '#94a3b8',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultCount: {
    fontSize: 12,
    fontWeight: '500',
    color: '#64748b',
  },
  clearFilterButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  clearFilterText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#dc2626',
  },
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  separator: {
    height: 12,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 14,
    color: '#94a3b8',
    marginTop: 12,
  },
  loadMoreButton: {
    minHeight: 48,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#eef2ff',
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4338ca',
  },
  historyRow: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
  },
  historyTime: {
    fontSize: 11,
    color: '#94a3b8',
    marginBottom: 4,
  },
  historyText: {
    fontSize: 14,
    color: '#1e293b',
  },
});
