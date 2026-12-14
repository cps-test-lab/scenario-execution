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

import { layoutTree, DEFAULT_LAYOUT_OPTIONS } from "./layout";
import { NAV2_EXAMPLE, makeSnapshot } from "./testSnapshot";
import { Status, parseSnapshot, uuidToString } from "./tree";

describe("parseSnapshot", () => {
  it("rebuilds the hierarchy from child ids", () => {
    const tree = parseSnapshot(makeSnapshot(NAV2_EXAMPLE));
    expect(tree.nodeCount).toBe(10);
    expect(tree.root?.name).toBe("nav2_simulation_nav_to_pose");
    const parallel = tree.root?.children[0];
    expect(parallel?.children.map((child) => child.name)).toEqual(["test_drive", "time_out"]);
    const drive = parallel?.children[0];
    expect(drive?.children.map((child) => child.status)).toEqual([
      Status.SUCCESS,
      Status.RUNNING,
      Status.INVALID,
      Status.INVALID,
    ]);
    expect(drive?.children[1]?.message).toBe("Executing navigation.");
  });

  it("labels each behavior with its class without the module", () => {
    const tree = parseSnapshot(makeSnapshot(NAV2_EXAMPLE));
    const drive = tree.root?.children[0]?.children[0];
    expect(drive?.classLabel).toBe("Sequence");
    expect(drive?.children[0]?.className).toBe("scenario_execution_nav2.actions.init_nav2.InitNav2");
    expect(drive?.children[0]?.classLabel).toBe("InitNav2");
  });

  it("gives siblings with equal names distinct keys", () => {
    const tree = parseSnapshot(makeSnapshot(NAV2_EXAMPLE));
    const keys = tree.root?.children[0]?.children[0]?.children.map((child) => child.key) ?? [];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps the structure key when only the status changes", () => {
    const running = parseSnapshot(makeSnapshot(NAV2_EXAMPLE));
    const finished = parseSnapshot(makeSnapshot({ ...NAV2_EXAMPLE, status: Status.SUCCESS }));
    expect(finished.structureKey).toBe(running.structureKey);
    expect(finished.root?.status).toBe(Status.SUCCESS);
  });

  it("accepts plain number arrays as UUIDs", () => {
    expect(uuidToString({ uuid: [0, 1, 255] })).toBe("0001ff");
  });

  it("reports the scenario result from the blackboard", () => {
    const name = NAV2_EXAMPLE.name;
    expect(parseSnapshot(makeSnapshot(NAV2_EXAMPLE)).result).toBeUndefined();
    expect(parseSnapshot(makeSnapshot(NAV2_EXAMPLE, [{ key: `/${name}/end`, value: "True" }])).result).toBe(
      "success",
    );
    expect(
      parseSnapshot(
        makeSnapshot(NAV2_EXAMPLE, [
          { key: `/${name}/end`, value: "True" },
          { key: `/${name}/fail`, value: "True" },
        ]),
      ).result,
    ).toBe("failure");
    expect(parseSnapshot(makeSnapshot(NAV2_EXAMPLE, [{ key: `/${name}/fail`, value: "False" }])).result).toBeUndefined();
  });

  it("returns an empty tree for an empty or malformed message", () => {
    expect(parseSnapshot(undefined).root).toBeUndefined();
    expect(parseSnapshot({ behaviours: [] }).root).toBeUndefined();
  });

  it("reports a well-formed snapshot without problems", () => {
    expect(parseSnapshot(makeSnapshot(NAV2_EXAMPLE)).problems).toEqual([]);
  });

  it("leaves out unknown children and cycles and reports them", () => {
    const snapshot = makeSnapshot({ name: "root", children: [{ name: "a" }] });
    const behaviours = snapshot.behaviours as Array<Record<string, unknown>>;
    const rootId = behaviours[0]?.own_id;
    const unknown = { uuid: new Uint8Array(16).fill(9) };
    (behaviours[1] as Record<string, unknown>).child_ids = [rootId, unknown];
    const tree = parseSnapshot(snapshot);
    expect(tree.nodeCount).toBe(2);
    expect(tree.root?.children[0]?.children).toEqual([]);
    expect(tree.problems).toEqual([
      '"a" refers to "root" more than once in the tree.',
      '"a" refers to a child that is not in the snapshot.',
    ]);
  });

  it("reports unknown status values", () => {
    const snapshot = makeSnapshot({ name: "root" });
    (snapshot.behaviours as Array<Record<string, unknown>>)[0]!.status = 0;
    const tree = parseSnapshot(snapshot);
    expect(tree.root?.status).toBe(Status.INVALID);
    expect(tree.problems).toEqual(['"root" has unknown status 0, shown as not started.']);
  });

  it("reports several roots and behaviors it cannot reach", () => {
    const first = makeSnapshot({ name: "first", children: [{ name: "a" }] });
    const second = makeSnapshot({ name: "second" });
    const behaviours = [
      ...(first.behaviours as Array<Record<string, unknown>>),
      { ...(second.behaviours as Array<Record<string, unknown>>)[0], own_id: { uuid: new Uint8Array(16).fill(7) } },
    ];
    const tree = parseSnapshot({ behaviours });
    expect(tree.root?.name).toBe("first");
    expect(tree.problems).toEqual(['2 behaviors without parent; showing "first".']);
  });

  it("reports a snapshot without root", () => {
    const snapshot = makeSnapshot({ name: "root", children: [{ name: "a" }] });
    const behaviours = snapshot.behaviours as Array<Record<string, unknown>>;
    behaviours[0]!.parent_id = behaviours[1]!.own_id;
    const tree = parseSnapshot(snapshot);
    expect(tree.root).toBeUndefined();
    expect(tree.problems).toEqual(["No root among 2 behaviors: every parent id refers to a behavior."]);
  });
});

