"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import type {
  KnowledgeGraphData,
  KnowledgeGraphNode,
} from "@/server/modules/posts/graph";

interface LayoutNode extends KnowledgeGraphNode {
  x: number;
  y: number;
  r: number;
}

function nodeColor(node: KnowledgeGraphNode, isCenter: boolean): string {
  if (isCenter) return "var(--vermilion)";
  if (node.maturity === "seedling") return "var(--seedling)";
  if (node.maturity === "budding") return "var(--budding)";
  if (node.maturity === "evergreen") return "var(--evergreen)";
  return "var(--ink)";
}

/**
 * Pure deterministic force-directed layout (zero runtime dependencies).
 */
function computeLayout(
  data: KnowledgeGraphData,
  width: number,
  height: number,
): LayoutNode[] {
  const n = data.nodes.length;
  if (n === 0) return [];

  const cx = width / 2;
  const cy = height / 2;
  const baseRadius = Math.min(width, height) * 0.34;

  const nodes: Array<LayoutNode & { vx: number; vy: number }> = data.nodes.map(
    (item, idx) => {
      const isCenter = data.centerId === item.id;
      const angle = (idx / Math.max(1, n)) * Math.PI * 2;
      const ring = isCenter ? 0 : baseRadius * (0.62 + ((idx * 37) % 10) * 0.045);
      return {
        ...item,
        x: cx + Math.cos(angle) * ring,
        y: cy + Math.sin(angle) * ring,
        r: isCenter ? 9 : Math.min(9.5, 4.8 + Math.sqrt(item.degree) * 1.4),
        vx: 0,
        vy: 0,
      };
    },
  );

  const indexMap = new Map(nodes.map((node, i) => [node.id, i]));
  const iterations = n > 60 ? 55 : 85;
  const repulsion = n > 50 ? 2200 : 3200;
  const springLen = n > 50 ? 64 : 84;
  const springK = 0.032;
  const gravity = 0.018;

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < n; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 16;
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        dx = (dx / dist) * force;
        dy = (dy / dist) * force;
        a.vx -= dx;
        a.vy -= dy;
        b.vx += dx;
        b.vy += dy;
      }
    }

    for (const edge of data.edges) {
      const si = indexMap.get(edge.source);
      const ti = indexMap.get(edge.target);
      if (si === undefined || ti === undefined) continue;
      const a = nodes[si]!;
      const b = nodes[ti]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const delta = (dist - springLen) * springK;
      const fx = (dx / dist) * delta;
      const fy = (dy / dist) * delta;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    const damping = 0.82;
    const pad = 28;
    for (const node of nodes) {
      if (data.centerId === node.id) {
        node.x = cx;
        node.y = cy;
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx = (node.vx + (cx - node.x) * gravity) * damping;
      node.vy = (node.vy + (cy - node.y) * gravity) * damping;
      node.x = Math.max(pad, Math.min(width - pad, node.x + node.vx));
      node.y = Math.max(pad, Math.min(height - pad, node.y + node.vy));
    }
  }

  return nodes.map(({ vx: _vx, vy: _vy, ...rest }) => rest);
}

