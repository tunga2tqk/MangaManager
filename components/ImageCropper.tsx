import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const CROP_MARGIN = 24;
const MAX_OUTPUT_SIZE = 1024;
const JPEG_QUALITY = 0.85;
const ACCENT = '#6366f1';

interface ImageCropperProps {
  visible: boolean;
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  /** Tỉ lệ ô cắt (width/height). 1 = vuông. */
  aspect?: number;
  onCancel: () => void;
  onConfirm: (resultUri: string) => void;
}

/**
 * Kẹp tịnh tiến sao cho ô cắt (cropW x cropH) luôn nằm trong ảnh.
 * `base` là kích thước ảnh ở scale = 1, `s` là scale hiện tại.
 */
function clampTranslate(value: number, base: number, crop: number, s: number): number {
  'worklet';
  const max = Math.max(0, (base * s - crop) / 2);
  return Math.min(Math.max(value, -max), max);
}

export default function ImageCropper({
  visible,
  imageUri,
  imageWidth,
  imageHeight,
  aspect = 1,
  onCancel,
  onConfirm,
}: ImageCropperProps) {
  const insets = useSafeAreaInsets();
  const [layoutW, setLayoutW] = useState(0);
  const [layoutH, setLayoutH] = useState(0);
  const [processing, setProcessing] = useState(false);

  // Trạng thái biến đổi ảnh (chạy trên UI thread qua reanimated).
  const scale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  const pinchStartScale = useSharedValue(1);
  const pinchStartX = useSharedValue(0);
  const pinchStartY = useSharedValue(0);

  // Kích thước hình học dùng để kẹp (cập nhật khi layout/ảnh thay đổi).
  const baseW = useSharedValue(0);
  const baseH = useSharedValue(0);
  const cropW = useSharedValue(0);
  const cropH = useSharedValue(0);

  const geometry = useMemo(() => {
    if (layoutW <= 0 || layoutH <= 0 || imageWidth <= 0 || imageHeight <= 0) {
      return null;
    }
    const a = aspect > 0 ? aspect : 1;
    const maxCropW = Math.max(0, layoutW - CROP_MARGIN * 2);
    const maxCropH = Math.max(0, layoutH - CROP_MARGIN * 2);
    const cw = Math.min(maxCropW, maxCropH * a);
    const ch = cw / a;

    const imageAspect = imageWidth / imageHeight;
    let bw: number;
    let bh: number;
    if (imageAspect >= a) {
      // Ảnh rộng hơn ô cắt -> phủ kín theo chiều cao.
      bh = ch;
      bw = ch * imageAspect;
    } else {
      // Ảnh cao hơn ô cắt -> phủ kín theo chiều rộng.
      bw = cw;
      bh = cw / imageAspect;
    }

    const cropLeft = (layoutW - cw) / 2;
    const cropTop = (layoutH - ch) / 2;
    return { cw, ch, bw, bh, cropLeft, cropTop };
  }, [layoutW, layoutH, imageWidth, imageHeight, aspect]);

  // Đồng bộ kích thước vào shared value và reset biến đổi khi ảnh/kích thước thay đổi.
  useEffect(() => {
    if (!geometry) return;
    baseW.value = geometry.bw;
    baseH.value = geometry.bh;
    cropW.value = geometry.cw;
    cropH.value = geometry.ch;
    scale.value = MIN_SCALE;
    translateX.value = 0;
    translateY.value = 0;
  }, [geometry, baseW, baseH, cropW, cropH, scale, translateX, translateY]);

  // Reset về vị trí mặc định mỗi lần mở (cùng ảnh vẫn đảm bảo sạch).
  useEffect(() => {
    if (visible) {
      scale.value = MIN_SCALE;
      translateX.value = 0;
      translateY.value = 0;
    }
  }, [visible, scale, translateX, translateY]);

  const pan = usePanGesture({
    maxPointers: 1,
    onBegin: () => {
      'worklet';
      panStartX.value = translateX.value;
      panStartY.value = translateY.value;
    },
    onUpdate: (e) => {
      'worklet';
      translateX.value = clampTranslate(panStartX.value + e.translationX, baseW.value, cropW.value, scale.value);
      translateY.value = clampTranslate(panStartY.value + e.translationY, baseH.value, cropH.value, scale.value);
    },
  });

  const pinch = usePinchGesture({
    onBegin: () => {
      'worklet';
      pinchStartScale.value = scale.value;
      pinchStartX.value = translateX.value;
      pinchStartY.value = translateY.value;
    },
    onUpdate: (e) => {
      'worklet';
      const next = Math.min(Math.max(pinchStartScale.value * e.scale, MIN_SCALE), MAX_SCALE);
      const ratio = next / pinchStartScale.value;
      // Zoom quanh tâm ô cắt rồi kẹp lại tịnh tiến.
      scale.value = next;
      translateX.value = clampTranslate(pinchStartX.value * ratio, baseW.value, cropW.value, next);
      translateY.value = clampTranslate(pinchStartY.value * ratio, baseH.value, cropH.value, next);
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      'worklet';
      scale.value = withTiming(MIN_SCALE, { duration: 200 });
      translateX.value = withTiming(0, { duration: 200 });
      translateY.value = withTiming(0, { duration: 200 });
    },
  });

  const composedGesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setLayoutW(width);
    setLayoutH(height);
  }, []);

  const handleConfirm = async () => {
    if (processing || !geometry) return;
    setProcessing(true);
    try {
      const s = scale.value;
      const tx = translateX.value;
      const ty = translateY.value;
      const { bw, bh, cw, ch } = geometry;

      // Tâm ô cắt trong hệ tọa độ ảnh (scale cơ bản = cover).
      const scaleToOriginalX = imageWidth / bw;
      const scaleToOriginalY = imageHeight / bh;
      const cx = bw / 2 - tx / s;
      const cy = bh / 2 - ty / s;
      const cropBaseW = cw / s;
      const cropBaseH = ch / s;

      // Tọa độ trong ảnh gốc (đã chuẩn hóa hướng EXIF theo width/height của picker).
      let originX = Math.round((cx - cropBaseW / 2) * scaleToOriginalX);
      let originY = Math.round((cy - cropBaseH / 2) * scaleToOriginalY);
      let cropWidth = Math.round(cropBaseW * scaleToOriginalX);
      let cropHeight = Math.round(cropBaseH * scaleToOriginalY);

      originX = Math.max(0, Math.min(imageWidth - 1, originX));
      originY = Math.max(0, Math.min(imageHeight - 1, originY));
      cropWidth = Math.max(1, Math.min(imageWidth - originX, cropWidth));
      cropHeight = Math.max(1, Math.min(imageHeight - originY, cropHeight));

      const context = ImageManipulator.manipulate(imageUri);
      context.crop({ originX, originY, width: cropWidth, height: cropHeight });
      if (cropWidth > MAX_OUTPUT_SIZE || cropHeight > MAX_OUTPUT_SIZE) {
        if (cropWidth >= cropHeight) {
          context.resize({ width: MAX_OUTPUT_SIZE });
        } else {
          context.resize({ height: MAX_OUTPUT_SIZE });
        }
      }

      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
      onConfirm(saved.uri);
    } catch (error) {
      console.error('ImageCropper: crop failed', error);
      Alert.alert('Không thể cắt ảnh', 'Đã có lỗi xảy ra khi xử lý ảnh. Vui lòng thử lại.');
    } finally {
      setProcessing(false);
    }
  };
  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={onCancel}>
      <GestureHandlerRootView style={styles.root}>
        <View style={styles.container}>
          <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
            <Text style={styles.title}>Cắt ảnh bìa</Text>
          </View>

          <GestureDetector gesture={composedGesture}>
            <View style={styles.manipulationArea} onLayout={onLayout} collapsable={false}>
              {geometry ? (
                <>
                  <Animated.View
                    style={[
                      styles.imageContainer,
                      {
                        left: geometry.cropLeft + (geometry.cw - geometry.bw) / 2,
                        top: geometry.cropTop + (geometry.ch - geometry.bh) / 2,
                        width: geometry.bw,
                        height: geometry.bh,
                      },
                      animatedStyle,
                    ]}
                    pointerEvents="none">
                    <Image
                      source={{ uri: imageUri }}
                      style={styles.image}
                      resizeMode="cover"
                    />
                  </Animated.View>

                  <View
                    pointerEvents="none"
                    style={[
                      styles.shade,
                      { left: 0, top: 0, width: layoutW, height: geometry.cropTop },
                    ]}
                  />
                  <View
                    pointerEvents="none"
                    style={[
                      styles.shade,
                      {
                        left: 0,
                        top: geometry.cropTop + geometry.ch,
                        width: layoutW,
                        height: layoutH - geometry.cropTop - geometry.ch,
                      },
                    ]}
                  />
                  <View
                    pointerEvents="none"
                    style={[
                      styles.shade,
                      { left: 0, top: geometry.cropTop, width: geometry.cropLeft, height: geometry.ch },
                    ]}
                  />
                  <View
                    pointerEvents="none"
                    style={[
                      styles.shade,
                      {
                        left: geometry.cropLeft + geometry.cw,
                        top: geometry.cropTop,
                        width: layoutW - geometry.cropLeft - geometry.cw,
                        height: geometry.ch,
                      },
                    ]}
                  />

                  <View
                    pointerEvents="none"
                    style={[
                      styles.cropBox,
                      {
                        left: geometry.cropLeft,
                        top: geometry.cropTop,
                        width: geometry.cw,
                        height: geometry.ch,
                      },
                    ]}>
                    <View style={[styles.gridLineVertical, { left: geometry.cw / 3 - 0.5 }]} />
                    <View style={[styles.gridLineVertical, { left: (geometry.cw * 2) / 3 - 0.5 }]} />
                    <View style={[styles.gridLineHorizontal, { top: geometry.ch / 3 - 0.5 }]} />
                    <View style={[styles.gridLineHorizontal, { top: (geometry.ch * 2) / 3 - 0.5 }]} />
                    <View style={[styles.corner, styles.cornerTopLeft]} />
                    <View style={[styles.corner, styles.cornerTopRight]} />
                    <View style={[styles.corner, styles.cornerBottomLeft]} />
                    <View style={[styles.corner, styles.cornerBottomRight]} />
                  </View>
                </>
              ) : (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator color="#fff" />
                </View>
              )}
            </View>
          </GestureDetector>

          <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 8 }]}>
            <Pressable
              style={styles.cancelButton}
              onPress={onCancel}
              disabled={processing}
              accessibilityRole="button">
              <Text style={styles.cancelText}>Hủy</Text>
            </Pressable>
            <Pressable
              style={[styles.confirmButton, processing && styles.buttonDisabled]}
              onPress={handleConfirm}
              disabled={processing}
              accessibilityRole="button">
              {processing ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.confirmText}>Xong</Text>
              )}
            </Pressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#0b0f19',
  },
  header: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  title: {
    color: '#e2e8f0',
    fontSize: 16,
    fontWeight: '600',
  },
  manipulationArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  imageContainer: {
    position: 'absolute',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  shade: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  gridLineVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  gridLineHorizontal: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#ffffff',
  },
  cornerTopLeft: {
    top: -1,
    left: -1,
    borderTopWidth: 3,
    borderLeftWidth: 3,
  },
  cornerTopRight: {
    top: -1,
    right: -1,
    borderTopWidth: 3,
    borderRightWidth: 3,
  },
  cornerBottomLeft: {
    bottom: -1,
    left: -1,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
  },
  cornerBottomRight: {
    bottom: -1,
    right: -1,
    borderBottomWidth: 3,
    borderRightWidth: 3,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  cancelButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#334155',
  },
  cancelText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  confirmButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ACCENT,
  },
  confirmText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});



