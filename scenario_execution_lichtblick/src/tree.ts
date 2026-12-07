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

// Conversion of a py_trees_ros_interfaces/msg/BehaviourTree snapshot into a plain tree.

export const SNAPSHOT_SCHEMA_NAMES = [
  "py_trees_ros_interfaces/msg/BehaviourTree",
  "py_trees_ros_interfaces/BehaviourTree",
];

export const DEFAULT_SNAPSHOT_TOPIC = "/scenario_execution/snapshots";

/** Values of py_trees_ros_interfaces/msg/Behaviour.status */
export enum Status {
  INVALID = 1,
  RUNNING = 2,
  SUCCESS = 3,
  FAILURE = 4,
}

/** Values of py_trees_ros_interfaces/msg/Behaviour.type */
export const BEHAVIOUR_TYPE_NAMES: Record<number, string> = {
  0: "",
  1: "Behaviour",
  2: "Sequence",
  3: "Selector",
  4: "Parallel",
  5: "Chooser",
  6: "Decorator",
  7: "Composite",
};

export type ScenarioResult = "success" | "failure" | undefined;

export type TreeNode = {
  /** Stable key built from the names on the path from the root, used for collapse state. */
  key: string;
  uuid: string;
  name: string;
  className: string;
  type: number;
  status: Status;
  message: string;
  isActive: boolean;
  children: TreeNode[];
};

export type ScenarioTree = {
  root: TreeNode | undefined;
  result: ScenarioResult;
  nodeCount: number;
  /** Changes only when the structure (not the status) of the tree changes. */
  structureKey: string;
};

type RawUuid = { uuid?: ArrayLike<number> } | undefined;

type RawBehaviour = {
  name?: string;
  class_name?: string;
  own_id?: RawUuid;
  parent_id?: RawUuid;
  child_ids?: ArrayLike<RawUuid>;
  type?: number;
  status?: number;
  message?: string;
  is_active?: boolean;
};

type RawKeyValue = { key?: string; value?: string };

type RawSnapshot = {
  behaviours?: ArrayLike<RawBehaviour>;
  blackboard_on_visited_path?: ArrayLike<RawKeyValue>;
};

export function uuidToString(id: RawUuid): string {
  const bytes = id?.uuid;
  if (bytes == undefined) {
    return "";
  }
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

function toArray<T>(value: ArrayLike<T> | undefined): T[] {
  return value == undefined ? [] : Array.from(value);
}

function toStatus(value: number | undefined): Status {
  switch (value) {
    case Status.RUNNING:
    case Status.SUCCESS:
    case Status.FAILURE:
      return value;
    default:
      return Status.INVALID;
  }
}

/**
 * Builds a tree from a BehaviourTree snapshot. The root is the first behaviour whose parent is not
 * part of the snapshot. Unknown child references and cycles are ignored.
 */
export function parseSnapshot(message: unknown): ScenarioTree {
  const snapshot = (message ?? {}) as RawSnapshot;
  const behaviours = toArray(snapshot.behaviours);

  const byId = new Map<string, RawBehaviour>();
  for (const behaviour of behaviours) {
    byId.set(uuidToString(behaviour.own_id), behaviour);
  }

  const rawRoot = behaviours.find((b) => !byId.has(uuidToString(b.parent_id)));
  if (rawRoot == undefined) {
    return { root: undefined, result: undefined, nodeCount: 0, structureKey: "" };
  }

  const visited = new Set<string>();
  const structure: string[] = [];

  const build = (raw: RawBehaviour, parentKey: string, index: number): TreeNode => {
    const uuid = uuidToString(raw.own_id);
    visited.add(uuid);
    const name = raw.name ?? "";
    const key = parentKey === "" ? name : `${parentKey}/${index}:${name}`;
    structure.push(key);
    const children: TreeNode[] = [];
    for (const childId of toArray(raw.child_ids)) {
      const childUuid = uuidToString(childId);
      const child = byId.get(childUuid);
      if (child != undefined && !visited.has(childUuid)) {
        children.push(build(child, key, children.length));
      }
    }
    return {
      key,
      uuid,
      name,
      className: raw.class_name ?? "",
      type: raw.type ?? 0,
      status: toStatus(raw.status),
      message: raw.message ?? "",
      isActive: raw.is_active ?? false,
      children,
    };
  };

  const root = build(rawRoot, "", 0);
  return {
    root,
    result: scenarioResult(root.name, toArray(snapshot.blackboard_on_visited_path)),
    nodeCount: visited.size,
    structureKey: structure.join("\n"),
  };
}

/**
 * The runner writes the blackboard keys /<scenario>/end and /<scenario>/fail when the scenario
 * ends, which the snapshot reports in blackboard_on_visited_path.
 */
function scenarioResult(rootName: string, blackboard: RawKeyValue[]): ScenarioResult {
  let result: ScenarioResult;
  for (const entry of blackboard) {
    if (entry.value !== "True") {
      continue;
    }
    if (entry.key === `/${rootName}/fail`) {
      return "failure";
    }
    if (entry.key === `/${rootName}/end`) {
      result = "success";
    }
  }
  return result;
}
