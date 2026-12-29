import "server-only";

export interface SvgHastNode {
  type: "element" | "text";
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: SvgHastNode[];
}

function el(
  tagName: string,
  properties: Record<string, unknown> = {},
  children: SvgHastNode[] = [],
): SvgHastNode {
  return { type: "element", tagName, properties, children };
}

function txt(value: string): SvgHastNode {
  return { type: "text", value };
}

function shortDiagramHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? 13 : 7.5;
  }
  return Math.max(44, Math.ceil(width));
}

function wrapLines(label: string, maxChars = 22): string[] {
  const clean = label.replace(/<br\s*\/?>/gi, "\n").trim();
  const rawLines = clean.split("\n");
  const out: string[] = [];
  for (const line of rawLines) {
    if (line.length <= maxChars) {
      out.push(line);
      continue;
    }
    let cur = "";
    for (const ch of line) {
      cur += ch;
      if (cur.length >= maxChars) {
        out.push(cur);
        cur = "";
      }
    }
    if (cur) out.push(cur);
  }
  return out.length > 0 ? out : [label];
}

function textNode(
  x: number,
  y: number,
  lines: string[],
  extraProps: Record<string, unknown> = {},
): SvgHastNode {
  const lineHeight = 16;
  const startY = y - ((lines.length - 1) * lineHeight) / 2;
  return el(
    "text",
    {
      x,
      y: startY,
      textAnchor: "middle",
      dominantBaseline: "central",
      fontSize: 12.5,
      fill: "currentColor",
      ...extraProps,
    },
    lines.map((line, i) =>
      el(
        "tspan",
        { x, dy: i === 0 ? 0 : lineHeight },
        [txt(line)],
      ),
    ),
  );
}

type NodeShape = "rect" | "round" | "stadium" | "diamond" | "circle";

interface FlowNode {
  id: string;
  label: string;
  shape: NodeShape;
}

interface FlowEdge {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  thick: boolean;
}

