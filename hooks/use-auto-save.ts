import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

interface UseAutoSaveOptions {
  delay?: number; // Debounce delay in ms
  maxWait?: number; // Thời gian chờ tối đa kể từ thay đổi chưa ghi đầu tiên (ms)
  enabled?: boolean; // Chỉ tự động lưu khi dữ liệu đã sẵn sàng
  onError?: (error: Error) => void;
  onSuccess?: () => void;
}

export function useAutoSave<T>(
  data: T,
  filePath: string,
  options: UseAutoSaveOptions = {},
) {
  const { delay = 1000, maxWait = 5000, enabled = true, onError, onSuccess } = options;
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<number | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ref giữ dữ liệu mới nhất để flush/AppState không dính closure cũ
  const dataRef = useRef(data);
  dataRef.current = data;

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // Callback giữ qua ref để effect không restart mỗi render
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  // Thời điểm thay đổi chưa ghi đầu tiên (dùng để giới hạn maxWait)
  const firstDirtyAtRef = useRef<number | null>(null);

  // Chuỗi ghi tuần tự: mỗi lần ghi chờ lần trước xong, không bao giờ ghi song song.
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());

  // Tránh setState sau khi unmount
  const mountedRef = useRef(true);

  const writeAtomic = useCallback(
    async (snapshot: T) => {
      const tmpPath = filePath + '.tmp';
      // Ghi ra file tạm trước; file tạm giữ nguyên cho tới khi move thành công
      await FileSystem.writeAsStringAsync(tmpPath, JSON.stringify(snapshot));
      try {
        await FileSystem.moveAsync({ from: tmpPath, to: filePath });
      } catch {
        // Chỉ khi move thất bại mới xóa file chính rồi move lại
        await FileSystem.deleteAsync(filePath, { idempotent: true });
        await FileSystem.moveAsync({ from: tmpPath, to: filePath });
      }
    },
    [filePath],
  );

  const persist = useCallback((): Promise<void> => {
    // Không ghi khi dữ liệu chưa sẵn sàng (tránh ghi đè bằng state rỗng/seed trước khi load xong)
    if (!enabledRef.current) return Promise.resolve();

    const run = async () => {
      if (mountedRef.current) setIsSaving(true);
      try {
        const snapshot = dataRef.current;
        await writeAtomic(snapshot);
        firstDirtyAtRef.current = null;
        if (mountedRef.current) {
          setLastSavedTime(Date.now());
        }
        onSuccessRef.current?.();
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save data:', err);
        onErrorRef.current?.(err);
      } finally {
        if (mountedRef.current) setIsSaving(false);
      }
    };

    // Xếp chuỗi để không bao giờ ghi song song: lần gọi sau chờ lần trước xong mới ghi.
    const next = writeChainRef.current.then(run, run);
    writeChainRef.current = next;
    return next;
  }, [writeAtomic]);

  const flush = useCallback((): Promise<void> => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    return persist();
  }, [persist]);

  // Theo dõi mount/unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, []);

  // Debounce: timer chỉ restart khi dữ liệu thật sự thay đổi (object data đã useMemo ở nơi gọi)
  useEffect(() => {
    if (!enabled) return;

    if (firstDirtyAtRef.current === null) {
      firstDirtyAtRef.current = Date.now();
    }

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    const waited = Date.now() - (firstDirtyAtRef.current ?? Date.now());
    const effectiveDelay = waited >= maxWait ? 0 : Math.min(delay, maxWait - waited);

    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      persist();
    }, effectiveDelay);

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [data, delay, maxWait, enabled, persist]);

  // Flush ngay khi app xuống nền / không còn hoạt động
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        flush();
      }
    });
    return () => subscription.remove();
  }, [flush]);

  return { isSaving, lastSavedTime, flush };
}

export async function loadDataFromFile<T>(filePath: string): Promise<T | null> {
  try {
    const info = await FileSystem.getInfoAsync(filePath);
    if (info.exists) {
      const text = await FileSystem.readAsStringAsync(filePath);
      return JSON.parse(text || '{}') as T;
    }
    return null;
  } catch (error) {
    console.error('Failed to load data from file:', error);
    return null;
  }
}
