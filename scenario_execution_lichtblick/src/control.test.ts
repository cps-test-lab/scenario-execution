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

import {
  ExecutionStatus,
  controlNames,
  executeRequest,
  executeResponseError,
  executionStatusLabel,
  isBusy,
  parseExecutionStatus,
  parseScenarioList,
} from "./control";

describe("controlNames", () => {
  it("derives topics and services from the namespace", () => {
    expect(controlNames("/scenario_execution_control/")).toEqual({
      availableScenariosTopic: "/scenario_execution_control/available_scenarios",
      statusTopic: "/scenario_execution_control/status",
      executeService: "/scenario_execution_control/execute_scenario",
      stopService: "/scenario_execution_control/stop_scenario",
    });
  });

  it("makes a namespace without a leading slash absolute", () => {
    expect(controlNames("robot1/control").statusTopic).toBe("/robot1/control/status");
    expect(controlNames("//robot1/control//").statusTopic).toBe("/robot1/control/status");
    expect(controlNames(" robot1 ").statusTopic).toBe("/robot1/status");
    expect(controlNames("/").statusTopic).toBe("/status");
  });
});

describe("parseScenarioList", () => {
  it("sorts scenarios by name, ignoring case, and counts entries without a file", () => {
    const { scenarios, invalid } = parseScenarioList({
      scenarios: [
        { name: "nav_to_pose", scenario_file: "/s/nav_to_pose.osc" },
        { name: "Dock", scenario_file: "/s/Dock.osc" },
        { name: "broken", scenario_file: "" },
        { name: "explore", scenario_file: "/s/explore.osc" },
      ],
    });
    expect(scenarios.map((scenario) => scenario.name)).toEqual(["Dock", "explore", "nav_to_pose"]);
    expect(invalid).toBe(1);
  });

  it("marks a message without a scenario list as malformed", () => {
    expect(parseScenarioList(undefined)).toEqual({ scenarios: [], invalid: 0, malformed: true });
    expect(parseScenarioList({})).toEqual({ scenarios: [], invalid: 0, malformed: true });
    expect(parseScenarioList({ scenarios: [] })).toEqual({ scenarios: [], invalid: 0, malformed: false });
  });
});

describe("execution status", () => {
  it("keeps unknown values so that they can be shown", () => {
    expect(parseExecutionStatus({ status: 2 })).toBe(ExecutionStatus.RUNNING);
    expect(parseExecutionStatus(undefined)).toBeUndefined();
    expect(executionStatusLabel(2)).toBe("running");
    expect(executionStatusLabel(9)).toBe("unknown status 9");
    expect(executionStatusLabel(undefined)).toBe("no status");
    expect(isBusy(9)).toBe(false);
  });

  it("offers stop while a scenario is starting, running or shutting down", () => {
    expect(isBusy(ExecutionStatus.STOPPED)).toBe(false);
    expect(isBusy(ExecutionStatus.STARTING)).toBe(true);
    expect(isBusy(ExecutionStatus.RUNNING)).toBe(true);
    expect(isBusy(ExecutionStatus.SHUTTINGDOWN)).toBe(true);
    expect(isBusy(ExecutionStatus.ERROR)).toBe(false);
    expect(isBusy(undefined)).toBe(false);
  });
});

describe("ExecuteScenario service", () => {
  it("sends the selected scenario", () => {
    expect(executeRequest({ name: "dock", scenario_file: "/s/dock.osc" })).toEqual({
      scenario: { name: "dock", scenario_file: "/s/dock.osc" },
    });
  });

  it("accepts only result=true", () => {
    const scenario = { name: "dock", scenario_file: "/s/dock.osc" };
    expect(executeResponseError({ result: true }, scenario)).toBeUndefined();
    expect(executeResponseError({ result: false }, scenario)).toBe(
      "The control node did not find the scenario file /s/dock.osc.",
    );
    expect(executeResponseError({}, scenario)).toBe("Unexpected response of the execute service: {}");
  });
});
