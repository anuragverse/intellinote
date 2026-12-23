'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { uuidv4 } from 'lib0/random';
import { NodeViewWrapper } from '@tiptap/react';
import { ArrowUpRight, Circle, Eraser, Highlighter, Pencil, Redo2, Slash, Square, Trash2, Undo2 } from 'lucide-react';
import { COLORS, extend, MAX_HEIGHT, MIN_HEIGHT, pathOf, shade, SIZES, strokesOf, undoFor, WIDTH } from '@/lib/drawing';

const TOOLS = [
  ['pencil', 'Pencil', Pencil],
  ['marker', 'Marker', Highlighter],
  ['eraser', 'Eraser', Eraser],
  ['line', 'Line', Slash],
  ['arrow', 'Arrow', ArrowUpRight],
  ['rectangle', 'Rectangle', Square],
  ['ellipse', 'Ellipse', Circle],
];
const LIVE_MS = 60;
const clampHeight = (height) => Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)));

export function DrawingView({ node, editor, extension, updateAttributes, deleteNode }) {
  const { provider } = extension.options;
  const { drawingId } = node.attrs;
  const [tool, setTool] = useState('pencil');
  const [color, setColor] = useState(COLORS[0][1]);
  const [size, setSize] = useState(SIZES[1][1]);
  const [draft, setDraft] = useState(null);
  const [resizing, setResizing] = useState(null);
  const [touchReady, setTouchReady] = useState(false);
  const frame = useRef();
  const [, redraw] = useReducer((count) => count + 1, 0);
  const canvas = useRef();
  const current = useRef(null);
  const lastSent = useRef(0);
  const origin = useRef({}).current;
  const strokes = useMemo(() => strokesOf(provider.doc, drawingId), [provider, drawingId]);
  const [undo, setUndo] = useState(null);
  const height = resizing ?? node.attrs.height;
  const { isEditable } = editor;

  useEffect(() => {
    const manager = undoFor(strokes, origin);
    setUndo(manager);
    strokes.observe(redraw);
    manager.on('stack-item-added', redraw);
    manager.on('stack-item-popped', redraw);
    provider.awareness.on('change', redraw);
    editor.on('update', redraw);
    return () => {
      strokes.unobserve(redraw);
      provider.awareness.off('change', redraw);
      editor.off('update', redraw);
      manager.destroy();
    };
  }, [strokes, origin, provider, editor]);

  // On touch screens a drawing is woken with a tap, so scrolling past it leaves no strokes.
  useEffect(() => {
    if (!touchReady) return;
    const sleep = (event) => frame.current?.contains(event.target) || setTouchReady(false);
    document.addEventListener('pointerdown', sleep);
    return () => document.removeEventListener('pointerdown', sleep);
  }, [touchReady]);

  const share = useCallback(
    (stroke) => provider.awareness.setLocalStateField('drawing', stroke && { drawingId, stroke }),
    [provider, drawingId],
  );
  useEffect(() => () => {
    if (current.current) share(null);
  }, [share]);

  function pointAt(event) {
    const box = canvas.current.getBoundingClientRect();
    const scale = WIDTH / box.width;
    return [Math.round((event.clientX - box.left) * scale), Math.round((event.clientY - box.top) * scale)];
  }

  function eraseAt(event) {
    const id = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-stroke]')?.dataset.stroke;
    if (!id || !canvas.current.contains(document.elementFromPoint(event.clientX, event.clientY))) return;
    const index = strokes.toArray().findIndex((stroke) => stroke.id === id);
    if (index !== -1) provider.doc.transact(() => strokes.delete(index), origin);
  }

  function show(stroke) {
    current.current = stroke;
    setDraft(stroke);
  }

  function start(event) {
    if (!isEditable || event.button !== 0 || current.current) return;
    if (event.pointerType === 'touch' && !touchReady) return;
    event.preventDefault();
    canvas.current.focus({ preventScroll: true });
    canvas.current.setPointerCapture(event.pointerId);
    if (tool === 'eraser') {
      current.current = { erasing: true };
      return eraseAt(event);
    }
    const [x, y] = pointAt(event);
    const points = ['pencil', 'marker'].includes(tool) ? [x, y] : [x, y, x, y];
    show({ id: uuidv4(), tool, color, size: tool === 'marker' ? size * 4 : size, points });
  }

  function move(event) {
    if (!current.current) return;
    if (current.current.erasing) return eraseAt(event);
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    show((events.length ? events : [event]).reduce((stroke, step) => extend(stroke, pointAt(step)), current.current));
    if (Date.now() - lastSent.current > LIVE_MS) {
      lastSent.current = Date.now();
      share(current.current);
    }
  }

  function finish(event) {
    const stroke = current.current;
    if (!stroke) return;
    current.current = null;
    setDraft(null);
    if (stroke.erasing) return;
    share(null);
    const [x1, y1, x2, y2] = stroke.points;
    const isEmptyShape = !['pencil', 'marker'].includes(stroke.tool) && x1 === x2 && y1 === y2;
    if (event.type === 'pointerup' && !isEmptyShape) provider.doc.transact(() => strokes.push([stroke]), origin);
  }

  function onKeyDown(event) {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || !['z', 'y'].includes(key)) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) undo?.redo();
    else undo?.undo();
  }

  function resize(event) {
    event.preventDefault();
    const handle = event.currentTarget;
    const from = event.clientY;
    const scale = WIDTH / canvas.current.getBoundingClientRect().width;
    let next = height;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = (step) => {
      next = clampHeight(height + (step.clientY - from) * scale);
      setResizing(next);
    };
    handle.onpointerup = handle.onpointercancel = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      setResizing(null);
      updateAttributes({ height: next });
    };
  }

  const others = [...provider.awareness.getStates()]
    .filter(([id, state]) => id !== provider.doc.clientID && state.drawing?.drawingId === drawingId)
    .map(([, state]) => state.drawing.stroke)
    .filter((stroke) => Array.isArray(stroke?.points));
  const all = [...strokes.toArray(), ...others, ...(draft ? [draft] : [])];

  const toggle = (label, isOn, onClick, content, extra) => (
    <button key={label} type="button" className="icon-button" aria-label={label} title={label} aria-pressed={isOn} onClick={onClick} {...extra}>
      {content}
    </button>
  );

  return (
    <NodeViewWrapper ref={frame} className={`drawing ${touchReady ? 'awake' : ''}`} contentEditable={false} onKeyDown={onKeyDown}>
      {isEditable && (
        <div className="drawing-tools" role="toolbar" aria-label="Drawing tools">
          {TOOLS.map(([name, label, Icon]) => toggle(label, tool === name, () => setTool(name), <Icon size={16} />))}
          <span className="gap" />
          {COLORS.map(([label, value]) =>
            toggle(label, color === value, () => setColor(value), <span className="swatch" style={{ background: shade(value) }} />, { className: 'icon-button swatch-button' }),
          )}
          <span className="gap" />
          {SIZES.map(([label, value]) =>
            toggle(label, size === value, () => setSize(value), <span className="dot" style={{ width: value + 3, height: value + 3 }} />),
          )}
          <span className="gap" />
          <button type="button" className="icon-button" aria-label="Undo stroke" title="Undo stroke" disabled={!undo?.undoStack.length} onClick={() => undo.undo()}>
            <Undo2 size={16} />
          </button>
          <button type="button" className="icon-button" aria-label="Redo stroke" title="Redo stroke" disabled={!undo?.redoStack.length} onClick={() => undo.redo()}>
            <Redo2 size={16} />
          </button>
          <button type="button" className="icon-button danger" aria-label="Remove drawing" title="Remove drawing" onClick={deleteNode}>
            <Trash2 size={16} />
          </button>
        </div>
      )}
      <svg
        ref={canvas}
        className={isEditable ? `canvas ${tool === 'eraser' ? 'erasing' : ''}` : 'canvas read-only'}
        viewBox={`0 0 ${WIDTH} ${height}`}
        role="img"
        aria-label={all.length ? 'Drawing' : 'Empty drawing'}
        tabIndex={isEditable ? 0 : undefined}
        onClick={() => isEditable && setTouchReady(true)}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        {all.map((stroke) => (
          <g key={stroke.id} data-stroke={stroke.id} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={pathOf(stroke)} style={{ stroke: shade(stroke.color) }} strokeWidth={stroke.size} opacity={stroke.tool === 'marker' ? 0.35 : 1} />
            {tool === 'eraser' && <path d={pathOf(stroke)} stroke="transparent" strokeWidth={stroke.size + 14} pointerEvents="stroke" />}
          </g>
        ))}
        {isEditable && !all.length && (
          <text x={WIDTH / 2} y={height / 2} textAnchor="middle" className="canvas-hint">
            <tspan className="with-mouse">Draw here</tspan>
            <tspan className="with-touch">{touchReady ? 'Draw here' : 'Tap to draw'}</tspan>
          </text>
        )}
      </svg>
      {isEditable && (
        <div
          className="drawing-resize"
          role="slider"
          tabIndex={0}
          aria-label="Drawing height"
          aria-valuemin={MIN_HEIGHT}
          aria-valuemax={MAX_HEIGHT}
          aria-valuenow={height}
          title="Drag to change the height"
          onPointerDown={resize}
          onKeyDown={(event) => {
            const step = { ArrowDown: 20, ArrowUp: -20 }[event.key];
            if (!step) return;
            event.preventDefault();
            updateAttributes({ height: clampHeight(height + step) });
          }}
        />
      )}
    </NodeViewWrapper>
  );
}
