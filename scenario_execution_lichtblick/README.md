# Scenario Execution Lichtblick

The `scenario_execution_lichtblick` package is a [Lichtblick](https://github.com/lichtblick-suite/lichtblick) extension with two panels: one shows the behavior tree of a running scenario as a graph, the other starts and stops scenarios.
They are the counterparts of the Scenario View and Scenario Control panels of [`scenario_execution_rviz`](https://github.com/cps-test-lab/scenario-execution/blob/main/scenario_execution_rviz/README.md) for users of Lichtblick instead of RViz.

![scenario_graph_panel.png](https://raw.githubusercontent.com/cps-test-lab/scenario-execution/main/docs/images/scenario_graph_panel.png)

## Scenario Graph Panel

The panel subscribes to `/scenario_execution/snapshots` (`py_trees_ros_interfaces/msg/BehaviourTree`), which the ROS runner always publishes.

- Each behavior is a node, colored by its status: not started (gray), running (blue), success (green), failure (red). The edges to running behaviors are highlighted.
- A node shows the behavior name, its class, and its feedback message. Hover over a node to see the full text.
- Click a node with children to collapse or expand its subtree. A dashed outline and a badge show how many behaviors are hidden.
- Scroll to zoom, drag to pan, and press **Fit** to show the whole tree again.
- The header shows the scenario name and its result: `passed` or `failed` once the scenario has ended.
- If a snapshot cannot be shown completely, for example because a behavior refers to a child that is missing, the panel says so above the graph.
- The panel settings select the snapshot topic, a top-down or left-to-right layout, and whether feedback messages are shown.

The panel works with a live connection through `foxglove_bridge` and with recorded bag files.
A snapshot is published when the tree changes and at the runner's snapshot period, so when replaying a recording the panel preloads all snapshots and shows the one that was valid at the current playback time, also after seeking.

## Scenario Control Panel

The panel controls scenarios through [`scenario_execution_control`](https://github.com/cps-test-lab/scenario-execution/blob/main/scenario_execution_control/README.md), which lists the scenarios of a directory and runs the one requested:

```bash
ros2 launch scenario_execution_control scenario_execution_control_launch.py scenario_dir:=<directory with .osc files>
```

- Select a scenario in the drop-down list and press **Start**. While a scenario is starting, running, or shutting down, the button stops it instead.
- The badge shows the execution status reported by the control node: stopped, starting, running, shutting down, or error.
- The panel settings select the namespace the panel looks for the control node in, `/scenario_execution_control` by default; set it when the node's names are remapped.

Starting and stopping uses service calls, so the panel needs a live connection through `foxglove_bridge`; it cannot control a recording.
Add a Scenario Graph panel next to it to follow the scenario while it runs.

## Install

The extension needs [Node.js](https://nodejs.org/) 20 or newer.

```bash
cd scenario_execution_lichtblick
npm ci
npm run local-install
```

`local-install` builds the extension and installs it into the extension folder of the Lichtblick desktop app.
Restart Lichtblick, or press `Ctrl+R` if it is already open, and add the panels `Scenario Graph` and `Scenario Control` to a layout.

To install the extension elsewhere, for example into the web version of Lichtblick, build a package with `npm run package` and open the resulting `.foxe` file in Lichtblick.

## Live connection

Run the scenario with the ROS runner, start the bridge, and open a `Foxglove WebSocket` connection to `ws://localhost:8765` in Lichtblick:

```bash
sudo apt install ros-$ROS_DISTRO-foxglove-bridge
ros2 launch foxglove_bridge foxglove_bridge_launch.xml
```

## Development

```bash
npm test           # unit tests for snapshot parsing, layout, and the control interface
npm run typecheck  # TypeScript checks
npm run build      # build dist/extension.js
```

The graph component in `src/ScenarioGraph.tsx` does not depend on the Lichtblick API.
`src/ScenarioGraphPanel.tsx` connects it to the panel API: subscription, settings, and saved state.
`src/ScenarioControlPanel.tsx` uses the topics and services of `scenario_execution_control`, described in `src/control.ts`.
