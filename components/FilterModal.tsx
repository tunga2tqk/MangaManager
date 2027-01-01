import { Ionicons } from '@expo/vector-icons';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChapterCell } from '@/components/MangaDetailModal';
import { GRID_PADDING, SCREEN_WIDTH } from '@/constants/layout';
import { FILTER_CARD_CHAPTER_GAP, styles } from '@/styles/homeStyles';
import { hasGroupFilter, maskToTags, matchesGroupMask } from '@/utils/groupFilterOps';
import { GROUP_TAGS } from '@/utils/groupTagOps';
import { initialBoxCount, nextBoxCount } from '@/utils/progressiveOps';
import { getChapterGridMetrics, getLongestLabelLen } from '@/utils/sizeOps';
import { sortByName } from '@/utils/sortOps';
import type { AttributeGroup, MangaSeries } from '@/types';

function FilterTagChip({
  tag,
  selected,
  dimmed,
  onPress,
}: {
  tag: string;
  selected: boolean;
  dimmed: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[
        styles.tagChip,
        selected && styles.tagChipActive,
        dimmed && { opacity: 0.4 },
      ]}
      onPress={onPress}
    >
      <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>{tag}</Text>
    </Pressable>
  );
}

interface FilterModalProps {
  visible: boolean;
  onClose: () => void;
  seriesList: MangaSeries[];
  attributeGroups: AttributeGroup[];
  allTags: string[];
  dimmedUngroupedTags: Set<string>;
  baseFontSize: number;
  chapterSize: number;
  selectedFilterTags: string[];
  setSelectedFilterTags: React.Dispatch<React.SetStateAction<string[]>>;
  selectedGroupMask: number;
  onToggleGroup: (tag: number) => void;
  showMissingPanel: boolean;
  setShowMissingPanel: React.Dispatch<React.SetStateAction<boolean>>;
  filterMatchMode: 'any' | 'all';
  setFilterMatchMode: React.Dispatch<React.SetStateAction<'any' | 'all'>>;
  tagFilter: string;
  setTagFilter: React.Dispatch<React.SetStateAction<string>>;
  expandedGroupIds: string[];
  setExpandedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  getMatchingCountForTags: (testTags: string[], mode: 'any' | 'all', missingOnly: boolean) => number;
  tagsMatch: (itemTags?: string[], activeTags?: string[], mode?: 'any' | 'all') => boolean;
  onSelectSeries: (id: string) => void;
  onAddGroup?: (name: string) => void;
  onRemoveGroup?: (groupId: string) => void;
  onAddTagToGroup?: (groupId: string, tag: string) => void;
  onRemoveTagFromGroup?: (groupId: string, tag: string) => void;
}

// Ngân sách số ô (chapter cell) cho lần commit đầu và mỗi bước dựng lũy tiến.
const INITIAL_CELL_BUDGET = 30;
const STEP_CELL_BUDGET = 45;

// Bề rộng khả dụng của lưới ô tập trong một thẻ bộ = SCREEN_WIDTH trừ tổng lề/padding/border
// ngang của các container cha từ màn hình đến filterCardChapters:
//  - styles.fullscreenModalContent.padding = GRID_PADDING (16) × 2  (styles/homeStyles.ts:372-374)
//  - styles.filterCard.paddingHorizontal = 8 × 2                  (styles/homeStyles.ts:402)
//  - styles.filterCard.borderWidth = 1 × 2                        (styles/homeStyles.ts:404)
// (SafeAreaView styles.fullscreenModal không có padding ngang; inset trái/phải = 0 ở dọc màn.)
const FILTER_GRID_HORIZONTAL_INSET = GRID_PADDING * 2 + 8 * 2 + 1 * 2; // = 50

type PanelRow = {
  series: MangaSeries;
  chapters: MangaSeries['chapters'];
  metrics: { cellWidth: number; fontSize: number };
};

