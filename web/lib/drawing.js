import * as Y from 'yjs';

export const WIDTH = 700;
export const MIN_HEIGHT = 160;
export const MAX_HEIGHT = 1200;

export const COLORS = [
  ['Ink', '#1c2348'], ['Blue', '#2b3bcb'], ['Red', '#c2255c'], ['Green', '#2b8a3e'], ['Orange', '#d9480f'], ['Purple', '#862e9c'],
];
export const shade = (color) => (/^#[a-f\d]{6}$/i.test(color) ? `var(--draw-${color.slice(1).toLowerCase()}, ${color})` : 'currentColor');
export const SIZES = [['Thin', 2], ['Medium', 4], ['Thick', 9]];
const SHAPES = new Set(['line', 'arrow', 'rectangle', 'ellipse']);

/**
 * Each drawing is a shared list of strokes next to the text in the same Yjs document.
 * One entry per stroke means two people drawing at once never overwrite each other.
 */
export const strokesOf = (doc, drawingId) => doc.getArray(`drawing:${drawingId}`);

export const undoFor = (strokes, origin) => new Y.UndoManager(strokes, { trackedOrigins: new Set([origin]), captureTimeout: 0 });

export function extend(stroke, [x, y]) {
  const { points } = stroke;
  if (SHAPES.has(stroke.tool)) return { ...stroke, points: [points[0], points[1], x, y] };
  const near = Math.hypot(x - points.at(-2), y - points.at(-1)) < 2;
  return near ? stroke : { ...stroke, points: [...points, x, y] };
}

export function pathOf({ tool, points, size }) {
  const [x1, y1] = points;
  const [x2, y2] = points.slice(-2);
  if (tool === 'rectangle') return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`;
  if (tool === 'ellipse') {
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    const cy = (y1 + y2) / 2;
    const left = Math.min(x1, x2);
    return `M${left} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
  }
  if (tool === 'line') return `M${x1} ${y1}L${x2} ${y2}`;
  if (tool === 'arrow') {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = 8 + size * 2.5;
    const wing = (turn) => `${x2 - head * Math.cos(angle + turn)} ${y2 - head * Math.sin(angle + turn)}`;
    return `M${x1} ${y1}L${x2} ${y2}M${wing(0.5)}L${x2} ${y2}L${wing(-0.5)}`;
  }
  if (points.length === 2) return `M${x1} ${y1}l0.01 0`;
  let path = `M${x1} ${y1}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    path += `Q${points[i]} ${points[i + 1]} ${(points[i] + points[i + 2]) / 2} ${(points[i + 1] + points[i + 3]) / 2}`;
  }
  return `${path}L${x2} ${y2}`;
}
