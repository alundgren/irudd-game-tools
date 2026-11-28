export function captureRect(
  bounds: { left: number; top: number; right: number; bottom: number },
  zoom: number,
  contentSize: { width: number; height: number },
) {
  const { left, top, right, bottom } = bounds;
  if (
    ![left, top, right, bottom, zoom, contentSize.width, contentSize.height].every(
      Number.isFinite,
    ) ||
    zoom <= 0
  )
    return null;
  const x = Math.max(0, Math.ceil(left * zoom));
  const y = Math.max(0, Math.ceil(top * zoom));
  const width = Math.min(contentSize.width, Math.floor(right * zoom)) - x;
  const height = Math.min(contentSize.height, Math.floor(bottom * zoom)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function fitLongEdge(width: number, height: number, cap: number) {
  if (![width, height, cap].every(Number.isSafeInteger) || Math.min(width, height, cap) < 1)
    return null;
  const scale = Math.min(1, cap / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function bitmapSize(width: number, height: number, deviceScale: number) {
  return {
    width: Math.ceil(Math.fround(width * deviceScale)),
    height: Math.ceil(Math.fround(height * deviceScale)),
  };
}
