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

/** The control node's names are absolute, so a namespace without a leading slash gets one. */
export function controlNames(namespace: string): ControlNames {
  const inner = namespace.trim().replace(/^\/+|\/+$/g, "");
  const prefix = inner === "" ? "" : `/${inner}`;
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

export type ScenarioListContent = {
  /** Scenarios sorted by name. */
  scenarios: Scenario[];
  /** Number of entries left out because they name no scenario file. */
  invalid: number;
  /** Set when the message holds no scenario list at all. */
  malformed: boolean;
};

export function parseScenarioList(message: unknown): ScenarioListContent {
  const raw = (message as { scenarios?: ArrayLike<Partial<Scenario>> } | undefined)?.scenarios;
  if (raw == undefined) {
    return { scenarios: [], invalid: 0, malformed: true };
  }
  const entries = Array.from(raw);
  const scenarios = entries
    .filter((entry) => typeof entry.scenario_file === "string" && entry.scenario_file !== "")
    .map((entry) => ({ name: entry.name ?? "", scenario_file: entry.scenario_file ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { scenarios, invalid: entries.length - scenarios.length, malformed: false };
}

/** The raw status value; values outside ExecutionStatus are kept so that they can be shown. */
export function parseExecutionStatus(message: unknown): number | undefined {
  return (message as { status?: number } | undefined)?.status;
}

export function isExecutionStatus(value: number | undefined): value is ExecutionStatus {
  return value != undefined && value in EXECUTION_STATUS_LABELS;
}

export function executionStatusLabel(value: number | undefined): string {
  if (value == undefined) {
    return "no status";
  }
  return isExecutionStatus(value) ? EXECUTION_STATUS_LABELS[value] : `unknown status ${value}`;
}

/** While a scenario is starting, running or shutting down, the panel offers stop instead of start. */
export function isBusy(status: number | undefined): boolean {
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
 * Error text for an ExecuteScenario response, or undefined if the request was accepted. The control
 * node answers result=false when the scenario file does not exist on its machine.
 */
export function executeResponseError(response: unknown, scenario: Scenario): string | undefined {
  const result = (response as { result?: unknown } | undefined)?.result;
  if (result === true) {
    return undefined;
  }
  if (result === false) {
    return `The control node did not find the scenario file ${scenario.scenario_file}.`;
  }
  return `Unexpected response of the execute service: ${JSON.stringify(response)}`;
}
