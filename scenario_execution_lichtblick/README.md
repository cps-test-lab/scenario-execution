# Scenario Execution Lichtblick

The `scenario_execution_lichtblick` package is a [Lichtblick](https://github.com/lichtblick-suite/lichtblick) extension that shows the behavior tree of a running scenario as a graph.
It is the counterpart of the [Scenario View](../scenario_execution_rviz/README.md) panel of `scenario_execution_rviz` for users of Lichtblick instead of RViz.

![scenario_graph_panel.png](../docs/images/scenario_graph_panel.png)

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
Snapshots are only published when the tree changes, so when replaying a recording the panel preloads all snapshots and shows the one that was valid at the current playback time, also after seeking.

## Install

The extension needs [Node.js](https://nodejs.org/) 18 or newer.

```bash
cd scenario_execution_lichtblick
npm ci
npm run local-install
```

`local-install` builds the extension and installs it into the extension folder of the Lichtblick desktop app.
Restart Lichtblick, or press `Ctrl+R` if it is already open, and add the panel `Scenario Graph` to a layout.

To install the extension elsewhere, for example into the web version of Lichtblick, build a package with `npm run package` and open the resulting `.foxe` file in Lichtblick.

## Live connection

Run the scenario with the ROS runner, start the bridge, and open a `Foxglove WebSocket` connection to `ws://localhost:8765` in Lichtblick:

```bash
sudo apt install ros-$ROS_DISTRO-foxglove-bridge
ros2 launch foxglove_bridge foxglove_bridge_launch.xml
```

## Development

```bash
npm test           # unit tests for snapshot parsing and layout
npm run typecheck  # TypeScript checks
npm run build      # build dist/extension.js
```

The graph component in `src/ScenarioGraph.tsx` does not depend on the Lichtblick API.
`src/ScenarioGraphPanel.tsx` connects it to the panel API: subscription, settings, and saved state.
