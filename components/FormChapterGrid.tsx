import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ChapterCell, STATUS_COLORS } from '@/components/MangaDetailModal';
import { SCREEN_WIDTH } from '@/constants/layout';
import { PENDING_GOLD } from '@/styles/homeStyles';
import type { Chapter, MangaSeries } from '@/types';
import {
  buildRegularCells,
  buildSpecialCells,
  chapterCount,
  getDisplayTotal,
  specialChapterCount,
  type FormOverrides,
} from '@/utils/formChapterOps';
import { getChapterGridMetrics, getLongestLabelLen, getSpecialChapterScale } from '@/utils/sizeOps';
import { sortByName, type SortDirection, type SortMode } from '@/utils/sortOps';

// Bề rộng khả dụng của lưới trong form = SCREEN_WIDTH trừ padding ngang của styles.modalContent (20 × 2).
const FORM_GRID_GAP = 8;
const MODAL_HORIZONTAL_PADDING = 20;

interface FormChapterGridProps {
  baseline: MangaSeries;
  total: number;
  overrides: FormOverrides;
  chapterSize: number;
  sortMode: SortMode;
  sortDirection: SortDirection;
  onToggleRegular: (number: number) => void;
  onToggleSpecial: (id: string) => void;
  onSetRegular: (number: number, count: number) => void;
  onSetSpecial: (id: string, count: number) => void;
}

type QuantityTarget =
  | { type: 'regular'; number: number }
  | { type: 'special'; id: string; name: string };

// Cache theo (number, count) để ô không đổi giữ nguyên tham chiếu chapter → React.memo có tác dụng.
const chapterCache = new Map<string, Chapter>();

/** Dựng Chapter phù hợp cho ChapterCell từ một ô thường (số tập + số bản hiển thị). */
function regularCellChapter(number: number, count: number): Chapter {
  const key = `${number}:${count}`;
  const cached = chapterCache.get(key);
  if (cached) return cached;
  const chapter: Chapter = {
    number,
    status: count >= 1 ? 'owned' : 'missing',
    count: count >= 1 ? count : undefined,
  };
  chapterCache.set(key, chapter);
  return chapter;
}

