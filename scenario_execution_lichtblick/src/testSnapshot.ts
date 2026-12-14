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

// Builds BehaviourTree snapshot messages, decoded the way Lichtblick delivers them, for tests.

import { Status } from "./tree";

export type SpecNode = {
  name: string;
  className?: string;
  type?: number;
  status?: Status;
  message?: string;
  children?: SpecNode[];
};

export function makeSnapshot(
  root: SpecNode,
  blackboard: Array<{ key: string; value: string }> = [],
): Record<string, unknown> {
  let counter = 0;
  const behaviours: Array<Record<string, unknown>> = [];
  const zero = { uuid: new Uint8Array(16) };

  const visit = (node: SpecNode, parent: { uuid: Uint8Array }): { uuid: Uint8Array } => {
    counter += 1;
    const id = { uuid: new Uint8Array(16).fill(0) };
    id.uuid[15] = counter;
    const entry: Record<string, unknown> = {
      name: node.name,
      class_name: node.className ?? "",
      own_id: id,
      parent_id: parent,
      child_ids: [],
      type: node.type ?? 1,
      status: node.status ?? Status.INVALID,
      message: node.message ?? "",
      is_active: node.status === Status.RUNNING,
    };
    behaviours.push(entry);
    entry.child_ids = (node.children ?? []).map((child) => visit(child, id));
    return id;
  };
  visit(root, zero);
  return { behaviours, changed: true, blackboard_on_visited_path: blackboard, blackboard_activity: [] };
}

/** Shape of the example_nav2 scenario while the robot is navigating. */
export const NAV2_EXAMPLE: SpecNode = {
  name: "nav2_simulation_nav_to_pose",
  className: "py_trees.composites.Sequence",
  type: 2,
  status: Status.RUNNING,
  children: [
    {
      name: "Parallel",
      className: "py_trees.composites.Parallel",
      type: 4,
      status: Status.RUNNING,
      children: [
        {
          name: "test_drive",
          className: "py_trees.composites.Sequence",
          type: 2,
          status: Status.RUNNING,
          children: [
            { name: "InitNav2", className: "scenario_execution_nav2.actions.init_nav2.InitNav2", status: Status.SUCCESS, message: "Navigator active." },
            { name: "NavToPose", className: "scenario_execution_nav2.actions.nav_to_pose.NavToPose", status: Status.RUNNING, message: "Executing navigation." },
            { name: "NavToPose", className: "scenario_execution_nav2.actions.nav_to_pose.NavToPose" },
            { name: "emit end", className: "scenario_execution.model.model_to_py_tree.TopicPublish" },
          ],
        },
        {
          name: "time_out",
          className: "py_trees.composites.Sequence",
          type: 2,
          status: Status.RUNNING,
          children: [
            { name: "wait 240s", className: "scenario_execution.clock_behaviors.ClockTimer", status: Status.RUNNING, message: "still running" },
            { name: "emit fail", className: "scenario_execution.model.model_to_py_tree.TopicPublish" },
          ],
        },
      ],
    },
  ],
};
