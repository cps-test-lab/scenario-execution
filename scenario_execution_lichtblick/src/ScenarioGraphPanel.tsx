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
  Immutable,
  MessageEvent,
  PanelExtensionContext,
  SettingsTreeAction,
  Time,
  Topic,
} from "@lichtblick/suite";
import { ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import { ColorScheme, PALETTES, ScenarioGraph } from "./ScenarioGraph";
import { Orientation } from "./layout";
import { DEFAULT_SNAPSHOT_TOPIC, SNAPSHOT_SCHEMA_NAMES, ScenarioTree, Status, parseSnapshot } from "./tree";

type PanelState = {
  topic: string;
  orientation: Orientation;
  showMessages: boolean;
  collapsed: string[];
};

function initialPanelState(saved: unknown): PanelState {
  const state = (saved ?? {}) as Partial<PanelState>;
  return {
    topic: state.topic ?? DEFAULT_SNAPSHOT_TOPIC,
    orientation: state.orientation === "left-right" ? "left-right" : "top-down",
    showMessages: state.showMessages ?? true,
    collapsed: Array.isArray(state.collapsed) ? state.collapsed : [],
  };
}

function compareTime(a: Time, b: Time): number {
  return a.sec !== b.sec ? a.sec - b.sec : a.nsec - b.nsec;
}

/**
 * Snapshots are only published when the tree changes, so the state at the playback position is the
 * last snapshot before it, not the last one received. With a recording, all snapshots are
 * preloaded and searched; with a live connection, the newest received snapshot is used.
 */
function latestSnapshot(
  topic: string,
  allFrames: Immutable<MessageEvent[]> | undefined,
  currentTime: Time | undefined,
): Immutable<MessageEvent> | undefined {
  if (allFrames == undefined || currentTime == undefined) {
    return undefined;
  }
  let latest: Immutable<MessageEvent> | undefined;
  for (const event of allFrames) {
    if (event.topic === topic && compareTime(event.receiveTime, currentTime) <= 0) {
      latest = event;
    }
  }
  return latest;
}

function ResultBadge({ tree, colorScheme }: { tree: ScenarioTree; colorScheme: ColorScheme }): ReactElement {
  const palette = PALETTES[colorScheme];
  const status =
    tree.result === "success"
      ? Status.SUCCESS
      : tree.result === "failure"
        ? Status.FAILURE
        : tree.root?.status ?? Status.INVALID;
  const style = palette.status[status];
  const label =
    tree.result === "success" ? "passed" : tree.result === "failure" ? "failed" : style.label;
  return (
    <span
      style={{
        padding: "1px 8px",
        borderRadius: 10,
        border: `1px solid ${style.stroke}`,
        background: style.fill,
        color: style.stroke,
        fontWeight: 600,
      }}
    >
      {style.glyph} {label}
    </span>
  );
}

const buttonStyle = {
  font: "inherit",
  fontSize: 11,
  padding: "1px 8px",
  cursor: "pointer",
};

function ScenarioGraphPanel({ context }: { context: PanelExtensionContext }): ReactElement {
  const [state, setState] = useState<PanelState>(() => initialPanelState(context.initialState));
  const [topics, setTopics] = useState<Immutable<Topic[]> | undefined>();
  const [snapshot, setSnapshot] = useState<Immutable<MessageEvent> | undefined>();
  const [colorScheme, setColorScheme] = useState<ColorScheme>("light");
  const [fitRequest, setFitRequest] = useState(0);
  const [renderDone, setRenderDone] = useState<(() => void) | undefined>();

  useLayoutEffect(() => {
    context.onRender = (renderState, done) => {
      setRenderDone(() => done);
      setTopics(renderState.topics);
      setColorScheme(renderState.colorScheme ?? "light");

      const preloaded = latestSnapshot(state.topic, renderState.allFrames, renderState.currentTime);
      if (preloaded != undefined) {
        setSnapshot(preloaded);
        return;
      }
      const received = renderState.currentFrame?.filter((event) => event.topic === state.topic);
      const newest = received?.[received.length - 1];
      if (newest != undefined) {
        setSnapshot(newest);
      } else if (renderState.didSeek === true) {
        setSnapshot(undefined);
      }
    };
    context.watch("topics");
    context.watch("currentFrame");
    context.watch("allFrames");
    context.watch("currentTime");
    context.watch("didSeek");
    context.watch("colorScheme");
  }, [context, state.topic]);

  useEffect(() => {
    setSnapshot(undefined);
    context.subscribe([{ topic: state.topic, preload: true }]);
    return () => {
      context.unsubscribeAll();
    };
  }, [context, state.topic]);

  useEffect(() => {
    context.saveState(state);
  }, [context, state]);

  const snapshotTopics = useMemo(
    () =>
      (topics ?? [])
        .filter((topic) => SNAPSHOT_SCHEMA_NAMES.includes(topic.schemaName))
        .map((topic) => topic.name),
    [topics],
  );

  const actionHandler = useCallback((action: SettingsTreeAction) => {
    if (action.action !== "update") {
      return;
    }
    const { path, value } = action.payload;
    const field = path[path.length - 1];
    setState((previous) => {
      switch (field) {
        case "topic":
          return { ...previous, topic: typeof value === "string" && value !== "" ? value : DEFAULT_SNAPSHOT_TOPIC };
        case "orientation":
          return { ...previous, orientation: value === "left-right" ? "left-right" : "top-down" };
        case "showMessages":
          return { ...previous, showMessages: value === true };
        default:
          return previous;
      }
    });
  }, []);

  useEffect(() => {
    context.updatePanelSettingsEditor({
      actionHandler,
      nodes: {
        general: {
          label: "General",
          fields: {
            topic: {
              label: "Snapshot topic",
              input: "autocomplete",
              value: state.topic,
              items: snapshotTopics,
            },
            orientation: {
              label: "Layout",
              input: "select",
              value: state.orientation,
              options: [
                { label: "Top down", value: "top-down" },
                { label: "Left to right", value: "left-right" },
              ],
            },
            showMessages: {
              label: "Show feedback messages",
              input: "boolean",
              value: state.showMessages,
            },
          },
        },
      },
    });
  }, [context, actionHandler, state.topic, state.orientation, state.showMessages, snapshotTopics]);

  useEffect(() => {
    renderDone?.();
  }, [renderDone]);

  const tree = useMemo(() => parseSnapshot(snapshot?.message), [snapshot]);
  const collapsed = useMemo(() => new Set(state.collapsed), [state.collapsed]);

  useEffect(() => {
    context.setDefaultPanelTitle(tree.root != undefined ? `Scenario: ${tree.root.name}` : "Scenario Graph");
  }, [context, tree.root]);

  const onToggle = useCallback((key: string) => {
    setState((previous) => ({
      ...previous,
      collapsed: previous.collapsed.includes(key)
        ? previous.collapsed.filter((entry) => entry !== key)
        : [...previous.collapsed, key],
    }));
  }, []);

  const expandAll = useCallback(() => {
    setState((previous) => ({ ...previous, collapsed: [] }));
    setFitRequest((count) => count + 1);
  }, []);

  const palette = PALETTES[colorScheme];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        color: palette.text,
        fontFamily: "sans-serif",
        fontSize: 12,
      }}
    >
      {tree.problems.length > 0 && (
        <div
          style={{ padding: "4px 8px", color: palette.status[Status.FAILURE].stroke }}
          title={tree.problems.join("\n")}
        >
          {tree.problems.length === 1
            ? tree.problems[0]
            : `${tree.problems[0]} (and ${tree.problems.length - 1} more, hover for details)`}
        </div>
      )}
      {tree.root == undefined ? (
        <div style={{ margin: "auto", color: palette.muted, textAlign: "center", padding: 16 }}>
          {snapshot == undefined ? (
            <>
              Waiting for behavior tree snapshots on <code>{state.topic}</code>
            </>
          ) : (
            <>
              The last snapshot on <code>{state.topic}</code> contains no behavior tree.
            </>
          )}
        </div>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px" }}>
            <strong>{tree.root.name}</strong>
            <ResultBadge tree={tree} colorScheme={colorScheme} />
            <span style={{ color: palette.muted }}>{tree.nodeCount} behaviors</span>
            <span style={{ flex: 1 }} />
            <button style={buttonStyle} onClick={() => setFitRequest((count) => count + 1)}>
              Fit
            </button>
            <button style={buttonStyle} onClick={expandAll} disabled={state.collapsed.length === 0}>
              Expand all
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            <ScenarioGraph
              tree={tree}
              collapsed={collapsed}
              onToggle={onToggle}
              orientation={state.orientation}
              showMessages={state.showMessages}
              colorScheme={colorScheme}
              fitRequest={fitRequest}
            />
          </div>
        </>
      )}
    </div>
  );
}

export function initScenarioGraphPanel(context: PanelExtensionContext): () => void {
  const root = createRoot(context.panelElement);
  root.render(<ScenarioGraphPanel context={context} />);
  return () => {
    root.unmount();
  };
}
