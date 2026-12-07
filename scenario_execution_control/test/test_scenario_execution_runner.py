#!/usr/bin/env python
# Copyright (C) 2026 Florian Mirus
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

import sys

import pexpect

from scenario_execution_control.application_runner import ApplicationRunner
from scenario_execution_control.scenario_execution_runner import ScenarioExecutionRunner


class RecordingRunner(ScenarioExecutionRunner):

    def __init__(self):
        super().__init__(lambda _: None, lambda _: None)
        self.cmdline = None

    def execute(self, cmdline, env=None, cwd=None):
        self.cmdline = cmdline
        return True


def test_output_dir_is_passed_as_separate_arguments():
    runner = RecordingRunner()
    runner.execute_scenario("/scenarios/test.osc", "/tmp/out")
    assert runner.cmdline[-4:] == ["-p", "scenario:=/scenarios/test.osc", "-p", "output_dir:=/tmp/out"]


def test_empty_output_dir_adds_no_arguments():
    runner = RecordingRunner()
    runner.execute_scenario("/scenarios/test.osc", "")
    assert runner.cmdline[-2:] == ["-p", "scenario:=/scenarios/test.osc"]
    assert "" not in runner.cmdline


def test_start_process_keeps_arguments_with_spaces():
    runner = ApplicationRunner(lambda _: None, lambda _: None)
    process = runner.start_process(
        [sys.executable, "-c", "import sys; print(sys.argv[1:])", "scenario:=/my scenarios/test.osc"],
        lambda _: None)
    process.expect(pexpect.EOF)
    assert "['scenario:=/my scenarios/test.osc']" in process.before
