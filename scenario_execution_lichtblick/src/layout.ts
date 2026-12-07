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

// Layered layout of a tree: each subtree gets a band as wide as its leaves need, and every parent
// is centred over its first and last child.

import { TreeNode } from "./tree";

export type Orientation = "top-down" | "left-right";

export type LayoutOptions = {
  orientation: Orientation;
  nodeWidth: number;
  nodeHeight: number;
  /** Space between siblings. */
  siblingGap: number;
  /** Space between a parent and its children. */
  levelGap: number;
};

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
  orientation: "top-down",
  nodeWidth: 168,
  nodeHeight: 58,
  siblingGap: 16,
  levelGap: 40,
};

export type PlacedNode = {
  node: TreeNode;
  /** Top-left corner. */
  x: number;
  y: number;
  depth: number;
  collapsed: boolean;
  /** Number of descendants hidden by collapsing this node. */
  hiddenCount: number;
};

export type Edge = {
  from: PlacedNode;
  to: PlacedNode;
};

export type Layout = {
  nodes: PlacedNode[];
  edges: Edge[];
  width: number;
  height: number;
};

export function countDescendants(node: TreeNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

export function layoutTree(
  root: TreeNode | undefined,
  collapsed: ReadonlySet<string>,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): Layout {
  if (root == undefined) {
    return { nodes: [], edges: [], width: 0, height: 0 };
  }
  const horizontal = options.orientation === "left-right";
  // Breadth runs along siblings, depth along the parent-child direction.
  const breadthSize = horizontal ? options.nodeHeight : options.nodeWidth;
  const depthSize = horizontal ? options.nodeWidth : options.nodeHeight;

  const nodes: PlacedNode[] = [];
  const edges: Edge[] = [];
  let maxDepth = 0;

  const visibleChildren = (node: TreeNode): TreeNode[] =>
    collapsed.has(node.key) ? [] : node.children;

  const spanCache = new Map<TreeNode, number>();
  const span = (node: TreeNode): number => {
    const cached = spanCache.get(node);
    if (cached != undefined) {
      return cached;
    }
    const children = visibleChildren(node);
    const childSpan =
      children.reduce((sum, child) => sum + span(child), 0) +
      Math.max(0, children.length - 1) * options.siblingGap;
    const result = Math.max(breadthSize, childSpan);
    spanCache.set(node, result);
    return result;
  };

  const place = (node: TreeNode, start: number, depth: number): PlacedNode => {
    maxDepth = Math.max(maxDepth, depth);
    const level = depth * (depthSize + options.levelGap);
    const isCollapsed = collapsed.has(node.key) && node.children.length > 0;
    const placed: PlacedNode = {
      node,
      x: 0,
      y: 0,
      depth,
      collapsed: isCollapsed,
      hiddenCount: isCollapsed ? countDescendants(node) : 0,
    };
    nodes.push(placed);

    const children = visibleChildren(node);
    const childSpan =
      children.reduce((sum, child) => sum + span(child), 0) +
      Math.max(0, children.length - 1) * options.siblingGap;
    let cursor = start + (span(node) - childSpan) / 2;
    const childBreadths: number[] = [];
    for (const child of children) {
      const placedChild = place(child, cursor, depth + 1);
      edges.push({ from: placed, to: placedChild });
      childBreadths.push(horizontal ? placedChild.y : placedChild.x);
      cursor += span(child) + options.siblingGap;
    }

    // Centre over the first and last child rather than over the band, so that a parent with one
    // wide and one narrow subtree sits between its children.
    const first = childBreadths[0];
    const last = childBreadths[childBreadths.length - 1];
    const breadth =
      first != undefined && last != undefined ? (first + last) / 2 : start + (span(node) - breadthSize) / 2;
    placed.x = horizontal ? level : breadth;
    placed.y = horizontal ? breadth : level;
    return placed;
  };

  place(root, 0, 0);
  const totalBreadth = span(root);
  const totalDepth = (maxDepth + 1) * depthSize + maxDepth * options.levelGap;
  return {
    nodes,
    edges,
    width: horizontal ? totalDepth : totalBreadth,
    height: horizontal ? totalBreadth : totalDepth,
  };
}
