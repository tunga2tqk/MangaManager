import { Ionicons } from '@expo/vector-icons';
import React, { memo, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import SortButton from '@/components/SortButton';
import { SCREEN_WIDTH } from '@/constants/layout';
import { PENDING_GOLD } from '@/styles/homeStyles';
import type { Chapter, GroupTag, MangaSeries } from '@/types';
import { GROUP_TAGS, getGroupTag } from '@/utils/groupTagOps';
import { sortByName, type SortDirection, type SortMode } from '@/utils/sortOps';
import {
  getChapterGridMetrics,
  getLongestLabelLen,
  getSpecialChapterScale,
} from '@/utils/sizeOps';
import { countByChapterFilter, filterByChapterFilter, type ChapterFilter } from '@/utils/chapterFilterOps';

const GRID_PADDING = 16;
const GRID_GAP = 10;

export const STATUS_COLORS = {
  owned: '#22c55e',
  missing: '#64748b',
};

export type { ChapterFilter };

const FILTER_LEGEND_BUTTONS: { key: ChapterFilter; label: string; color: string }[] = [
  { key: 'missing', label: 'Chưa có', color: STATUS_COLORS.missing },
  { key: 'owned', label: 'Đã có', color: STATUS_COLORS.owned },
  { key: 'all', label: 'Tất cả', color: '#6366f1' },
];

interface MangaDetailModalProps {
  series: MangaSeries;
  chapterFilter: ChapterFilter;
  filteredChapters: Chapter[];
  chapterSize: number;
  path?: MangaSeries[];
  children?: MangaSeries[];
  onBreadcrumbPress?: (id: string) => void;
  onChildPress?: (id: string) => void;
  onGroupTagChange: (tag: GroupTag) => void;
  onFilterChange: (filter: ChapterFilter) => void;
  onAddSpecial: () => void;
  onChapterPress: (number: number) => void;
  onSpecialPress: (id: string) => void;
  sortMode: SortMode;
  sortDirection: SortDirection;
  onSortChange: (mode: SortMode, direction: SortDirection) => void;
  highlightedChapterNumbers?: ReadonlySet<number> | number[];
  highlightedSpecialIds?: ReadonlySet<string> | string[];
}

export const ChapterCell = memo(function ChapterCell({
  chapter,
  onPress,
  onLongPress,
  size,
  fontSize,
  cellWidth,
  highlighted = false,
  dimmed = false,
}: {
  chapter: Chapter;
  onPress?: (number: number) => void;
  onLongPress?: (number: number) => void;
  size?: number;
  fontSize?: number;
  cellWidth?: number;
  highlighted?: boolean;
  dimmed?: boolean;
}) {
  const isOwned = chapter.status === 'owned';
  const count = chapter.count || 1;
  const hasDuplicate = isOwned && count > 1;

  const numStr = String(chapter.number);
  const is3DigitsPlus = numStr.length >= 3;
  const isFixedWidth = cellWidth !== undefined;

  const baseFontSize = fontSize ?? 14;
  const effectiveFontSize = size
    ? (is3DigitsPlus ? Math.min(baseFontSize, Math.round(size * (numStr.length === 3 ? 0.34 : 0.30))) : baseFontSize)
    : baseFontSize;

  const paddingHorizontal = isFixedWidth
    ? 0
    : size
      ? (is3DigitsPlus ? 1 : Math.max(2, Math.round(effectiveFontSize * 0.2)))
      : Math.max(4, Math.round(effectiveFontSize * 0.5));
  const paddingVertical = size
    ? 2
    : Math.max(2, Math.round(effectiveFontSize * 0.3));
  const badgeSize = Math.max(10, Math.round(effectiveFontSize * 0.85));
  const badgeFontSize = Math.max(7, Math.round(effectiveFontSize * 0.65));

  return (
    <Pressable
      style={[
        styles.chapterCell,
        {
          paddingHorizontal,
          paddingVertical,
        },
        isFixedWidth
          ? { width: cellWidth }
          : { minWidth: size ? size : Math.max(Math.round(effectiveFontSize * 1.8), Math.round(effectiveFontSize * 0.7 * numStr.length + paddingHorizontal * 2)) },
        size ? { width: size, height: size } : null,
        isOwned ? styles.chapterCellOwned : styles.chapterCellMissing,
        highlighted && styles.chapterCellPending,
        dimmed && styles.chapterCellCut,
      ]}
      onPress={onPress ? () => onPress(chapter.number) : undefined}
      onLongPress={onLongPress ? () => onLongPress(chapter.number) : undefined}
      disabled={!onPress && !onLongPress}>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit={true}
        minimumFontScale={0.7}
        style={[
          styles.chapterNumber,
          isOwned && styles.chapterNumberOwned,
          { fontSize: effectiveFontSize },
        ]}>
        {chapter.number}
      </Text>
      {hasDuplicate && (
        <View
          style={[
            styles.duplicateBadge,
            {
              minWidth: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
              paddingHorizontal: Math.max(1, Math.round(effectiveFontSize * 0.15)),
            },
          ]}>
          <Text style={[styles.duplicateBadgeText, { fontSize: badgeFontSize }]}>{count}</Text>
        </View>
      )}
    </Pressable>
  );
});

export default function MangaDetailModal({
  series,
  chapterFilter,
  filteredChapters,
  chapterSize,
  path,
  children,
  onBreadcrumbPress,
  onChildPress,
  onGroupTagChange,
  onFilterChange,
  onAddSpecial,
  onChapterPress,
  onSpecialPress,
  sortMode,
  sortDirection,
  onSortChange,
  highlightedChapterNumbers = [],
  highlightedSpecialIds = [],
}: MangaDetailModalProps) {
  const isGroup = series.isGroup === true;
  const highlightedChapterNumberSet: ReadonlySet<number> = Array.isArray(highlightedChapterNumbers)
    ? new Set(highlightedChapterNumbers)
    : highlightedChapterNumbers;
  const highlightedSpecialIdSet: ReadonlySet<string> = Array.isArray(highlightedSpecialIds)
    ? new Set(highlightedSpecialIds)
    : highlightedSpecialIds;

  const hasTouched = highlightedChapterNumberSet.size + highlightedSpecialIdSet.size > 0;
  const effectiveFilter: ChapterFilter = chapterFilter === 'trial' && !hasTouched ? 'all' : chapterFilter;
  const isTrial = effectiveFilter === 'trial';

  const specialChapters = series.specialChapters || [];
  const visibleChapters = isTrial
    ? filteredChapters.filter((chapter) => highlightedChapterNumberSet.has(chapter.number))
    : filteredChapters;
  const filteredSpecialChapters = isTrial
    ? specialChapters.filter((chapter) => highlightedSpecialIdSet.has(chapter.id))
    : filterByChapterFilter(specialChapters, effectiveFilter);
  const visibleSpecialChapters =
    sortMode === 'abc' ? sortByName(filteredSpecialChapters, sortDirection) : filteredSpecialChapters;

  // Độ dài nhãn dài nhất của số tập của bộ (tính MỘT lần cho cả bộ).
  const chapterLabelLen = useMemo(
    () => getLongestLabelLen(series.chapters.map((c) => c.number)),
    [series.chapters],
  );

  // Bề rộng khả dụng thật của lưới tập = chiều ngang modal (full-screen) trừ padding 2 bên.
  const chapterGrid = useMemo(() => {
    const available = SCREEN_WIDTH - GRID_PADDING * 2;
    const { cellWidth, fontSize } = getChapterGridMetrics(chapterSize, available, GRID_GAP, chapterLabelLen);
    return { cellWidth, fontSize };
  }, [chapterSize, chapterLabelLen]);

  const specialScale = getSpecialChapterScale(chapterSize);

  return (
    <>
      <View style={styles.detailHeader}>
        {/* Hàng "Nhóm" + 5 nút 1–5 trên cùng một hàng */}
        <View style={styles.groupTagRow}>
          <Text style={styles.groupTagLabel}>Nhóm</Text>
          {GROUP_TAGS.map((tag) => {
            const selected = getGroupTag(series) === tag;
            return (
              <Pressable
                key={tag}
                style={[styles.groupTagBtn, selected && styles.groupTagBtnActive]}
                onPress={() => onGroupTagChange(tag)}>
                <Text style={[styles.groupTagBtnText, selected && styles.groupTagBtnTextActive]}>{tag}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {(path && path.length > 1) ? (
        <ScrollView
          horizontal
          style={styles.breadcrumbBar}
          contentContainerStyle={styles.breadcrumbContent}
          showsHorizontalScrollIndicator={false}>
          {path.map((node, idx) => {
            const isLast = idx === path.length - 1;
            return (
              <View key={node.id} style={styles.breadcrumbItem}>
                {idx > 0 && <Ionicons name="chevron-forward" size={14} color="#94a3b8" />}
                <Pressable disabled={isLast} onPress={() => !isLast && onBreadcrumbPress?.(node.id)}>
                  <Text style={[styles.breadcrumbText, isLast && styles.breadcrumbTextCurrent]}>
                    {node.name}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      ) : null}

      {!isGroup && (
        <View style={styles.legendRow}>
          {FILTER_LEGEND_BUTTONS.map(({ key, label, color }) => {
            const selected = effectiveFilter === key;
            const count = countByChapterFilter(series, key);
            return (
              <Pressable
                key={key}
                style={[styles.filterLegendBtn, selected && styles.filterLegendBtnActive]}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                onPress={() => {
                  if (!selected) onFilterChange(key);
                }}>
                <View style={styles.filterLegendLabelRow}>
                  <View style={[styles.legendDot, { backgroundColor: color }]} />
                  <Text style={[styles.filterLegendText, selected && styles.filterLegendTextActive]}>{label}</Text>
                </View>
                <Text
                  style={[styles.filterLegendCount, selected && styles.filterLegendTextActive]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}>
                  {count}
                </Text>
              </Pressable>
            );
          })}
          <View style={styles.sortButtonWrapper}>
            <SortButton
              mode={sortMode}
              direction={sortDirection}
              onChange={onSortChange}
              containerStyle={styles.sortButtonDetail}
            />
          </View>
          <Pressable style={styles.addSpecialButton} onPress={onAddSpecial} accessibilityLabel="Thêm tập đặc biệt">
            <Ionicons name="add" size={20} color="#4338ca" />
          </Pressable>
        </View>
      )}

      <ScrollView
        style={styles.gridList}
        contentContainerStyle={styles.seriesGridContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
      >
        {series.chapters.length > 0 && (
          visibleChapters.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="filter-outline" size={48} color="#cbd5e1" />
              <Text style={styles.emptySubtitle}>
                {isTrial ? 'Không có tập thường nào đang chờ chốt' : 'Không có tập nào phù hợp bộ lọc'}
              </Text>
            </View>
          ) : (
            <View style={styles.seriesGrid}>
              {visibleChapters.map((item) => (
                <ChapterCell
                  key={item.number}
                  chapter={item}
                  cellWidth={chapterGrid.cellWidth}
                  fontSize={chapterGrid.fontSize}
                  onPress={onChapterPress}
                  onLongPress={onChapterPress}
                  highlighted={highlightedChapterNumberSet.has(item.number)}
                />
              ))}
            </View>
          )
        )}

        {!isGroup && series.chapters.length === 0 && specialChapters.length === 0 && (
          <Text style={styles.regularEmptyHint}>
            Chưa có tập nào. Chạm tên bộ để đặt số tập thường, hoặc bấm "Thêm tập đặc biệt".
          </Text>
        )}

        {specialChapters.length > 0 && (visibleSpecialChapters.length > 0 || isTrial) && (
          <View style={[styles.specialSection, series.chapters.length > 0 && { marginTop: 16 }]}>
            <View style={styles.specialList}>
              {visibleSpecialChapters.length === 0 ? (
                <Text style={styles.specialEmptyHint}>Không có tập đặc biệt nào đang chờ chốt</Text>
              ) : (
                visibleSpecialChapters.map((chapter) => {
                  const spCount = chapter.count || 1;
                  const spHasDuplicate = chapter.status === 'owned' && spCount > 1;
                  return (
                    <Pressable
                      key={chapter.id}
                      style={[
                        styles.specialChapter,
                        {
                          paddingHorizontal: Math.round(14 * specialScale),
                          paddingVertical: Math.round(12 * specialScale),
                        },
                        chapter.status === 'owned' && styles.specialChapterOwned,
                        highlightedSpecialIdSet.has(chapter.id) && styles.specialChapterPending,
                      ]}
                      onPress={() => onSpecialPress(chapter.id)}
                      onLongPress={() => onSpecialPress(chapter.id)}>
                      <Ionicons
                        name={chapter.status === 'owned' ? 'checkmark-circle' : 'ellipse-outline'}
                        size={20}
                        color={chapter.status === 'owned' ? STATUS_COLORS.owned : STATUS_COLORS.missing}
                      />
                      <Text style={[styles.specialChapterName, { fontSize: Math.round(14 * specialScale) }]}>{chapter.name}</Text>
                      {spHasDuplicate && (
                        <View style={styles.duplicateBadge}>
                          <Text style={styles.duplicateBadgeText}>{spCount}</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })
              )}
            </View>
          </View>
        )}

        {(children && children.length > 0) && (
          <View style={styles.childrenSection}>
            {isGroup && (
              <View style={styles.childrenSortRow}>
                <SortButton
                  mode={sortMode}
                  direction={sortDirection}
                  onChange={onSortChange}
                  containerStyle={styles.sortButtonDetail}
                />
              </View>
            )}
            <Text style={styles.childrenTitle}>Bộ nhỏ ({children.length})</Text>
            <View style={styles.childrenList}>
              {children.map((child) => (
                <Pressable key={child.id} style={styles.childRow} onPress={() => onChildPress?.(child.id)}>
                  <Ionicons name={child.isGroup === true ? 'folder' : 'library'} size={18} color="#6366f1" />
                  <Text style={styles.childRowName} numberOfLines={1}>{child.name}</Text>
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {isGroup && (!children || children.length === 0) && (
          <Text style={styles.childrenEmptyHint}>Chưa có bộ nhỏ, nhấn tên để thêm</Text>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  gridList: {
    flex: 1,
  },
  seriesGridContent: {
    padding: GRID_PADDING,
    paddingBottom: 24,
  },
  seriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 6,
  },
  detailHeader: {
    paddingHorizontal: GRID_PADDING,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  groupTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  groupTagLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
    marginRight: 2,
  },
  groupTagBtn: {
    flex: 1,
    minWidth: 40,
    minHeight: 40,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTagBtnActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  groupTagBtnText: {
    fontSize: 14,
    color: '#475569',
    fontWeight: '700',
  },
  groupTagBtnTextActive: {
    color: '#4338ca',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
    paddingHorizontal: GRID_PADDING,
    paddingVertical: 10,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  filterLegendBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
    minWidth: 44,
  },
  filterLegendBtnActive: {
    backgroundColor: '#eef2ff',
  },
  filterLegendLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterLegendText: {
    fontSize: 12,
    color: '#64748b',
  },
  filterLegendTextActive: {
    color: '#4338ca',
    fontWeight: '700',
  },
  filterLegendCount: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  addSpecialButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eef2ff',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 10,
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  sortButtonWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortButtonDetail: {
    backgroundColor: '#eef2ff',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  specialSection: {},
  specialList: {
    gap: 8,
  },
  specialChapter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  specialChapterOwned: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  specialChapterPending: {
    borderColor: PENDING_GOLD,
  },
  specialChapterName: {
    flex: 1,
    fontSize: 14,
    color: '#1e293b',
    fontWeight: '600',
  },
  specialEmptyHint: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 24,
    textAlign: 'center',
  },
  regularEmptyHint: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 24,
    textAlign: 'center',
  },
  chapterCell: {
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  chapterCellOwned: {
    backgroundColor: '#dcfce7',
    borderColor: '#bbf7d0',
  },
  chapterCellMissing: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
  },
  chapterCellPending: {
    borderColor: PENDING_GOLD,
  },
  chapterCellCut: {
    opacity: 0.4,
  },
  chapterNumber: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748b',
  },
  chapterNumberOwned: {
    color: '#166534',
  },
  duplicateBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#a855f7',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  duplicateBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#fff',
  },
  breadcrumbBar: {
    flexGrow: 0,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  breadcrumbContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GRID_PADDING,
    paddingVertical: 8,
  },
  breadcrumbItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  breadcrumbText: {
    fontSize: 13,
    color: '#6366f1',
    fontWeight: '600',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  breadcrumbTextCurrent: {
    color: '#1e293b',
  },
  childrenSection: {
    marginTop: 24,
  },
  childrenSortRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  childrenTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 8,
  },
  childrenList: {
    gap: 8,
  },
  childRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  childRowName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  childrenEmptyHint: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 24,
    textAlign: 'center',
  },
});