export default function FormChapterGrid({
  baseline,
  total,
  overrides,
  chapterSize,
  sortMode,
  sortDirection,
  onToggleRegular,
  onToggleSpecial,
  onSetRegular,
  onSetSpecial,
}: FormChapterGridProps) {
  const specials = useMemo(
    () => (sortMode === 'abc' ? sortByName(baseline.specialChapters ?? [], sortDirection) : baseline.specialChapters ?? []),
    [baseline.specialChapters, sortMode, sortDirection],
  );

  const displayTotal = useMemo(() => getDisplayTotal(baseline.chapters, total), [baseline.chapters, total]);
  const cells = useMemo(
    () => buildRegularCells(baseline.chapters, displayTotal, overrides),
    [baseline.chapters, displayTotal, overrides],
  );
  const specialCells = useMemo(() => buildSpecialCells(specials, overrides), [specials, overrides]);
  const cellChapters = useMemo(() => cells.map((c) => regularCellChapter(c.number, c.count)), [cells]);

  const labelLen = useMemo(() => getLongestLabelLen(cells.map((c) => c.number)), [cells]);
  const grid = useMemo(() => {
    const available = SCREEN_WIDTH - MODAL_HORIZONTAL_PADDING * 2;
    return getChapterGridMetrics(chapterSize, available, FORM_GRID_GAP, labelLen);
  }, [chapterSize, labelLen]);
  const specialScale = getSpecialChapterScale(chapterSize);

  // Handler ổn định tham chiếu: đọc baseline/overrides qua ref (theo DESIGN_NOTES 7(k)).
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;

  const [quantityTarget, setQuantityTarget] = useState<QuantityTarget | null>(null);
  const [quantityValue, setQuantityValue] = useState(0);

  const handleLongPressRegular = useCallback((number: number) => {
    const base = baselineRef.current;
    const ch = base.chapters.find((c) => c.number === number);
    const baseCount = ch ? chapterCount(ch) : 0;
    const current = number in overridesRef.current.regular ? overridesRef.current.regular[number] : baseCount;
    setQuantityValue(Math.max(0, Math.min(99, current)));
    setQuantityTarget({ type: 'regular', number });
  }, []);

  const handleLongPressSpecial = useCallback((id: string) => {
    const base = baselineRef.current;
    const sp = (base.specialChapters ?? []).find((c) => c.id === id);
    const baseCount = sp ? specialChapterCount(sp) : 0;
    const current = id in overridesRef.current.special ? overridesRef.current.special[id] : baseCount;
    setQuantityValue(Math.max(0, Math.min(99, current)));
    setQuantityTarget({ type: 'special', id, name: sp?.name ?? 'tập đặc biệt' });
  }, []);

  const handleConfirmQuantity = useCallback(() => {
    if (!quantityTarget) return;
    const newCount = Math.max(0, Math.min(99, quantityValue));
    if (quantityTarget.type === 'regular') {
      onSetRegular(quantityTarget.number, newCount);
    } else {
      onSetSpecial(quantityTarget.id, newCount);
    }
    setQuantityTarget(null);
  }, [quantityTarget, quantityValue, onSetRegular, onSetSpecial]);

  const quantityTitle = quantityTarget
    ? quantityTarget.type === 'regular'
      ? `Tập ${quantityTarget.number}`
      : `Tập ${quantityTarget.name}`
    : '';

  return (
    <>
      <View style={styles.container}>
        {cells.length > 0 && (
          <View style={styles.grid}>
            {cells.map((cell, i) => (
              <ChapterCell
                key={cell.number}
                chapter={cellChapters[i]}
                cellWidth={grid.cellWidth}
                fontSize={grid.fontSize}
                onPress={cell.cut ? undefined : onToggleRegular}
                onLongPress={cell.cut ? undefined : handleLongPressRegular}
                highlighted={cell.changed}
                dimmed={cell.cut}
              />
            ))}
          </View>
        )}

        {specialCells.length > 0 && (
          <View style={[styles.specialSection, cells.length > 0 && { marginTop: 16 }]}>
            <View style={styles.specialList}>
              {specialCells.map((cell) => {
                const sp = specials.find((s) => s.id === cell.id);
                const name = sp?.name ?? cell.id;
                const isOwned = cell.count >= 1;
                return (
                  <Pressable
                    key={cell.id}
                    style={[
                      styles.specialChapter,
                      {
                        paddingHorizontal: Math.round(14 * specialScale),
                        paddingVertical: Math.round(12 * specialScale),
                      },
                      isOwned && styles.specialChapterOwned,
                      cell.changed && styles.specialChapterPending,
                    ]}
                    onPress={() => onToggleSpecial(cell.id)}
                    onLongPress={() => handleLongPressSpecial(cell.id)}>
                    <Ionicons
                      name={isOwned ? 'checkmark-circle' : 'ellipse-outline'}
                      size={20}
                      color={isOwned ? STATUS_COLORS.owned : STATUS_COLORS.missing}
                    />
                    <Text style={[styles.specialChapterName, { fontSize: Math.round(14 * specialScale) }]}>
                      {name}
                    </Text>
                    {isOwned && cell.count > 1 && (
                      <View style={styles.duplicateBadge}>
                        <Text style={styles.duplicateBadgeText}>{cell.count}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </View>

      <Modal
        transparent
        animationType="fade"
        visible={quantityTarget !== null}
        onRequestClose={() => setQuantityTarget(null)}>
        <View style={styles.quantityOverlay}>
          <View style={styles.quantityPanel}>
            <Text style={styles.quantityPanelTitle}>{quantityTitle}</Text>
            <View style={styles.quantityControlRow}>
              <Pressable
                style={[styles.quantityStepBtn, quantityValue <= 0 && styles.quantityStepBtnDisabled]}
                onPress={() => setQuantityValue((v) => Math.max(0, v - 1))}
                disabled={quantityValue <= 0}>
                <Ionicons name="remove" size={24} color={quantityValue <= 0 ? '#cbd5e1' : '#4338ca'} />
              </Pressable>
              <View style={styles.quantityDisplayBox}>
                <TextInput
                  style={styles.quantityDisplayText}
                  keyboardType="number-pad"
                  value={String(quantityValue)}
                  onChangeText={(text) => {
                    const cleaned = text.replace(/[^0-9]/g, '');
                    if (cleaned === '') setQuantityValue(0);
                    else setQuantityValue(Math.max(0, Math.min(99, parseInt(cleaned, 10))));
                  }}
                  maxLength={2}
                  selectTextOnFocus
                />
              </View>
              <Pressable
                style={[styles.quantityStepBtn, quantityValue >= 99 && styles.quantityStepBtnDisabled]}
                onPress={() => setQuantityValue((v) => Math.min(99, v + 1))}
                disabled={quantityValue >= 99}>
                <Ionicons name="add" size={24} color={quantityValue >= 99 ? '#cbd5e1' : '#4338ca'} />
              </Pressable>
            </View>
            <View style={styles.quantityActionRow}>
              <Pressable style={styles.quantityCancelBtn} onPress={() => setQuantityTarget(null)}>
                <Text style={styles.quantityCancelBtnText}>Hủy</Text>
              </Pressable>
              <Pressable style={styles.quantityConfirmBtn} onPress={handleConfirmQuantity}>
                <Text style={styles.quantityConfirmBtnText}>Xác nhận</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: FORM_GRID_GAP,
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
  quantityOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  quantityPanel: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
  },
  quantityPanelTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
    marginBottom: 12,
  },
  quantityControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 12,
  },
  quantityStepBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  quantityStepBtnDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
  },
  quantityDisplayBox: {
    width: 90,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityDisplayText: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
    width: '100%',
    paddingVertical: 0,
  },
  quantityActionRow: {
    flexDirection: 'row',
    gap: 12,
  },
  quantityCancelBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityCancelBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#64748b',
  },
  quantityConfirmBtn: {
    flex: 1,
    backgroundColor: '#6366f1',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityConfirmBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#fff',
  },
});
