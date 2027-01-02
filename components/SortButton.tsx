import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { chooseSortOption, type SortDirection, type SortMode } from '@/utils/sortOps';

// Danh sách mục chọn; sau này thêm kiểu ngày thì chỉ cần thêm vào đây.
const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'abc', label: 'ABC' },
];

interface SortButtonProps {
  mode: SortMode;
  direction: SortDirection;
  onChange: (mode: SortMode, direction: SortDirection) => void;
  containerStyle?: StyleProp<ViewStyle>;
}

export default function SortButton({ mode, direction, onChange, containerStyle }: SortButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sắp xếp"
        style={[styles.button, containerStyle]}
        onPress={() => setOpen(true)}>
        <Ionicons name="swap-vertical" size={20} color="#4338ca" />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => {}}>
            {SORT_OPTIONS.map((option) => {
              const selected = option.value === mode;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[styles.item, selected && styles.itemSelected]}
                  onPress={() => {
                    const next = chooseSortOption(mode, direction, option.value);
                    onChange(next.mode, next.direction);
                    setOpen(false);
                  }}>
                  <Text style={[styles.itemText, selected && styles.itemTextSelected]}>
                    {option.label}
                  </Text>
                  {selected ? (
                    <Ionicons name={direction === 'asc' ? 'arrow-up' : 'arrow-down'} size={18} color="#4338ca" />
                  ) : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  menu: {
    width: '100%',
    maxWidth: 240,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  itemSelected: {
    backgroundColor: '#eef2ff',
  },
  itemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  itemTextSelected: {
    color: '#4338ca',
  },
});