function FilterModal({
  visible,
  onClose,
  seriesList,
  attributeGroups,
  allTags,
  dimmedUngroupedTags,
  baseFontSize,
  chapterSize,
  selectedFilterTags,
  setSelectedFilterTags,
  selectedGroupMask,
  onToggleGroup,
  showMissingPanel,
  setShowMissingPanel,
  filterMatchMode,
  setFilterMatchMode,
  tagFilter,
  setTagFilter,
  expandedGroupIds,
  setExpandedGroupIds,
  getMatchingCountForTags,
  tagsMatch,
  onSelectSeries,
  onAddGroup,
  onRemoveGroup,
  onAddTagToGroup,
  onRemoveTagFromGroup,
}: FilterModalProps) {
  const [isAddingGroup, setIsAddingGroup] = useState(false);
  const [newGroupNameInput, setNewGroupNameInput] = useState('');
  const [addGroupError, setAddGroupError] = useState('');
  const [selectingTagForGroupId, setSelectingTagForGroupId] = useState<string | null>(null);

  // Nhãn nhóm đang chọn (từ mask) để hiển thị trạng thái nút và xóa khi Đặt lại.
  const selectedGroupTags = maskToTags(selectedGroupMask);

  // Số hộp đã hiển thị của panel đang bật (dựng lũy tiến để tránh lag khi mở Bộ lọc).
  const [visibleBoxCount, setVisibleBoxCount] = useState(0);
  const [lastPanelKey, setLastPanelKey] = useState('closed');

  // Tính metrics lưới ô tập cho một bộ: nhãn dài nhất lấy từ TOÀN BỘ chapters của bộ
  // (cùng nguồn như trang chi tiết), rồi gọi getChapterGridMetrics với bề rộng khả dụng
  // của thẻ bộ và gap dùng chung FILTER_CARD_CHAPTER_GAP.
  const computeRowMetrics = (series: MangaSeries) => {
    const labelLen = getLongestLabelLen(series.chapters.map((c) => c.number));
    const { cellWidth, fontSize } = getChapterGridMetrics(
      chapterSize,
      SCREEN_WIDTH - FILTER_GRID_HORIZONTAL_INSET,
      FILTER_CARD_CHAPTER_GAP,
      labelLen,
    );
    return { cellWidth, fontSize };
  };

  const sortedSeriesList = useMemo(() => sortByName(seriesList), [seriesList]);

  // Dữ liệu panel đang hiển thị; trả mảng rỗng khi modal ẩn để không tính toán vô ích.
  const visiblePanelRows = useMemo<PanelRow[]>(() => {
    if (!visible) return [];
    const rows: PanelRow[] = [];
    if (showMissingPanel) {
      sortedSeriesList.forEach((series) => {
        if (!matchesGroupMask(series, selectedGroupMask)) return;
        if (series.isGroup === true) return;
        const missing = series.chapters.filter((c) => c.status === 'missing');
        if (missing.length === 0) return;
        let includeSeries = true;
        if (selectedFilterTags.length > 0) {
          const seriesTagsMatch = tagsMatch(series.tags, selectedFilterTags, filterMatchMode);
          const chapterTagsMatch = missing.some((ch) => tagsMatch(ch.tags, selectedFilterTags, filterMatchMode));
          includeSeries = seriesTagsMatch || chapterTagsMatch;
        }
        if (!includeSeries) return;
        const displayedMissing = selectedFilterTags.length > 0
          ? (tagsMatch(series.tags, selectedFilterTags, filterMatchMode)
              ? missing
              : missing.filter((ch) => tagsMatch(ch.tags, selectedFilterTags, filterMatchMode)))
          : missing;
        if (displayedMissing.length === 0) return;
        rows.push({
          series,
          chapters: displayedMissing,
          metrics: computeRowMetrics(series),
        });
      });
    } else {
      sortedSeriesList.forEach((series) => {
        if (!matchesGroupMask(series, selectedGroupMask)) return;
        if (series.isGroup === true) return;
        const chaptersToShow = selectedFilterTags.length > 0
          ? (tagsMatch(series.tags, selectedFilterTags, filterMatchMode)
              ? series.chapters
              : series.chapters.filter((ch) => tagsMatch(ch.tags, selectedFilterTags, filterMatchMode)))
          : series.chapters;
        if (chaptersToShow.length === 0) return;
        rows.push({
          series,
          chapters: chaptersToShow,
          metrics: computeRowMetrics(series),
        });
      });
    }
    return rows;
  }, [visible, showMissingPanel, sortedSeriesList, selectedFilterTags, selectedGroupMask, filterMatchMode, tagsMatch, chapterSize]);

  const cellCounts = useMemo(() => visiblePanelRows.map((row) => row.chapters.length), [visiblePanelRows]);
  const cellCountsRef = useRef<number[]>(cellCounts);
  cellCountsRef.current = cellCounts;

  // Reset số hộp về mức ban đầu khi mở/đóng modal hoặc chuyển panel (điều chỉnh state ngay trong render).
  const panelKey = visible ? (showMissingPanel ? 'missing' : 'all') : 'closed';
  if (lastPanelKey !== panelKey) {
    setLastPanelKey(panelKey);
    setVisibleBoxCount(visible ? initialBoxCount(cellCounts, INITIAL_CELL_BUDGET) : 0);
  }

  // Dựng lũy tiến: sau mỗi khung hình tăng dần số hộp cho đến khi hiển thị hết panel.
  useEffect(() => {
    if (!visible) return;
    const total = cellCounts.length;
    const clamped = Math.min(visibleBoxCount, total);
    if (clamped !== visibleBoxCount) {
      setVisibleBoxCount(clamped);
      return;
    }
    if (clamped >= total) return;
    const rafId = requestAnimationFrame(() => {
      setVisibleBoxCount((prev) => nextBoxCount(cellCountsRef.current, prev, STEP_CELL_BUDGET));
    });
    return () => cancelAnimationFrame(rafId);
  }, [visible, visibleBoxCount, cellCounts.length]);

  const handleConfirmAddGroup = () => {
    const name = newGroupNameInput.trim();
    if (!name) {
      setAddGroupError('Tên nhóm không được để trống.');
      return;
    }
    const isDuplicate = attributeGroups.some(
      (g) => g.name.toLowerCase() === name.toLowerCase(),
    );
    if (isDuplicate) {
      setAddGroupError('Tên nhóm đã tồn tại.');
      return;
    }
    if (onAddGroup) {
      onAddGroup(name);
    }
    setIsAddingGroup(false);
    setNewGroupNameInput('');
    setAddGroupError('');
  };

  const handleTagPress = (tag: string, isDimmed: boolean) => {
    if (isDimmed) {
      setSelectedFilterTags([tag]);
    } else {
      setSelectedFilterTags((prev) =>
        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
      );
    }
  };

  const activeAddTagGroup = attributeGroups.find((g) => g.id === selectingTagForGroupId);

  const renderPanelCard = (row: PanelRow) => (
    <Pressable
      key={row.series.id}
      style={({ pressed }) => [styles.filterCard, pressed && { opacity: 0.85 }]}
      onPress={() => onSelectSeries(row.series.id)}>
      <Pressable style={styles.filterCardTitleContainer} onPress={() => onSelectSeries(row.series.id)}>
        <Text style={[styles.filterCardTitle, { fontSize: baseFontSize }]} numberOfLines={1}>{row.series.name}</Text>
      </Pressable>
      <View style={styles.filterCardChapters}>
        {row.chapters.map((c) => (
          <ChapterCell
            key={c.number}
            chapter={c}
            cellWidth={row.metrics.cellWidth}
            fontSize={row.metrics.fontSize}
            onPress={(_n) => onSelectSeries(row.series.id)}
          />
        ))}
      </View>
    </Pressable>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}>
      <SafeAreaView style={styles.fullscreenModal}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Bộ lọc</Text>
          <Pressable
            onPress={onClose}
            accessibilityLabel="Đóng bộ lọc"
            style={{ minWidth: 48, minHeight: 48, padding: 10, alignItems: 'center', justifyContent: 'center' }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={28} color="#64748b" />
          </Pressable>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.fullscreenModalContent}
          nestedScrollEnabled={true}
          keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
            <Pressable
              style={[styles.filterOption, showMissingPanel && styles.filterOptionActive, { flex: 1, paddingHorizontal: 12 }]}
              onPress={() => setShowMissingPanel((s) => !s)}>
              <Text
                style={[styles.filterOptionText, showMissingPanel && styles.filterOptionTextActive]}>
                Còn thiếu
              </Text>
            </Pressable>

            <Pressable
              style={[styles.filterOption, filterMatchMode === 'any' && styles.filterOptionActive, { paddingHorizontal: 12, width: 60, alignItems: 'center' }]}
              onPress={() => setFilterMatchMode('any')}>
              <Text style={[styles.filterOptionText, filterMatchMode === 'any' && styles.filterOptionTextActive]}>OR</Text>
            </Pressable>

            <Pressable
              style={[styles.filterOption, filterMatchMode === 'all' && styles.filterOptionActive, { paddingHorizontal: 12, width: 60, alignItems: 'center' }]}
              onPress={() => setFilterMatchMode('all')}>
              <Text style={[styles.filterOptionText, filterMatchMode === 'all' && styles.filterOptionTextActive]}>AND</Text>
            </Pressable>

            <Pressable
              style={[styles.filterOption, { width: 44, paddingHorizontal: 0, alignItems: 'center', justifyContent: 'center' }]}
              accessibilityLabel="Đặt lại bộ lọc"
              onPress={() => {
                setSelectedFilterTags([]);
                setTagFilter('all');
                setShowMissingPanel(true);
                setFilterMatchMode('all');
                selectedGroupTags.forEach((tag) => onToggleGroup(tag));
              }}>
              <Ionicons name="refresh" size={18} color="#64748b" />
            </Pressable>

            <Pressable
              style={[styles.filterOption, { width: 44, paddingHorizontal: 0, alignItems: 'center', justifyContent: 'center' }]}
              accessibilityLabel="Thêm nhóm"
              onPress={() => {
                setIsAddingGroup(true);
                setNewGroupNameInput('');
                setAddGroupError('');
              }}>
              <Ionicons name="add" size={18} color="#64748b" />
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Text style={{ fontSize: 14, color: '#475569', fontWeight: '600' }}>Nhóm</Text>
            {GROUP_TAGS.map((tag) => {
              const selected = selectedGroupTags.includes(tag);
              return (
                <Pressable
                  key={tag}
                  style={[styles.filterOption, selected && styles.filterOptionActive, { flex: 1, paddingHorizontal: 12 }]}
                  accessibilityLabel={`Nhóm ${tag}`}
                  onPress={() => onToggleGroup(tag)}>
                  <Text style={[styles.filterOptionText, selected && styles.filterOptionTextActive]}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Render Attribute Groups Buttons / Expanded Boxes */}
          <View style={styles.attributeGroupsFilterSection}>
            {attributeGroups.map((group) => {
              const isExpanded = expandedGroupIds.includes(group.id);
              const selectedCount = group.tags.filter((t) => selectedFilterTags.includes(t)).length;
              const hasSelected = selectedCount > 0;

              if (!isExpanded) {
                // Collapsed state: Button [Tên nhóm +]
                return (
                  <Pressable
                    key={group.id}
                    style={[
                      styles.filterGroupButton,
                      hasSelected ? styles.filterGroupButtonSelected : styles.filterGroupButtonDefault,
                      { flexDirection: 'row', gap: 6 },
                    ]}
                    onPress={() => setExpandedGroupIds((prev) => [...prev, group.id])}>
                    <Text
                      style={[
                        styles.filterGroupButtonText,
                        hasSelected
                          ? styles.filterGroupButtonTextSelected
                          : styles.filterGroupButtonTextDefault,
                      ]}>
                      {group.name}
                    </Text>
                    <Ionicons
                      name="chevron-down-outline"
                      size={16}
                      color={hasSelected ? '#15803d' : '#1d4ed8'}
                    />
                  </Pressable>
                );
              } else {
                // Expanded state: Expanded Box
                return (
                  <View
                    key={group.id}
                    style={[
                      styles.filterGroupExpandedBox,
                      hasSelected
                        ? styles.filterGroupExpandedBoxSelected
                        : styles.filterGroupExpandedBoxDefault,
                    ]}>
                    <View style={styles.filterGroupHeader}>
                      <Text style={styles.filterGroupName}>{group.name}</Text>
                      <View style={styles.filterGroupActions}>
                        <Pressable
                          accessibilityLabel="Thêm tag vào nhóm"
                          style={{
                            width: 44,
                            minHeight: 44,
                            borderRadius: 6,
                            backgroundColor: '#e0f2fe',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          onPress={() => setSelectingTagForGroupId(group.id)}>
                          <Ionicons name="add" size={16} color="#0284c7" />
                        </Pressable>
                        <Pressable
                          style={styles.filterGroupCollapseBtn}
                          onPress={() => {
                            setExpandedGroupIds((prev) => prev.filter((id) => id !== group.id));
                          }}>
                          <Ionicons name="chevron-up-outline" size={14} color="#0284c7" />
                          <Text style={styles.filterGroupCollapseText}>Thu gọn</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel="Xóa nhóm"
                          style={styles.filterGroupClearBtn}
                          onPress={() => {
                            Alert.alert(
                              'Xóa nhóm',
                              `Bạn có chắc muốn xóa nhóm "${group.name}"? Các thẻ trong nhóm sẽ quay về "Thẻ khác".`,
                              [
                                { text: 'Hủy', style: 'cancel' },
                                {
                                  text: 'Xóa',
                                  style: 'destructive',
                                  onPress: () => {
                                    if (onRemoveGroup) {
                                      onRemoveGroup(group.id);
                                    }
                                    setExpandedGroupIds((prev) => prev.filter((id) => id !== group.id));
                                  },
                                },
                              ],
                            );
                          }}>
                          <Ionicons name="trash-outline" size={14} color="#ef4444" />
                          <Text style={styles.filterGroupClearText}>Xóa</Text>
                        </Pressable>
                      </View>
                    </View>

                    {group.tags.length > 0 && (
                      <View style={styles.tagGrid}>
                        {group.tags.map((tag) => {
                          const selected = selectedFilterTags.includes(tag);
                          const isDimmed = dimmedUngroupedTags.has(tag);
                          return (
                            <View key={tag} style={{ position: 'relative', alignSelf: 'flex-start' }}>
                              <FilterTagChip
                                tag={tag}
                                selected={selected}
                                dimmed={isDimmed}
                                onPress={() => handleTagPress(tag, isDimmed)}
                              />
                              <Pressable
                                style={{
                                  position: 'absolute',
                                  top: -6,
                                  right: -6,
                                  width: 24,
                                  height: 24,
                                  borderRadius: 12,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  backgroundColor: '#ef4444',
                                  borderWidth: 1.5,
                                  borderColor: '#ffffff',
                                  zIndex: 1,
                                }}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                onPress={() => {
                                  if (onRemoveTagFromGroup) {
                                    onRemoveTagFromGroup(group.id, tag);
                                  }
                                }}
                                accessibilityLabel={`Xóa tag ${tag} khỏi nhóm`}>
                                <Ionicons name="close" size={16} color="#ffffff" />
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              }
            })}
          </View>

          {/* Form thêm nhóm */}
          {isAddingGroup && (
            <View style={{ marginBottom: 14 }}>
              <View style={{ backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', padding: 12 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#1e293b', marginBottom: 8 }}>
                  Tạo nhóm đặc điểm mới
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderWidth: 1,
                      borderColor: addGroupError ? '#ef4444' : '#cbd5e1',
                      borderRadius: 8,
                      paddingHorizontal: 12,
                      backgroundColor: '#fff',
                      fontSize: 14,
                      color: '#0f172a',
                    }}
                    placeholder="Nhập tên nhóm mới..."
                    placeholderTextColor="#94a3b8"
                    value={newGroupNameInput}
                    onChangeText={(text) => {
                      setNewGroupNameInput(text);
                      setAddGroupError('');
                    }}
                    autoFocus={true}
                  />
                  <Pressable
                    style={{
                      minHeight: 44,
                      paddingHorizontal: 16,
                      backgroundColor: '#2563eb',
                      borderRadius: 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    onPress={handleConfirmAddGroup}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Lưu</Text>
                  </Pressable>
                  <Pressable
                    style={{
                      minHeight: 44,
                      paddingHorizontal: 14,
                      backgroundColor: '#e2e8f0',
                      borderRadius: 8,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    onPress={() => {
                      setIsAddingGroup(false);
                      setNewGroupNameInput('');
                      setAddGroupError('');
                    }}>
                    <Text style={{ color: '#475569', fontWeight: '600', fontSize: 13 }}>Hủy</Text>
                  </Pressable>
                </View>
                {!!addGroupError && (
                  <Text style={{ color: '#ef4444', fontSize: 12, marginTop: 6, fontWeight: '500' }}>
                    {addGroupError}
                  </Text>
                )}
              </View>
            </View>
          )}

          {/* Ungrouped tags section */}
          {(() => {
            const groupedTagSet = new Set(
              attributeGroups.flatMap((g) => g.tags.map((t) => t.toLowerCase())),
            );
            const ungroupedTags = allTags.filter((t) => !groupedTagSet.has(t.toLowerCase()));
            if (ungroupedTags.length === 0) return null;

            return (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.ungroupedTagsTitle}>Thẻ khác</Text>
                <View style={styles.tagGrid}>
                  {ungroupedTags.map((tag) => {
                    const selected = selectedFilterTags.includes(tag);
                    const isDimmed = dimmedUngroupedTags.has(tag);
                    return (
                      <FilterTagChip
                        key={tag}
                        tag={tag}
                        selected={selected}
                        dimmed={isDimmed}
                        onPress={() => handleTagPress(tag, isDimmed)}
                      />
                    );
                  })}
                </View>
              </View>
            );
          })()}

          {showMissingPanel ? (
            <View style={{ marginTop: 12 }}>
              <View style={{ marginTop: 8 }}>
                {visiblePanelRows.length === 0 ? (
                  <View>
                    <Text style={styles.emptySubtitle}>Không có bộ truyện thiếu theo bộ lọc</Text>
                    {hasGroupFilter(selectedGroupMask) && (
                      <Text style={styles.emptySubtitle}>
                        Đang lọc Nhóm {maskToTags(selectedGroupMask).join(', ')}
                      </Text>
                    )}
                  </View>
                ) : (
                  visiblePanelRows.slice(0, visibleBoxCount).map(renderPanelCard)
                )}
              </View>
            </View>
          ) : (
            <View style={{ marginTop: 12 }}>
              <View style={{ marginTop: 8 }}>
                {visiblePanelRows.length === 0 ? (
                  <View>
                    <Text style={styles.emptySubtitle}>Không có chương theo bộ lọc</Text>
                    {hasGroupFilter(selectedGroupMask) && (
                      <Text style={styles.emptySubtitle}>
                        Đang lọc Nhóm {maskToTags(selectedGroupMask).join(', ')}
                      </Text>
                    )}
                  </View>
                ) : (
                  visiblePanelRows.slice(0, visibleBoxCount).map(renderPanelCard)
                )}
              </View>
            </View>
          )}

          <View style={{ height: 28 }} />
        </ScrollView>

        {/* Modal chọn tag để thêm vào nhóm */}
        <Modal
          visible={!!selectingTagForGroupId}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setSelectingTagForGroupId(null)}>
          <View
            style={{
              flex: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 20,
            }}>
            <View
              style={{
                width: '100%',
                maxHeight: '80%',
                backgroundColor: '#fff',
                borderRadius: 16,
                padding: 16,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.2,
                shadowRadius: 8,
                elevation: 5,
              }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                  paddingBottom: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: '#f1f5f9',
                }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: '#0f172a', flex: 1 }}>
                  Thêm tag vào nhóm &quot;{activeAddTagGroup?.name}&quot;
                </Text>
                <Pressable
                  style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                  onPress={() => setSelectingTagForGroupId(null)}>
                  <Ionicons name="close" size={24} color="#64748b" />
                </Pressable>
              </View>

              <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
                Nhấn vào tag dưới đây để đưa vào nhóm. Tag ở nhóm khác sẽ tự động được chuyển sang nhóm này.
              </Text>

              <ScrollView style={{ maxHeight: 350 }} keyboardShouldPersistTaps="handled">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(() => {
                    if (!activeAddTagGroup) return null;
                    const availableCandidateTags = allTags.filter(
                      (t) => !activeAddTagGroup.tags.map((x) => x.toLowerCase()).includes(t.toLowerCase()),
                    );

                    if (availableCandidateTags.length === 0) {
                      return (
                        <Text style={{ fontSize: 13, color: '#94a3b8', fontStyle: 'italic', paddingVertical: 12 }}>
                          Tất cả các tag hiện tại đã có trong nhóm này.
                        </Text>
                      );
                    }

                    return availableCandidateTags.map((tag) => {
                      const otherGroup = attributeGroups.find(
                        (g) => g.id !== activeAddTagGroup.id && g.tags.some((t) => t.toLowerCase() === tag.toLowerCase()),
                      );

                      return (
                        <Pressable
                          key={tag}
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            backgroundColor: '#f1f5f9',
                            borderRadius: 8,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            borderWidth: 1,
                            borderColor: '#cbd5e1',
                          }}
                          onPress={() => {
                            if (onAddTagToGroup) {
                              onAddTagToGroup(activeAddTagGroup.id, tag);
                            }
                          }}>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: '#1e293b' }}>{tag}</Text>
                          {otherGroup ? (
                            <Text style={{ fontSize: 11, color: '#6366f1', fontWeight: '500' }}>
                              ({otherGroup.name})
                            </Text>
                          ) : (
                            <Ionicons name="add-circle" size={16} color="#0284c7" />
                          )}
                        </Pressable>
                      );
                    });
                  })()}
                </View>
              </ScrollView>

              <Pressable
                style={{
                  marginTop: 16,
                  minHeight: 44,
                  backgroundColor: '#f1f5f9',
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                onPress={() => setSelectingTagForGroupId(null)}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#475569' }}>Đóng</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </Modal>
  );
}

export default memo(FilterModal);
