type Position = Pick<MouseEvent, 'clientX' | 'clientY' | 'timeStamp'> & { pointerId?: number };
type Size = { width: number; height: number };

/** Chromium truncates click coordinates to integer CSS pixels. Keep the matching
 * pointer release's precision and scale the CSS rect to the camera's viewport. */
export function pickPixel(
  event: Position, release: Position | null, rect: Size & { left: number; top: number }, camera?: Size,
): [number, number] {
  const point = release && event.pointerId !== undefined && event.pointerId === release.pointerId
    && event.timeStamp >= release.timeStamp && event.timeStamp - release.timeStamp < 500
    && Math.floor(release.clientX) === event.clientX && Math.floor(release.clientY) === event.clientY
    ? release : event;
  return [
    (point.clientX - rect.left) * (camera && rect.width ? camera.width / rect.width : 1),
    (point.clientY - rect.top) * (camera && rect.height ? camera.height / rect.height : 1),
  ];
}
