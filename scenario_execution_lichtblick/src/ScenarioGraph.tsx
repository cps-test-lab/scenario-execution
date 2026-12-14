// Copyright (C) 2026 Florian Mirus
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions
// and limitations under the License.
//
// SPDX-License-Identifier: Apache-2.0

// SVG graph of a scenario tree with pan, zoom and collapsible subtrees. Independent of the
// Lichtblick API so that it can be rendered on its own.

import { PointerEvent, ReactElement, WheelEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DEFAULT_LAYOUT_OPTIONS, Edge, LayoutOptions, Orientation, PlacedNode, layoutTree } from "./layout";
import { BEHAVIOUR_TYPE_NAMES, ScenarioTree, Status } from "./tree";

export type ColorScheme = "light" | "dark";

type Palette = {
  background: string;
  text: string;
  muted: string;
  edge: string;
  status: Record<Status, { stroke: string; fill: string; glyph: string; label: string }>;
};

export const PALETTES: Record<ColorScheme, Palette> = {
  light: {
    background: "#ffffff",
    text: "#1f2328",
    muted: "#59636e",
    edge: "#c4c9d0",
    status: {
      [Status.INVALID]: { stroke: "#8c959f", fill: "#f6f8fa", glyph: "○", label: "not started" },
      [Status.RUNNING]: { stroke: "#1f6feb", fill: "#ddf4ff", glyph: "▶", label: "running" },
      [Status.SUCCESS]: { stroke: "#1a7f37", fill: "#dafbe1", glyph: "✓", label: "success" },
      [Status.FAILURE]: { stroke: "#cf222e", fill: "#ffebe9", glyph: "✕", label: "failure" },
    },
  },
  dark: {
    background: "#15181d",
    text: "#e6edf3",
    muted: "#9198a1",
    edge: "#3d444d",
    status: {
      [Status.INVALID]: { stroke: "#6e7681", fill: "#1c2128", glyph: "○", label: "not started" },
      [Status.RUNNING]: { stroke: "#4493f8", fill: "#0d2b4d", glyph: "▶", label: "running" },
      [Status.SUCCESS]: { stroke: "#3fb950", fill: "#12301c", glyph: "✓", label: "success" },
      [Status.FAILURE]: { stroke: "#f85149", fill: "#3d1417", glyph: "✕", label: "failure" },
    },
  },
};

type ViewBox = { x: number; y: number; width: number; height: number };