function parseNodeToken(raw: string): FlowNode | null {
  const s = raw.trim();
  if (!s) return null;

  const patterns: Array<[RegExp, NodeShape]> = [
    [/^([A-Za-z0-9_.-]+)\(\((.+?)\)\)$/, "circle"],
    [/^([A-Za-z0-9_.-]+)\(\[(.+?)\]\)$/, "stadium"],
    [/^([A-Za-z0-9_.-]+)\{(.+?)\}$/, "diamond"],
    [/^([A-Za-z0-9_.-]+)\((.+?)\)$/, "round"],
    [/^([A-Za-z0-9_.-]+)\[(.+?)\]$/, "rect"],
    [/^([A-Za-z0-9_.-]+)$/, "rect"],
  ];

  for (const [re, shape] of patterns) {
    const m = re.exec(s);
    if (m) {
      const id = m[1]!;
      const rawLabel = (m[2] ?? id).trim().replace(/^["']|["']$/g, "");
      return { id, label: rawLabel || id, shape };
    }
  }
  return null;
}

function renderFlowOrStateSvg(
  direction: "TD" | "LR",
  nodeMap: Map<string, FlowNode>,
  edges: FlowEdge[],
): SvgHastNode | null {
  const nodes = [...nodeMap.values()];
  if (nodes.length === 0) return null;

  // Assign topological ranks (BFS/Kahn with cycle guard)
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.from) || !nodeMap.has(e.to)) continue;
    outgoing.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      queue.push(n.id);
      rank.set(n.id, 0);
    }
  }
  if (queue.length === 0) {
    queue.push(nodes[0]!.id);
    rank.set(nodes[0]!.id, 0);
  }

  let head = 0;
  while (head < queue.length && head < 500) {
    const cur = queue[head++]!;
    const curRank = rank.get(cur) ?? 0;
    for (const next of outgoing.get(cur) ?? []) {
      const existingRank = rank.get(next);
      if (existingRank === undefined) {
        rank.set(next, curRank + 1);
        queue.push(next);
      } else if (existingRank < curRank + 1 && curRank + 1 < nodes.length) {
        rank.set(next, curRank + 1);
      }
    }
  }
  for (const n of nodes) {
    if (!rank.has(n.id)) rank.set(n.id, 0);
  }

  const layers = new Map<number, FlowNode[]>();
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0;
    const list = layers.get(r) ?? [];
    list.push(n);
    layers.set(r, list);
  }
  const sortedRanks = [...layers.keys()].sort((a, b) => a - b);

  // Measure each node box
  const boxMap = new Map<
    string,
    { x: number; y: number; w: number; h: number; lines: string[]; node: FlowNode }
  >();

  for (const n of nodes) {
    const lines = wrapLines(n.label, 20);
    const maxLineW = Math.max(...lines.map(estimateTextWidth));
    const w = Math.max(92, maxLineW + 28);
    const h = Math.max(40, lines.length * 18 + 20);
    boxMap.set(n.id, { x: 0, y: 0, w, h, lines, node: n });
  }

  const pad = 28;
  const gapMain = 64;
  const gapCross = 32;

  let totalW = 0;
  let totalH = 0;

  if (direction === "TD") {
    const layerWidths = sortedRanks.map((r) => {
      const list = layers.get(r)!;
      return (
        list.reduce((sum, n) => sum + boxMap.get(n.id)!.w, 0) +
        Math.max(0, list.length - 1) * gapCross
      );
    });
    const maxLayerW = Math.max(240, ...layerWidths);
    let curY = pad;
    for (let li = 0; li < sortedRanks.length; li += 1) {
      const list = layers.get(sortedRanks[li]!)!;
      const layerW = layerWidths[li]!;
      const layerH = Math.max(...list.map((n) => boxMap.get(n.id)!.h));
      let curX = pad + (maxLayerW - layerW) / 2;
      for (const n of list) {
        const b = boxMap.get(n.id)!;
        b.x = curX;
        b.y = curY + (layerH - b.h) / 2;
        curX += b.w + gapCross;
      }
      curY += layerH + gapMain;
    }
    totalW = Math.ceil(maxLayerW + pad * 2);
    totalH = Math.ceil(curY - gapMain + pad);
  } else {
    const layerHeights = sortedRanks.map((r) => {
      const list = layers.get(r)!;
      return (
        list.reduce((sum, n) => sum + boxMap.get(n.id)!.h, 0) +
        Math.max(0, list.length - 1) * gapCross
      );
    });
    const maxLayerH = Math.max(120, ...layerHeights);
    let curX = pad;
    for (let li = 0; li < sortedRanks.length; li += 1) {
      const list = layers.get(sortedRanks[li]!)!;
      const layerH = layerHeights[li]!;
      const layerW = Math.max(...list.map((n) => boxMap.get(n.id)!.w));
      let curY = pad + (maxLayerH - layerH) / 2;
      for (const n of list) {
        const b = boxMap.get(n.id)!;
        b.x = curX + (layerW - b.w) / 2;
        b.y = curY;
        curY += b.h + gapCross;
      }
      curX += layerW + gapMain;
    }
    totalW = Math.ceil(curX - gapMain + pad);
    totalH = Math.ceil(maxLayerH + pad * 2);
  }

  const markerSeed = `${direction}:${nodes.map((n) => `${n.id}=${n.label}`).join("|")}:${edges.map((e) => `${e.from}->${e.to}:${e.label ?? ""}`).join("|")}`;
  const markerId = `folio-mmd-arrow-${shortDiagramHash(markerSeed)}`;
  const children: SvgHastNode[] = [
    el("defs", {}, [
      el(
        "marker",
        {
          id: markerId,
          viewBox: "0 0 10 10",
          refX: 9,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: "auto-start-reverse",
        },
        [el("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: "currentColor" })],
      ),
    ]),
  ];

  // Draw edges
  for (const e of edges) {
    const src = boxMap.get(e.from);
    const dst = boxMap.get(e.to);
    if (!src || !dst) continue;

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let d: string;

    if (direction === "TD") {
      const downward = src.y <= dst.y;
      x1 = src.x + src.w / 2;
      y1 = downward ? src.y + src.h : src.y;
      x2 = dst.x + dst.w / 2;
      y2 = downward ? dst.y : dst.y + dst.h;
      const midY = (y1 + y2) / 2;
      d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
    } else {
      const rightward = src.x <= dst.x;
      x1 = rightward ? src.x + src.w : src.x;
      y1 = src.y + src.h / 2;
      x2 = rightward ? dst.x : dst.x + dst.w;
      y2 = dst.y + dst.h / 2;
      const midX = (x1 + x2) / 2;
      d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    }

    children.push(
      el("path", {
        d,
        fill: "none",
        stroke: "currentColor",
        strokeOpacity: 0.55,
        strokeWidth: e.thick ? 2.4 : 1.4,
        ...(e.dashed ? { strokeDasharray: "5 4" } : {}),
        markerEnd: `url(#${markerId})`,
      }),
    );

    if (e.label) {
      const lx = (x1 + x2) / 2;
      const ly = (y1 + y2) / 2;
      const lw = estimateTextWidth(e.label) + 12;
      children.push(
        el("rect", {
          x: lx - lw / 2,
          y: ly - 10,
          width: lw,
          height: 20,
          rx: 4,
          fill: "var(--paper, #f8f5ef)",
        }),
        el(
          "text",
          {
            x: lx,
            y: ly,
            textAnchor: "middle",
            dominantBaseline: "central",
            fontSize: 11,
            fill: "currentColor",
            opacity: 0.85,
          },
          [txt(e.label)],
        ),
      );
    }
  }

  // Draw nodes
  for (const b of boxMap.values()) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const shapeProps = {
      fill: "var(--paper-elevated, #ffffff)",
      stroke: "currentColor",
      strokeOpacity: 0.42,
      strokeWidth: 1.4,
    };

    if (b.node.shape === "diamond") {
      const points = `${cx},${b.y - 4} ${b.x + b.w + 8},${cy} ${cx},${b.y + b.h + 4} ${b.x - 8},${cy}`;
      children.push(el("polygon", { ...shapeProps, points }));
    } else if (b.node.shape === "circle") {
      const r = Math.max(b.w, b.h) / 2;
      children.push(el("circle", { ...shapeProps, cx, cy, r }));
    } else {
      const rx =
        b.node.shape === "stadium"
          ? b.h / 2
          : b.node.shape === "round"
            ? 10
            : 4;
      children.push(
        el("rect", { ...shapeProps, x: b.x, y: b.y, width: b.w, height: b.h, rx }),
      );
    }

    children.push(textNode(cx, cy, b.lines));
  }

  return el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${totalW} ${totalH}`,
      className: ["prose-mermaid-svg"],
      role: "img",
      "aria-label": "Mermaid 流程图",
      style: `max-width: ${totalW}px; width: 100%; height: auto;`,
    },
    children,
  );
}

function parseFlowchart(lines: string[]): SvgHastNode | null {
  const header = lines[0]!.trim();
  const dirMatch = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)/i.exec(header);
  const rawDir = (dirMatch?.[1] ?? "TD").toUpperCase();
  const direction: "TD" | "LR" = rawDir === "LR" || rawDir === "RL" ? "LR" : "TD";

  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  const registerNode = (token: string): FlowNode | null => {
    const parsed = parseNodeToken(token);
    if (!parsed) return null;
    const prev = nodeMap.get(parsed.id);
    if (!prev || (prev.label === prev.id && parsed.label !== parsed.id)) {
      nodeMap.set(parsed.id, parsed);
    }
    return nodeMap.get(parsed.id)!;
  };

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.replace(/%%.*$/, "").trim();
    if (!line || /^(?:subgraph|end|classDef|class|style|linkStyle|click)\b/i.test(line)) {
      continue;
    }

    // Match edge syntax: A -->|label| B  or  A -- label --> B  or  A -.-> B  or  A ==> B
    const edgeRe =
      /^(.+?)\s*(-->|---|-\.->|==>|--\s+([^->]+?)\s+-->|--\s+([^->]+?)\s+---)\s*(?:\|([^|]+)\|)?\s*(.+)$/;
    const m = edgeRe.exec(line);
    if (m) {
      const leftToken = m[1]!.trim();
      const arrow = m[2]!.trim();
      const label = (m[5] ?? m[3] ?? m[4] ?? "").trim().replace(/^["']|["']$/g, "");
      const rightToken = m[6]!.trim();
      const left = registerNode(leftToken);
      const right = registerNode(rightToken);
      if (left && right) {
        edges.push({
          from: left.id,
          to: right.id,
          label,
          dashed: arrow.includes("-."),
          thick: arrow.includes("=="),
        });
      }
      continue;
    }

    registerNode(line);
  }

  return renderFlowOrStateSvg(direction, nodeMap, edges);
}

function parseStateDiagram(lines: string[]): SvgHastNode | null {
  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  const ensureState = (raw: string, isStart: boolean): string => {
    const clean = raw.trim();
    if (clean === "[*]") {
      const id = isStart ? "__start__" : "__end__";
      if (!nodeMap.has(id)) {
        nodeMap.set(id, {
          id,
          label: isStart ? "开始" : "结束",
          shape: "circle",
        });
      }
      return id;
    }
    if (!nodeMap.has(clean)) {
      nodeMap.set(clean, { id: clean, label: clean, shape: "round" });
    }
    return clean;
  };

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.replace(/%%.*$/, "").trim();
    if (!line) continue;
    const m = /^(.+?)\s*-->\s*([^:]+?)(?:\s*:\s*(.+))?$/.exec(line);
    if (m) {
      const from = ensureState(m[1]!, true);
      const to = ensureState(m[2]!, false);
      edges.push({
        from,
        to,
        label: (m[3] ?? "").trim(),
        dashed: false,
        thick: false,
      });
    }
  }

  return renderFlowOrStateSvg("TD", nodeMap, edges);
}

function parseSequenceDiagram(lines: string[]): SvgHastNode | null {
  const participants: Array<{ id: string; label: string }> = [];
  const pIndex = new Map<string, number>();
  const messages: Array<{
    from: number;
    to: number;
    label: string;
    dashed: boolean;
  }> = [];

  const ensureParticipant = (id: string, label?: string): number => {
    const cleanId = id.trim();
    const existing = pIndex.get(cleanId);
    if (existing !== undefined) {
      if (label) participants[existing]!.label = label;
      return existing;
    }
    const idx = participants.length;
    participants.push({ id: cleanId, label: label || cleanId });
    pIndex.set(cleanId, idx);
    return idx;
  };

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.replace(/%%.*$/, "").trim();
    if (!line) continue;

    const pMatch = /^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (pMatch) {
      ensureParticipant(pMatch[1]!, pMatch[2]?.trim());
      continue;
    }

    const msgMatch =
      /^([A-Za-z0-9_.-]+)\s*(-->>|->>|-->|->|-x|--x)\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (msgMatch) {
      const from = ensureParticipant(msgMatch[1]!);
      const to = ensureParticipant(msgMatch[3]!);
      messages.push({
        from,
        to,
        label: msgMatch[4]!.trim(),
        dashed: msgMatch[2]!.startsWith("--"),
      });
    }
  }

  if (participants.length === 0) return null;

  const colW = 156;
  const padX = 28;
  const headY = 20;
  const headH = 36;
  const rowH = 44;
  const totalW = padX * 2 + Math.max(1, participants.length) * colW;
  const bodyBottom = headY + headH + 24 + Math.max(1, messages.length) * rowH;
  const totalH = bodyBottom + 28;
  const markerId = `folio-mmd-seq-arrow-${shortDiagramHash(lines.join("\n"))}`;

  const colCenter = (idx: number) => padX + idx * colW + colW / 2;

  const children: SvgHastNode[] = [
    el("defs", {}, [
      el(
        "marker",
        {
          id: markerId,
          viewBox: "0 0 10 10",
          refX: 9,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: "auto-start-reverse",
        },
        [el("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: "currentColor" })],
      ),
    ]),
  ];

  // Lifelines + participant headers
  participants.forEach((p, idx) => {
    const cx = colCenter(idx);
    const boxW = Math.min(colW - 18, Math.max(84, estimateTextWidth(p.label) + 24));
    children.push(
      el("line", {
        x1: cx,
        y1: headY + headH,
        x2: cx,
        y2: bodyBottom,
        stroke: "currentColor",
        strokeOpacity: 0.25,
        strokeDasharray: "4 4",
      }),
      el("rect", {
        x: cx - boxW / 2,
        y: headY,
        width: boxW,
        height: headH,
        rx: 5,
        fill: "var(--paper-elevated, #ffffff)",
        stroke: "currentColor",
        strokeOpacity: 0.42,
        strokeWidth: 1.4,
      }),
      textNode(cx, headY + headH / 2, wrapLines(p.label, 14)),
    );
  });

  // Messages
  messages.forEach((msg, idx) => {
    const y = headY + headH + 28 + idx * rowH;
    const x1 = colCenter(msg.from);
    const x2 = colCenter(msg.to);
    if (msg.from === msg.to) {
      const d = `M ${x1} ${y - 8} H ${x1 + 42} V ${y + 10} H ${x1 + 2}`;
      children.push(
        el("path", {
          d,
          fill: "none",
          stroke: "currentColor",
          strokeOpacity: 0.65,
          strokeWidth: 1.4,
          ...(msg.dashed ? { strokeDasharray: "5 4" } : {}),
          markerEnd: `url(#${markerId})`,
        }),
        el(
          "text",
          {
            x: x1 + 48,
            y,
            textAnchor: "start",
            dominantBaseline: "central",
            fontSize: 11.5,
            fill: "currentColor",
          },
          [txt(msg.label)],
        ),
      );
    } else {
      children.push(
        el("line", {
          x1,
          y1: y,
          x2,
          y2: y,
          stroke: "currentColor",
          strokeOpacity: 0.65,
          strokeWidth: 1.4,
          ...(msg.dashed ? { strokeDasharray: "5 4" } : {}),
          markerEnd: `url(#${markerId})`,
        }),
        el(
          "text",
          {
            x: (x1 + x2) / 2,
            y: y - 10,
            textAnchor: "middle",
            fontSize: 11.5,
            fill: "currentColor",
          },
          [txt(msg.label)],
        ),
      );
    }
  });

  return el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${totalW} ${totalH}`,
      className: ["prose-mermaid-svg"],
      role: "img",
      "aria-label": "Mermaid 时序图",
      style: `max-width: ${totalW}px; width: 100%; height: auto;`,
    },
    children,
  );
}

function parsePieChart(lines: string[]): SvgHastNode | null {
  let title = "";
  const slices: Array<{ label: string; value: number }> = [];

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.replace(/%%.*$/, "").trim();
    if (!line) continue;
    const tMatch = /^title\s+(.+)$/i.exec(line);
    if (tMatch) {
      title = tMatch[1]!.trim();
      continue;
    }
    const sMatch = /^"([^"]+)"\s*:\s*([0-9]+(?:\.[0-9]+)?)$/.exec(line);
    if (sMatch) {
      const val = Number.parseFloat(sMatch[2]!);
      if (Number.isFinite(val) && val > 0) {
        slices.push({ label: sMatch[1]!, value: val });
      }
    }
  }

  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (slices.length === 0 || total <= 0) return null;

  const palette = [
    "#b8432e",
    "#2f6f5e",
    "#476c9b",
    "#c28b2c",
    "#7c5a8a",
    "#64748b",
  ];
  const cx = 110;
  const cy = title ? 124 : 104;
  const r = 74;
  const totalW = 460;
  const totalH = Math.max(cy + r + 24, (title ? 52 : 28) + slices.length * 24 + 24);

  const children: SvgHastNode[] = [];
  if (title) {
    children.push(
      el(
        "text",
        {
          x: totalW / 2,
          y: 22,
          textAnchor: "middle",
          fontSize: 14,
          fontWeight: 600,
          fill: "currentColor",
        },
        [txt(title)],
      ),
    );
  }

  let angle = -Math.PI / 2;
  slices.forEach((s, idx) => {
    const frac = s.value / total;
    const sweep = frac * Math.PI * 2;
    const color = palette[idx % palette.length]!;

    if (slices.length === 1) {
      children.push(el("circle", { cx, cy, r, fill: color }));
    } else {
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const nextAngle = angle + sweep;
      const x2 = cx + r * Math.cos(nextAngle);
      const y2 = cy + r * Math.sin(nextAngle);
      const largeArc = sweep > Math.PI ? 1 : 0;
      children.push(
        el("path", {
          d: `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`,
          fill: color,
          stroke: "var(--paper, #f8f5ef)",
          strokeWidth: 1.5,
        }),
      );
      angle = nextAngle;
    }

    const ly = (title ? 56 : 34) + idx * 24;
    children.push(
      el("rect", { x: 214, y: ly - 6, width: 12, height: 12, rx: 2, fill: color }),
      el(
        "text",
        {
          x: 234,
          y: ly + 1,
          dominantBaseline: "central",
          fontSize: 12.5,
          fill: "currentColor",
        },
        [txt(`${s.label} (${Math.round(frac * 100)}%)`)],
      ),
    );
  });

  return el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${totalW} ${totalH}`,
      className: ["prose-mermaid-svg"],
      role: "img",
      "aria-label": title || "Mermaid 饼图",
      style: `max-width: ${totalW}px; width: 100%; height: auto;`,
    },
    children,
  );
}

/**
 * Renders a supported Mermaid code block into a pure, XSS-safe SVG HAST node.
 * Returns null if the diagram type is unsupported or malformed so the caller
 * can gracefully fall back to a regular code block.
 */
export function renderMermaidToSvgHast(source: string): SvgHastNode | null {
  const lines = source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"));
  if (lines.length === 0) return null;

  const first = lines[0]!.toLowerCase();
  if (first.startsWith("flowchart") || first.startsWith("graph")) {
    return parseFlowchart(lines);
  }
  if (first.startsWith("sequencediagram")) {
    return parseSequenceDiagram(lines);
  }
  if (first.startsWith("statediagram")) {
    return parseStateDiagram(lines);
  }
  if (first.startsWith("pie")) {
    return parsePieChart(lines);
  }
  return null;
}
