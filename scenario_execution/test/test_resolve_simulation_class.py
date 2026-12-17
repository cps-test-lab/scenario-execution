# Copyright (C) 2025 Frederik Pasch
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

import contextlib
import io
import os
import sys
import tempfile
import textwrap
import unittest

from scenario_execution import SimulationSpecError, resolve_simulation_class
from scenario_execution.scenario_execution_base import _load_simulation

ONE_CLASS = """
COUNT = []


class OneSim:
    def __init__(self):
        COUNT.append(1)
"""

CALLABLES = """
class Sim:
    def __init__(self, fail=False):
        if fail:
            raise RuntimeError("ctor")


class Failing:
    def __call__(self):
        raise RuntimeError("instance boom")


def factory():
    return Sim()


INSTANCE = Failing()
"""

TWO_CLASSES = """
class A:
    pass


class B:
    pass
"""


class TestResolveSimulationClass(unittest.TestCase):

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()  # pylint: disable=consider-using-with
        self.dir = self.tmp.name

    def tearDown(self):
        sys.path[:] = [p for p in sys.path if p != self.dir]
        for name in ('resolve_one_mod', 'resolve_two_mod', 'resolve_broken_mod'):
            sys.modules.pop(name, None)
        self.tmp.cleanup()

    def write(self, name, text):
        path = os.path.join(self.dir, name)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(textwrap.dedent(text))
        return path

    def test_a_file_path_resolves_its_only_class_without_instantiating_it(self):
        path = self.write('one.py', ONE_CLASS)
        cls = resolve_simulation_class(path)
        self.assertEqual(cls.__name__, 'OneSim')
        self.assertEqual(cls.__init__.__globals__['COUNT'], [])

    def test_a_file_path_with_a_class_name(self):
        path = self.write('two.py', TWO_CLASSES)
        self.assertEqual(resolve_simulation_class(f'{path}:B').__name__, 'B')

    def test_a_module_spec_and_an_empty_class_name(self):
        self.write('resolve_one_mod.py', ONE_CLASS)
        sys.path.insert(0, self.dir)
        self.assertEqual(resolve_simulation_class('resolve_one_mod:OneSim').__name__, 'OneSim')
        self.assertEqual(resolve_simulation_class('resolve_one_mod:').__name__, 'OneSim')
        self.assertEqual(sys.modules['resolve_one_mod'].COUNT, [])

    def test_each_failure_names_its_reason(self):
        two = self.write('two.py', TWO_CLASSES)
        empty = self.write('empty.py', 'X = 1\n')
        broken = self.write('broken.py', 'raise RuntimeError("boom")\n')
        self.write('resolve_broken_mod.py', 'raise RuntimeError("module boom")\n')
        no_suffix = self.write('no_suffix', 'class Sim:\n    pass\n')
        sys.path.insert(0, self.dir)
        cases = {
            os.path.join(self.dir, 'missing.py'): 'Simulation file not found',
            two: 'Multiple classes found',
            empty: 'No classes found',
            broken: 'boom',
            f'{two}:C': "Class 'C' not found",
            f'{empty}:X': "'X' in '" + empty + "' is not callable",
            'no_such_module_for_resolve:Sim': "Could not import simulation module 'no_such_module_for_resolve'",
            'plain_module_name': "'module.path:ClassName' format",
            no_suffix: 'not a Python module file',
            'resolve_broken_mod:Sim': "Could not import simulation module 'resolve_broken_mod': module boom",
            ':Sim': "Could not import simulation module ''",
            '.relative:Sim': "Could not import simulation module '.relative'",
        }
        for spec, reason in cases.items():
            with self.subTest(spec=spec):
                with self.assertRaises(SimulationSpecError) as ctx:
                    resolve_simulation_class(spec)
                self.assertIn(reason, str(ctx.exception))
                self.assertIsInstance(ctx.exception, ValueError)

    def test_the_runner_reports_a_failure_as_before(self):
        two = self.write('two.py', TWO_CLASSES)
        out = io.StringIO()
        with self.assertRaises(SystemExit) as ctx, contextlib.redirect_stdout(out):
            _load_simulation(two)
        self.assertEqual(ctx.exception.code, 1)
        expected = f"Error: Multiple classes found in '{two}' (A, B). Specify one with 'path/to/file.py:ClassName'.\n"
        self.assertEqual(out.getvalue(), expected)

    def test_the_runner_reports_a_module_that_fails_to_import(self):
        self.write('resolve_broken_mod.py', 'raise RuntimeError("module boom")\n')
        sys.path.insert(0, self.dir)
        with self.assertRaises(SystemExit) as ctx:
            _load_simulation('resolve_broken_mod:Sim')
        self.assertEqual(ctx.exception.code, 1)

    def test_a_factory_function_is_returned_and_called_by_the_runner(self):
        path = self.write('callables.py', CALLABLES)
        self.assertEqual(resolve_simulation_class(f'{path}:factory').__name__, 'factory')
        self.assertEqual(type(_load_simulation(f'{path}:factory')).__name__, 'Sim')

    def test_the_runner_reports_a_callable_instance_that_fails(self):
        path = self.write('callables.py', CALLABLES)
        with self.assertRaises(SystemExit) as ctx:
            _load_simulation(f'{path}:INSTANCE')
        self.assertEqual(ctx.exception.code, 1)

    def test_the_runner_instantiates_the_resolved_class(self):
        path = self.write('one.py', ONE_CLASS)
        sim = _load_simulation(path)
        self.assertEqual(type(sim).__name__, 'OneSim')
        self.assertEqual(type(sim).__init__.__globals__['COUNT'], [1])