export function KnowledgeGraph({
  data,
  mode = "global",
}: {
  data: KnowledgeGraphData;
  mode?: "global" | "local";
}) {
  const router = useRouter();
  const width = mode === "local" ? 540 : 920;
  const height = mode === "local" ? 260 : 520;

  const baseNodes = useMemo(
    () => computeLayout(data, width, height),
    [data, width, height],
  );
  const [offsets, setOffsets] = useState<Record<number, { x: number; y: number }>>(
    {},
  );
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    id: number;
    moved: boolean;
    startClientX: number;
    startClientY: number;
  } | null>(null);

  const nodes = useMemo(
    () =>
      baseNodes.map((n) => {
        const o = offsets[n.id];
        return o ? { ...n, x: o.x, y: o.y } : n;
      }),
    [baseNodes, offsets],
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const connectedSet = useMemo(() => {
    if (hoveredId === null) return null;
    const set = new Set<number>([hoveredId]);
    for (const edge of data.edges) {
      if (edge.source === hoveredId) set.add(edge.target);
      if (edge.target === hoveredId) set.add(edge.source);
    }
    return set;
  }, [hoveredId, data.edges]);

  const toSvgCoords = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      return {
        x: Math.max(24, Math.min(width - 24, ((clientX - rect.left) / rect.width) * width)),
        y: Math.max(24, Math.min(height - 24, ((clientY - rect.top) / rect.height) * height)),
      };
    },
    [height, width],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        drag.moved = true;
      }
      const pos = toSvgCoords(e.clientX, e.clientY);
      if (!pos) return;
      setOffsets((prev) => ({ ...prev, [drag.id]: pos }));
    },
    [toSvgCoords],
  );

  const suppressClickRef = useRef(false);

  const handlePointerUp = useCallback(() => {
    if (dragRef.current?.moved) {
      suppressClickRef.current = true;
    }
    dragRef.current = null;
  }, []);

  if (nodes.length === 0) {
    return (
      <div className="empty-sheet">
        暂无关联图谱节点，在文章或笔记中使用 <code>[[slug]]</code> 即可自动编织知识脉络。
      </div>
    );
  }

  const hoveredNode = hoveredId !== null ? nodeById.get(hoveredId) ?? null : null;

  return (
    <div className={`knowledge-graph-shell is-${mode}`}>
      <div className="knowledge-graph-toolbar">
        <div className="knowledge-graph-legend" aria-label="图谱图例">
          <span className="kg-legend-item">
            <span className="kg-dot" style={{ background: "var(--ink)" }} />
            长文
          </span>
          <span className="kg-legend-item">
            <span className="kg-dot" style={{ background: "var(--seedling)" }} />
            萌芽
          </span>
          <span className="kg-legend-item">
            <span className="kg-dot" style={{ background: "var(--budding)" }} />
            成长
          </span>
          <span className="kg-legend-item">
            <span className="kg-dot" style={{ background: "var(--evergreen)" }} />
            常青
          </span>
          {data.centerId !== null ? (
            <span className="kg-legend-item">
              <span className="kg-dot" style={{ background: "var(--vermilion)" }} />
              当前
            </span>
          ) : null}
        </div>
        <span className="knowledge-graph-stat">
          {nodes.length} 节点 · {data.edges.length} 双链
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="knowledge-graph-svg"
        role="group"
        aria-label={mode === "local" ? "本文局部知识图谱" : "数字花园全局知识图谱"}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <g className="kg-edges">
          {data.edges.map((edge) => {
            const s = nodeById.get(edge.source);
            const t = nodeById.get(edge.target);
            if (!s || !t) return null;
            const active =
              connectedSet === null ||
              (edge.source === hoveredId || edge.target === hoveredId);
            return (
              <line
                key={`${edge.source}-${edge.target}`}
                x1={s.x}
                y1={s.y}
                x2={t.x}
                y2={t.y}
                className={`kg-edge${active ? "" : " is-dim"}`}
              />
            );
          })}
        </g>

        <g className="kg-nodes">
          {nodes.map((node) => {
            const isCenter = data.centerId === node.id;
            const isHovered = hoveredId === node.id;
            const isDim = connectedSet !== null && !connectedSet.has(node.id);
            const showLabel =
              mode === "local" ||
              isCenter ||
              isHovered ||
              (connectedSet !== null && connectedSet.has(node.id)) ||
              node.degree >= 2 ||
              nodes.length <= 18;
            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className={`kg-node${isDim ? " is-dim" : ""}${isHovered ? " is-hovered" : ""}`}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  suppressClickRef.current = false;
                  dragRef.current = {
                    id: node.id,
                    moved: false,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                  };
                }}
                onClick={() => {
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  if (data.centerId === node.id) return;
                  router.push(node.href);
                }}
                role="link"
                tabIndex={0}
                aria-label={`${node.title}（${node.degree} 个关联）`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (data.centerId !== node.id) router.push(node.href);
                  }
                }}
              >
                <circle
                  r={isHovered ? node.r + 2.2 : node.r}
                  fill={nodeColor(node, isCenter)}
                  className="kg-node-circle"
                />
                {showLabel ? (
                  <text
                    y={node.r + 13}
                    textAnchor="middle"
                    className={`kg-node-label${isCenter || isHovered ? " is-strong" : ""}`}
                  >
                    {node.title.length > 16
                      ? `${node.title.slice(0, 15)}…`
                      : node.title}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>

      {hoveredNode ? (
        <div className="knowledge-graph-hint">
          <span>
            <strong>{hoveredNode.title}</strong>
            {hoveredNode.locked ? " · 加密内容" : ""}
          </span>
          <span>
            {hoveredNode.degree} 条关联 · 点击跳转，拖拽调整位置
          </span>
        </div>
      ) : (
        <div className="knowledge-graph-hint">
          <span>悬停高亮关联节点，点击前往阅读，可拖拽整理位置</span>
        </div>
      )}
    </div>
  );
}
