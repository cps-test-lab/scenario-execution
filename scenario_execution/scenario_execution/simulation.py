# Copyright (C) 2026 Frederik Pasch
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
# http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions
# and limitations under the License.
#
# SPDX-License-Identifier: Apache-2.0

"""Clock abstractions and SimulationInterface for step-based simulation support.

The SimulationInterface is designed to be conceptually aligned with the
ros-simulation/simulation_interfaces standard:
  - setup()    -> (sim launch; no direct equivalent in that standard)
  - reset()    -> ResetSimulation service
  - step()     -> StepSimulation service (steps=1) / SimulateSteps action
  - shutdown() -> SetSimulationState(STATE_QUITTING)
"""

import importlib
import importlib.util
import inspect
import os
import time
from abc import ABC, abstractmethod
from typing import Callable


class Clock(ABC):
    """Abstract clock used by ClockTimer and ClockTimeout behaviors.

    Provides a unified time source that works for both wallclock and
    step-based simulations.

    The framework names two time domains and hands a clock for each to every
    behavior's ``setup()``:

    - ``clock`` is **scenario time**, the timeline a scenario's own durations are
      stated in: ``wait elapsed()``, ``timeout()``, an action's measurement window.
    - ``host_clock`` is **host time**, which keeps running when a simulated clock
      does not: process kill deadlines, teardown guards, waiting for a simulator
      to come up.

    A clock passed as either reads 0 at scenario start, so a recorded timestamp is
    an offset into the scenario rather than an epoch. :class:`SimulationClock`,
    :class:`HostClock` and the ROS runner's ``RosClock`` satisfy that;
    :class:`WallClock` does not, which is why the wall-clock runner passes no
    ``clock`` and the behaviors fall back to it only as a bare time source.
    """

    @abstractmethod
    def now(self) -> float:
        """Return the current time in seconds."""


class WallClock(Clock):
    """Clock backed by system wall-clock time.

    This is the default clock used when no SimulationInterface is configured.
    Preserves backward compatibility with existing scenarios.
    """

    def now(self) -> float:
        return time.time()


class HostClock(Clock):
    """Clock backed by the host's monotonic time, zero-based at construction.

    This is the **host time** domain: the timeline that keeps advancing when a
    simulated clock stops. A deadline that exists to catch a stalled or dead
    simulator has to be measured here, because one measured against that
    simulator's own clock can never expire.

    Monotonic rather than wall: a duration must not be perturbed by a step of the
    system clock.
    """

    def __init__(self):
        self._start = time.monotonic()

    def now(self) -> float:
        return time.monotonic() - self._start


class SimulationClock(Clock):
    """Clock that advances in fixed increments driven by simulation steps.

    Time is defined as: step_count * dt

    The framework creates and manages this clock automatically when a
    SimulationInterface is provided. It is not intended to be advanced
    manually by user code.

    Args:
        dt: Duration of a single simulation step in seconds.
    """

    def __init__(self, dt: float):
        if dt <= 0.0:
            raise ValueError(f"SimulationClock dt must be positive, got {dt}")
        self._dt = dt
        self._step = 0
        self._time = 0.0

    @property
    def dt(self) -> float:
        """Duration of a single simulation step in seconds."""
        return self._dt

    def now(self) -> float:
        """Return the current simulation time in seconds."""
        return self._time

    def advance(self) -> None:
        """Advance the clock by one simulation step (dt seconds).

        Uses integer step counting to avoid floating-point accumulation errors.
        Called internally by the framework once per behavior-tree tick.
        """
        self._step += 1
        self._time = self._step * self._dt

    def reset(self) -> None:
        """Reset the clock to zero.

        Called internally by the framework before each scenario.
        """
        self._step = 0
        self._time = 0.0


