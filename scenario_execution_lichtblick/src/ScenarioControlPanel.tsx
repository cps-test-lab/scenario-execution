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

// Lichtblick counterpart of the RViz ScenarioControl panel: select a scenario published by
// scenario_execution_control, start and stop it, and show the execution status.

import { PanelExtensionContext, SettingsTreeAction } from "@lichtblick/suite";
import { ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import { ColorScheme, PALETTES } from "./ScenarioGraph";
import {
  DEFAULT_CONTROL_NAMESPACE,
  ExecutionStatus,
  ScenarioListContent,
  controlNames,
  executeRequest,
  executeResponseError,
  executionStatusLabel,
  isBusy,
  isExecutionStatus,
  parseExecutionStatus,
  parseScenarioList,
} from "./control";
import { Status } from "./tree";

type PanelState = {
  namespace: string;
  selected?: string;
};

function initialPanelState(saved: unknown): PanelState {
  const state = (saved ?? {}) as Partial<PanelState>;
  return {
    namespace: typeof state.namespace === "string" && state.namespace !== "" ? state.namespace : DEFAULT_CONTROL_NAMESPACE,
    selected: typeof state.selected === "string" ? state.selected : undefined,
  };
}

/** Maps the execution status onto the status colors of the graph panel. */
const STATUS_STYLE: Record<ExecutionStatus, Status> = {
  [ExecutionStatus.STOPPED]: Status.INVALID,
  [ExecutionStatus.STARTING]: Status.RUNNING,
  [ExecutionStatus.RUNNING]: Status.RUNNING,
  [ExecutionStatus.SHUTTINGDOWN]: Status.RUNNING,
  [ExecutionStatus.ERROR]: Status.FAILURE,
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ScenarioControlPanel({ context }: { context: PanelExtensionContext }): ReactElement {
  const [state, setState] = useState<PanelState>(() => initialPanelState(context.initialState));
  const [scenarioList, setScenarioList] = useState<ScenarioListContent | undefined>();
  const [status, setStatus] = useState<number | undefined>();
  const [colorScheme, setColorScheme] = useState<ColorScheme>("light");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [renderDone, setRenderDone] = useState<(() => void) | undefined>();

  const names = useMemo(() => controlNames(state.namespace), [state.namespace]);
  const canCallServices = context.callService != undefined;

  useLayoutEffect(() => {
    context.onRender = (renderState, done) => {
      setRenderDone(() => done);
      setColorScheme(renderState.colorScheme ?? "light");
      for (const event of renderState.currentFrame ?? []) {
        if (event.topic === names.availableScenariosTopic) {
          setScenarioList(parseScenarioList(event.message));
        } else if (event.topic === names.statusTopic) {
          setStatus(parseExecutionStatus(event.message));
        }
      }
    };
    context.watch("currentFrame");
    context.watch("colorScheme");
  }, [context, names]);

  useEffect(() => {
    setScenarioList(undefined);
    setStatus(undefined);
    context.subscribe([{ topic: names.availableScenariosTopic }, { topic: names.statusTopic }]);
    return () => {
      context.unsubscribeAll();
    };
  }, [context, names]);

  useEffect(() => {
    context.saveState(state);
  }, [context, state]);

  const actionHandler = useCallback((action: SettingsTreeAction) => {
    if (action.action !== "update" || action.payload.path[action.payload.path.length - 1] !== "namespace") {
      return;
    }
    const value = action.payload.value;
    setState((previous) => ({
      ...previous,
      namespace: typeof value === "string" && value !== "" ? value : DEFAULT_CONTROL_NAMESPACE,
    }));
  }, []);

  useEffect(() => {
    context.updatePanelSettingsEditor({
      actionHandler,
      nodes: {
        general: {
          label: "General",
          fields: {
            namespace: {
              label: "Control namespace",
              input: "string",
              value: state.namespace,
              placeholder: DEFAULT_CONTROL_NAMESPACE,
            },
          },
        },
      },
    });
  }, [context, actionHandler, state.namespace]);

  useEffect(() => {
    context.setDefaultPanelTitle("Scenario Control");
  }, [context]);

  useEffect(() => {
    renderDone?.();
  }, [renderDone]);

  const scenarios = scenarioList?.scenarios;

  // Keep the selection if the list still contains it, otherwise fall back to the first entry.
  const selected = useMemo(
    () => scenarios?.find((scenario) => scenario.name === state.selected) ?? scenarios?.[0],
    [scenarios, state.selected],
  );

  const busy = isBusy(status);

  const onTrigger = useCallback(async () => {
    if (context.callService == undefined) {
      return;
    }
    setError(undefined);
    setPending(true);
    try {
      if (busy) {
        await context.callService(names.stopService, {});
      } else if (selected != undefined) {
        const response = await context.callService(names.executeService, executeRequest(selected));
        setError(executeResponseError(response, selected));
      }
    } catch (err) {
      setError(`Service call failed: ${errorText(err)}`);
    } finally {
      setPending(false);
    }
  }, [context, busy, names, selected]);

  const palette = PALETTES[colorScheme];
  const statusStyle =
    palette.status[
      status == undefined ? Status.INVALID : isExecutionStatus(status) ? STATUS_STYLE[status] : Status.FAILURE
    ];
  const statusLabel = executionStatusLabel(status);

  let hint: string | undefined;
  if (!canCallServices) {
    hint = "This data source cannot call services. Connect to foxglove_bridge to control scenarios.";
  } else if (scenarios == undefined) {
    hint = `Waiting for ${names.availableScenariosTopic}. Is scenario_execution_control running?`;
  } else if (scenarios.length === 0 && scenarioList?.invalid === 0 && scenarioList.malformed === false) {
    hint = "The scenario directory contains no .osc files.";
  }
  let invalidHint: string | undefined;
  if (scenarioList?.malformed === true) {
    invalidHint = `The last message on ${names.availableScenariosTopic} holds no scenario list.`;
  } else if (scenarioList != undefined && scenarioList.invalid > 0) {
    invalidHint = `${scenarioList.invalid} entries of ${names.availableScenariosTopic} name no scenario file and are not listed.`;
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 8,
        color: palette.text,
        fontFamily: "sans-serif",
        fontSize: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <select
          aria-label="Scenario"
          style={{ flex: 1, minWidth: 0, font: "inherit", padding: "2px 4px" }}
          value={selected?.name ?? ""}
          disabled={scenarios == undefined || scenarios.length === 0 || busy}
          title={selected?.scenario_file}
          onChange={(event) => {
            const name = event.target.value;
            setState((previous) => ({ ...previous, selected: name }));
          }}
        >
          {(scenarios ?? []).map((scenario) => (
            <option key={scenario.scenario_file} value={scenario.name} title={scenario.scenario_file}>
              {scenario.name}
            </option>
          ))}
        </select>
        <button
          style={{ font: "inherit", padding: "2px 12px", cursor: "pointer", minWidth: 64 }}
          disabled={!canCallServices || pending || (!busy && selected == undefined)}
          onClick={() => {
            void onTrigger();
          }}
        >
          {busy ? "■ Stop" : "▶ Start"}
        </button>
        <span
          style={{
            padding: "1px 8px",
            borderRadius: 10,
            border: `1px solid ${statusStyle.stroke}`,
            background: statusStyle.fill,
            color: statusStyle.stroke,
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          {statusLabel}
        </span>
      </div>
      {hint != undefined && <div style={{ color: palette.muted }}>{hint}</div>}
      {invalidHint != undefined && <div style={{ color: palette.status[Status.FAILURE].stroke }}>{invalidHint}</div>}
      {error != undefined && <div style={{ color: palette.status[Status.FAILURE].stroke }}>{error}</div>}
    </div>
  );
}

export function initScenarioControlPanel(context: PanelExtensionContext): () => void {
  const root = createRoot(context.panelElement);
  root.render(<ScenarioControlPanel context={context} />);
  return () => {
    root.unmount();
  };
}
