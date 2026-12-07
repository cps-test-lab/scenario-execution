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

// Interface of the scenario_execution_control node, see scenario_execution_interfaces.

export const DEFAULT_CONTROL_NAMESPACE = "/scenario_execution_control";

export type ControlNames = {
  availableScenariosTopic: string;
  statusTopic: string;
  executeService: string;
  stopService: string;
};

export function controlNames(namespace: string): ControlNames {
  const prefix = namespace.replace(/\/+$/, "");
  return {
    availableScenariosTopic: `${prefix}/available_scenarios`,
    statusTopic: `${prefix}/status`,
    executeService: `${prefix}/execute_scenario`,
    stopService: `${prefix}/stop_scenario`,
  };
}

/** Values of scenario_execution_interfaces/msg/ScenarioExecutionStatus.status */
export enum ExecutionStatus {
  STOPPED = 0,
  STARTING = 1,
  RUNNING = 2,
  SHUTTINGDOWN = 3,
  ERROR = 4,
}

export const EXECUTION_STATUS_LABELS: Record<ExecutionStatus, string> = {
  [ExecutionStatus.STOPPED]: "stopped",
  [ExecutionStatus.STARTING]: "starting",
  [ExecutionStatus.RUNNING]: "running",
  [ExecutionStatus.SHUTTINGDOWN]: "shutting down",
  [ExecutionStatus.ERROR]: "error",
};

export type Scenario = { name: string; scenario_file: string };

/** Scenarios from a scenario_execution_interfaces/msg/ScenarioList, sorted by name. */
export function parseScenarioList(message: unknown): Scenario[] {
  const raw = (message as { scenarios?: ArrayLike<Partial<Scenario>> } | undefined)?.scenarios;
  if (raw == undefined) {
    return [];
  }
  return Array.from(raw)
    .filter((entry) => typeof entry.scenario_file === "string" && entry.scenario_file !== "")
    .map((entry) => ({ name: entry.name ?? "", scenario_file: entry.scenario_file ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export function parseExecutionStatus(message: unknown): ExecutionStatus | undefined {
  const value = (message as { status?: number } | undefined)?.status;
  return value != undefined && value in EXECUTION_STATUS_LABELS ? (value as ExecutionStatus) : undefined;
}

/** While a scenario is starting, running or shutting down, the panel offers stop instead of start. */
export function isBusy(status: ExecutionStatus | undefined): boolean {
  return (
    status === ExecutionStatus.STARTING ||
    status === ExecutionStatus.RUNNING ||
    status === ExecutionStatus.SHUTTINGDOWN
  );
}

/** Request of scenario_execution_interfaces/srv/ExecuteScenario. */
export function executeRequest(scenario: Scenario): { scenario: Scenario } {
  return { scenario: { name: scenario.name, scenario_file: scenario.scenario_file } };
}

/**
 * The control node answers result=false when the scenario file does not exist on its machine. Any
 * other answer counts as accepted; the status topic reports what happens next.
 */
export function executeAccepted(response: unknown): boolean {
  return (response as { result?: boolean } | undefined)?.result !== false;
}
