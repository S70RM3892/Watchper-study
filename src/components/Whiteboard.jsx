import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pencil,
  Eraser,
  Highlighter,
  Undo2,
  Trash2,
  Download,
} from 'lucide-react';

const BOARD_COLORS = [
  '#f8fafc',
  '#ff8c42',
  '#fbbf24',
  '#34d399',
  '#38bdf8',
  '#fb7185',
  '#94a3b8',
];

// The server keeps at most 600 points per stroke: longer ones are sent in connected pieces
const MAX_STROKE_POINTS = 500;

const newStrokeId = () => `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

function drawStroke(ctx, stroke, width, height) {
  if (!stroke || !stroke.points || stroke.points.length < 1) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.size || 4;

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = (stroke.size || 4) * 3;
  } else if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = stroke.color || '#fbbf24';
    ctx.lineWidth = (stroke.size || 4) * 2.6;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color || '#f8fafc';
  }

  ctx.beginPath();
  const [first, ...rest] = stroke.points;
  ctx.moveTo(first.x * width, first.y * height);
  if (rest.length === 0) {
    ctx.lineTo(first.x * width + 0.1, first.y * height + 0.1);
  } else {
    for (const p of rest) {
      ctx.lineTo(p.x * width, p.y * height);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Draw in CSS pixels on a canvas that has the screen's real resolution
function drawOnCanvas(canvas, stroke) {
  const ctx = canvas.getContext('2d');
  const scale = window.devicePixelRatio || 1;
  ctx.save();
  ctx.scale(scale, scale);
  drawStroke(ctx, stroke, canvas.width / scale, canvas.height / scale);
  ctx.restore();
}

export default function Whiteboard({ socket, strokes, onLocalStroke, onToast }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef(null);
  const lastCursorEmitRef = useRef(0);

  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#ff8c42');
  const [size, setSize] = useState(4);
  const [cursors, setCursors] = useState({});

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      drawOnCanvas(canvas, s);
    }
    // Someone else's stroke must not wipe the one being drawn right now
    if (currentStrokeRef.current) drawOnCanvas(canvas, currentStrokeRef.current);
  }, [strokes]);

  useEffect(() => {
    const resize = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      const rect = wrap.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * scale));
      canvas.height = Math.max(1, Math.floor(rect.height * scale));
      redrawAll();
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [redrawAll]);

  useEffect(() => {
    if (!socket) return;
    const onCursor = (data) => {
      setCursors((prev) => ({
        ...prev,
        [data.userId]: { ...data, ts: Date.now() },
      }));
    };
    socket.on('board:cursor', onCursor);
    const cleanup = setInterval(() => {
      const now = Date.now();
      setCursors((prev) => {
        const next = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (now - v.ts < 3000) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => {
      socket.off('board:cursor', onCursor);
      clearInterval(cleanup);
    };
  }, [socket]);

  const getNormPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getNormPoint(e);
    currentStrokeRef.current = {
      id: newStrokeId(),
      tool,
      color,
      size,
      points: [pt],
    };
    drawOnCanvas(canvasRef.current, currentStrokeRef.current);
  };

  const handlePointerMove = (e) => {
    const pt = getNormPoint(e);
    const now = Date.now();
    if (now - lastCursorEmitRef.current > 60) {
      lastCursorEmitRef.current = now;
      socket.emit('board:cursor', pt);
    }

    if (!drawingRef.current || !currentStrokeRef.current) return;
    currentStrokeRef.current.points.push(pt);
    const pts = currentStrokeRef.current.points;
    drawOnCanvas(canvasRef.current, { ...currentStrokeRef.current, points: pts.slice(-2) });
    if (pts.length >= MAX_STROKE_POINTS) {
      const rest = { ...currentStrokeRef.current, id: newStrokeId(), points: [pt] };
      commitStroke();
      currentStrokeRef.current = rest;
    }
  };

  const commitStroke = () => {
    const finishedStroke = currentStrokeRef.current;
    currentStrokeRef.current = null;
    onLocalStroke?.(finishedStroke);
    socket.emit('board:stroke', finishedStroke);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    drawingRef.current = false;
    commitStroke();
  };

  const handleClear = () => {
    if (strokes.length > 0 && window.confirm('全員のボードをすべて消します。元に戻せません。')) {
      socket.emit('board:clear');
    }
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#171a21';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `watchper-board-${Date.now()}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    onToast?.('ホワイトボード画像を保存しました');
  };

  return (
    <div className="board-layout">
      <div className="board-toolbar">
        <div className="tool-group">
          <button
            type="button"
            className={`tool-btn ${tool === 'pen' ? 'active' : ''}`}
            title="ペン"
            onClick={() => setTool('pen')}
          >
            <Pencil size={17} />
          </button>
          <button
            type="button"
            className={`tool-btn ${tool === 'highlighter' ? 'active' : ''}`}
            title="蛍光ペン"
            onClick={() => setTool('highlighter')}
          >
            <Highlighter size={17} />
          </button>
          <button
            type="button"
            className={`tool-btn ${tool === 'eraser' ? 'active' : ''}`}
            title="消しゴム"
            onClick={() => setTool('eraser')}
          >
            <Eraser size={17} />
          </button>
        </div>

        <div className="tool-group">
          {BOARD_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`board-color-dot ${color === c && tool !== 'eraser' ? 'active' : ''}`}
              style={{ background: c }}
              aria-label={`色 ${c}`}
              onClick={() => {
                setColor(c);
                if (tool === 'eraser') setTool('pen');
              }}
            />
          ))}
        </div>

        <div className="tool-group">
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>太さ</span>
          <input
            type="range"
            min={2}
            max={18}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            style={{ width: 80, accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="tool-group">
          <button
            type="button"
            className="tool-btn"
            title="元に戻す"
            onClick={() => socket.emit('board:undo')}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="tool-btn"
            title="PNG保存"
            onClick={handleDownload}
          >
            <Download size={17} />
          </button>
          <button
            type="button"
            className="tool-btn"
            title="すべて消去"
            onClick={handleClear}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>

      <div ref={wrapRef} className="board-canvas-wrap">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {Object.values(cursors).map((c) => (
          <div
            key={c.userId}
            className="remote-cursor"
            style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
          >
            <div className="cursor-dot" style={{ background: c.color }} />
            <div className="cursor-name" style={{ background: c.color }}>
              {c.name}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