class SimulationInterface(ABC):
    """Abstract interface for step-based simulations.

    Implement this class to integrate a custom simulator or system-under-test
    (SUT) with scenario execution. The framework orchestrates the full
    lifecycle: setup → [reset → step...] × N scenarios → shutdown.

    Conceptually aligned with ros-simulation/simulation_interfaces:
      https://github.com/ros-simulation/simulation_interfaces

    **Lifecycle**::

        setup(**kwargs)
        for each scenario:
            reset(scenario_params)  # fully-resolved OSC params, overrides applied
            while scenario running:
                step()          # advance simulation by dt
                tick()          # advance behavior tree
        shutdown()

    **Accessing the simulation from behaviors**:

    Behaviors receive the simulation object via ``kwargs['simulation']`` in
    their ``setup()`` method — the same pattern as ROS behaviors using
    ``kwargs['node']``::

        class MyAction(BaseAction):
            def setup(self, **kwargs):
                self.sim = kwargs['simulation']

            def update(self):
                obs = self.sim.get_observation()
                ...

    **Example**::

        class MuJoCoSim(SimulationInterface):
            def __init__(self, model_path: str):
                self._model_path = model_path
                self._model = None
                self._data = None

            @property
            def dt(self) -> float:
                return 0.002  # 500 Hz

            def setup(self, **kwargs) -> None:
                import mujoco
                self._model = mujoco.MjModel.from_xml_path(self._model_path)
                self._data = mujoco.MjData(self._model)

            def reset(self) -> None:
                import mujoco
                mujoco.mj_resetData(self._model, self._data)

            def step(self) -> None:
                import mujoco
                mujoco.mj_step(self._model, self._data)

            def shutdown(self) -> None:
                self._model = None
                self._data = None
    """

    @property
    @abstractmethod
    def dt(self) -> float:
        """Duration of a single simulation step in seconds.

        The framework uses this value to:
        - Set the behavior-tree tick period
        - Create a SimulationClock so that ``wait elapsed(1s)`` maps to
          exactly ``1 / dt`` simulation steps
        """

    def setup(self, **kwargs) -> None:
        """Initialize the simulation. Called once before any scenario runs.

        Args:
            **kwargs: Same keyword arguments passed to behavior ``setup()``
                methods, including ``logger``, ``output_dir``, ``tick_period``.
                Additional simulator-specific arguments can be ignored.

        This is the right place to load world files, connect to a simulator
        process, allocate resources, etc.

        Analogous to ``LoadWorld`` + simulator launch in simulation_interfaces.
        """

    def reset(self, **kwargs) -> None:
        """Reset simulation state for a new scenario.

        Called before each scenario. Any OSC scenario parameters that match
        argument names in the concrete ``reset()`` override are injected
        automatically. Declare only the parameters you actually need::

            def reset(self, initial_velocity, gravity=9.81):
                self._robot.set_velocity(initial_velocity)
                self._world.set_gravity(gravity)

        The framework validates that every required argument (no default) is
        declared in the OSC scenario file and raises an error early if any are
        missing. Optional arguments (with defaults) are passed when present in
        the scenario, or fall back to their default otherwise.

        Override via ``--scenario-parameter-file`` is already applied before
        this method is called, so no special handling is needed.

        Two sources are the runner's rather than the scenario's. A ``reset()`` that
        declares ``output_dir`` receives the directory this scenario's results
        go to (``None`` when the run has no output directory). A parameter file
        runs several scenarios in one process, each with its own directory, and
        this is how a simulation keeps a recording per scenario rather than one
        for the whole file::

            def reset(self, output_dir=None):
                if output_dir is not None:
                    self._recorder.start(os.path.join(output_dir, "run.mcap"))

        And a parameter document may carry a ``_reset`` mapping: arguments for
        this method that the runner passes for each name it declares, beside
        ``output_dir`` -- what the simulation is built from, such as a world,
        rather than what the scenario varies. A ``_reset`` name ``reset()`` does
        not declare is refused before any scenario runs, as is one that is also
        a scenario parameter::

            def reset(self, world=None, output_dir=None):
                self._load(world)

        Must NOT tear down the simulation (that is ``shutdown()``'s job). The
        simulation clock is reset separately by the framework.

        Analogous to ``ResetSimulation`` in simulation_interfaces, with an
        implicit scope of SCOPE_ALL (time + state + spawned entities).
        """

    @abstractmethod
    def step(self) -> None:
        """Advance the simulation by one timestep (``dt`` seconds).

        Called once per behavior-tree tick, before the tree is ticked.
        Must be non-blocking.

        Analogous to ``StepSimulation(steps=1)`` in simulation_interfaces.
        """

    def shutdown(self) -> None:
        """Tear down the simulation. Called once after all scenarios complete.

        Analogous to ``SetSimulationState(STATE_QUITTING)`` in
        simulation_interfaces.
        """


class SimulationSpecError(ValueError):
    """A ``--simulation`` spec that names no loadable simulation class."""


def resolve_simulation_class(spec: str) -> Callable[..., 'SimulationInterface']:
    """Return the class a ``--simulation`` spec names, without instantiating it.

    ``spec`` is ``module.path:ClassName``, ``path/to/file.py`` or ``path/to/file.py:ClassName``;
    a file path is one containing ``/`` or ending in ``.py``. Without a class name, or with an
    empty one, the module must define exactly one class. Importing the module runs its code.

    A class name may also name another callable, such as a factory function, since the runner
    instantiates the simulation by calling what this returns; it is returned as it is.

    :raises SimulationSpecError: naming why the spec resolves to no class.
    """
    if ':' in spec:
        path_or_module, class_name = spec.rsplit(':', 1)
    else:
        path_or_module, class_name = spec, None

    if '/' in path_or_module or path_or_module.endswith('.py'):
        file_path = os.path.abspath(path_or_module)
        if not os.path.isfile(file_path):
            raise SimulationSpecError(f"Simulation file not found: '{file_path}'")
        module_name = os.path.splitext(os.path.basename(file_path))[0]
        loader_spec = importlib.util.spec_from_file_location(module_name, file_path)
        if loader_spec is None:
            raise SimulationSpecError(f"Could not load simulation file '{file_path}': not a Python module file")
        module = importlib.util.module_from_spec(loader_spec)
        try:
            loader_spec.loader.exec_module(module)
        except Exception as e:  # pylint: disable=broad-except
            raise SimulationSpecError(f"Could not load simulation file '{file_path}': {e}") from e
    else:
        if class_name is None:
            raise SimulationSpecError(
                f"--simulation must be in 'module.path:ClassName' format or a file path, got '{spec}'")
        try:
            module = importlib.import_module(path_or_module)
        except Exception as e:  # pylint: disable=broad-except
            raise SimulationSpecError(f"Could not import simulation module '{path_or_module}': {e}") from e

    if class_name:
        cls = getattr(module, class_name, None)
        if cls is None:
            raise SimulationSpecError(f"Class '{class_name}' not found in '{path_or_module}'")
        if not callable(cls):
            raise SimulationSpecError(f"'{class_name}' in '{path_or_module}' is not callable")
        return cls

    candidates = [
        obj for _, obj in inspect.getmembers(module, inspect.isclass)
        if obj.__module__ == module.__name__
    ]
    if not candidates:
        raise SimulationSpecError(f"No classes found in '{path_or_module}'. "
                                  "Specify a class name with 'path/to/file.py:ClassName'.")
    if len(candidates) > 1:
        names = ', '.join(c.__name__ for c in candidates)
        raise SimulationSpecError(f"Multiple classes found in '{path_or_module}' ({names}). "
                                  "Specify one with 'path/to/file.py:ClassName'.")
    return candidates[0]