const PADDING = 24;
const MIN_ZOOM_WIDTH = 100;
const CHAR_WIDTH = 6.6;

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, Math.max(0, maxChars - 1))}…` : text;
}

function edgePath(edge: Edge, options: LayoutOptions): string {
  const { from, to } = edge;
  if (options.orientation === "left-right") {
    const x1 = from.x + options.nodeWidth;
    const y1 = from.y + options.nodeHeight / 2;
    const x2 = to.x;
    const y2 = to.y + options.nodeHeight / 2;
    const mid = (x1 + x2) / 2;
    return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
  }
  const x1 = from.x + options.nodeWidth / 2;
  const y1 = from.y + options.nodeHeight;
  const x2 = to.x + options.nodeWidth / 2;
  const y2 = to.y;
  const mid = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
}

function NodeBox(props: {
  placed: PlacedNode;
  options: LayoutOptions;
  palette: Palette;
  showMessages: boolean;
  onToggle?: (key: string) => void;
}): ReactElement {
  const { placed, options, palette, showMessages, onToggle } = props;
  const { node } = placed;
  const style = palette.status[node.status];
  const maxChars = Math.floor((options.nodeWidth - 30) / CHAR_WIDTH);
  const typeName = BEHAVIOUR_TYPE_NAMES[node.type] ?? "";
  const subtitle = [node.classLabel, typeName].find((text) => text !== "" && text !== node.name) ?? "";
  const canToggle = node.children.length > 0 && onToggle != undefined;
  const tooltip = [
    node.name,
    node.className !== "" ? `class: ${node.className}` : "",
    `status: ${style.label}`,
    node.message !== "" ? `feedback: ${node.message}` : "",
    canToggle ? (placed.collapsed ? "click to expand" : "click to collapse") : "",
  ]
    .filter((line) => line !== "")
    .join("\n");

  return (
    <g
      transform={`translate(${placed.x},${placed.y})`}
      style={{ cursor: canToggle ? "pointer" : "default" }}
      onClick={canToggle ? () => onToggle(node.key) : undefined}
      data-key={node.key}
    >
      <title>{tooltip}</title>
      <rect
        width={options.nodeWidth}
        height={options.nodeHeight}
        rx={6}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={node.status === Status.RUNNING ? 2.5 : 1.5}
        strokeDasharray={placed.collapsed ? "5 3" : undefined}
      />
      <text x={10} y={18} fontSize={12} fill={style.stroke} fontWeight={700}>
        {style.glyph}
      </text>
      <text x={24} y={18} fontSize={12} fill={palette.text} fontWeight={600}>
        {truncate(node.name, maxChars)}
      </text>
      <text x={10} y={34} fontSize={10} fill={palette.muted}>
        {truncate(subtitle, maxChars + 3)}
      </text>
      {showMessages && node.message !== "" && (
        <text x={10} y={49} fontSize={10} fill={palette.text} fontStyle="italic">
          {truncate(node.message, maxChars + 3)}
        </text>
      )}
      {placed.collapsed && (
        <g transform={`translate(${options.nodeWidth - 14},${options.nodeHeight - 10})`}>
          <rect x={-16} y={-8} width={28} height={16} rx={8} fill={style.stroke} />
          <text x={-2} y={4} fontSize={10} fill={palette.background} textAnchor="middle" fontWeight={700}>
            +{placed.hiddenCount}
          </text>
        </g>
      )}
    </g>
  );
}

export type ScenarioGraphProps = {
  tree: ScenarioTree;
  collapsed: ReadonlySet<string>;
  onToggle?: (key: string) => void;
  orientation: Orientation;
  showMessages: boolean;
  colorScheme: ColorScheme;
  /** Incremented by the caller to request fitting the whole tree into the view. */
  fitRequest?: number;
};

export function ScenarioGraph(props: ScenarioGraphProps): ReactElement {
  const { tree, collapsed, onToggle, orientation, showMessages, colorScheme, fitRequest } = props;
  const palette = PALETTES[colorScheme];
  const options = useMemo<LayoutOptions>(
    () => ({ ...DEFAULT_LAYOUT_OPTIONS, orientation }),
    [orientation],
  );
  const layout = useMemo(() => layoutTree(tree.root, collapsed, options), [tree.root, collapsed, options]);

  const fitBox = useMemo<ViewBox>(
    () => ({
      x: -PADDING,
      y: -PADDING,
      width: layout.width + 2 * PADDING,
      height: layout.height + 2 * PADDING,
    }),
    [layout.width, layout.height],
  );

  // undefined means "fit": the view follows the tree as it grows or shrinks until the user zooms.
  const [viewBox, setViewBox] = useState<ViewBox | undefined>();
  useEffect(() => {
    setViewBox(undefined);
  }, [tree.structureKey, orientation, fitRequest]);
  const box = viewBox ?? fitBox;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ clientX: number; clientY: number; box: ViewBox } | undefined>();

  /** SVG units per screen pixel for preserveAspectRatio "xMidYMid meet". */
  const unitsPerPixel = useCallback((current: ViewBox): number => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect == undefined || rect.width === 0 || rect.height === 0) {
      return 1;
    }
    return Math.max(current.width / rect.width, current.height / rect.height);
  }, []);

  const onWheel = useCallback(
    (event: WheelEvent<SVGSVGElement>) => {
      const svg = svgRef.current;
      const matrix = svg?.getScreenCTM();
      if (svg == undefined || matrix == undefined) {
        return;
      }
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const factor = Math.exp(event.deltaY * 0.0015);
      if (box.width * factor < MIN_ZOOM_WIDTH && factor < 1) {
        return;
      }
      setViewBox({
        x: point.x - (point.x - box.x) * factor,
        y: point.y - (point.y - box.y) * factor,
        width: box.width * factor,
        height: box.height * factor,
      });
    },
    [box],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0) {
        return;
      }
      dragRef.current = { clientX: event.clientX, clientY: event.clientY, box };
    },
    [box],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (drag == undefined) {
        return;
      }
      const dx = event.clientX - drag.clientX;
      const dy = event.clientY - drag.clientY;
      if (Math.abs(dx) + Math.abs(dy) < 3) {
        return; // keep clicks on nodes working
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      const scale = unitsPerPixel(drag.box);
      setViewBox({ ...drag.box, x: drag.box.x - dx * scale, y: drag.box.y - dy * scale });
    },
    [unitsPerPixel],
  );

  const endDrag = useCallback((event: PointerEvent<SVGSVGElement>) => {
    dragRef.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      width="100%"
      height="100%"
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block", userSelect: "none", touchAction: "none", fontFamily: "sans-serif" }}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {layout.edges.map((edge) => {
        const active = edge.to.node.status === Status.RUNNING;
        return (
          <path
            key={`${edge.from.node.key}->${edge.to.node.key}`}
            d={edgePath(edge, options)}
            fill="none"
            stroke={active ? palette.status[Status.RUNNING].stroke : palette.edge}
            strokeWidth={active ? 2 : 1.25}
          />
        );
      })}
      {layout.nodes.map((placed) => (
        <NodeBox
          key={placed.node.key}
          placed={placed}
          options={options}
          palette={palette}
          showMessages={showMessages}
          onToggle={onToggle}
        />
      ))}
    </svg>
  );
}