describe("layoutTree", () => {
  const tree = parseSnapshot(makeSnapshot(NAV2_EXAMPLE));

  it("places children below their parent and centres the parent over them", () => {
    const layout = layoutTree(tree.root, new Set());
    expect(layout.nodes).toHaveLength(10);
    expect(layout.edges).toHaveLength(9);
    for (const edge of layout.edges) {
      expect(edge.to.y).toBeGreaterThan(edge.from.y);
    }
    const parallel = layout.nodes.find((placed) => placed.node.name === "Parallel");
    const children = layout.edges.filter((edge) => edge.from === parallel).map((edge) => edge.to);
    const first = children[0]!;
    const last = children[children.length - 1]!;
    expect(parallel!.x).toBeCloseTo((first.x + last.x) / 2);
  });

  it("does not overlap nodes on the same level", () => {
    const layout = layoutTree(tree.root, new Set());
    const byDepth = new Map<number, number[]>();
    for (const placed of layout.nodes) {
      byDepth.set(placed.depth, [...(byDepth.get(placed.depth) ?? []), placed.x]);
    }
    for (const xs of byDepth.values()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) {
        expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(DEFAULT_LAYOUT_OPTIONS.nodeWidth);
      }
    }
    expect(Math.max(...layout.nodes.map((placed) => placed.x + DEFAULT_LAYOUT_OPTIONS.nodeWidth))).toBeLessThanOrEqual(
      layout.width,
    );
  });

  it("hides collapsed subtrees and counts what they hide", () => {
    const testDrive = tree.root!.children[0]!.children[0]!;
    const layout = layoutTree(tree.root, new Set([testDrive.key]));
    expect(layout.nodes).toHaveLength(6);
    const placed = layout.nodes.find((entry) => entry.node.key === testDrive.key);
    expect(placed?.collapsed).toBe(true);
    expect(placed?.hiddenCount).toBe(4);
  });

  it("grows to the right in left-right orientation", () => {
    const layout = layoutTree(tree.root, new Set(), { ...DEFAULT_LAYOUT_OPTIONS, orientation: "left-right" });
    for (const edge of layout.edges) {
      expect(edge.to.x).toBeGreaterThan(edge.from.x);
    }
    expect(layout.width).toBeGreaterThan(layout.height / 4);
  });
});
