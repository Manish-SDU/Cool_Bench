import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import bench


class BenchLauncherTests(unittest.TestCase):
    def test_missing_build_fails_before_starting_a_server(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(bench, "ROOT", Path(directory)), patch("server.app.BenchServer") as server:
                with self.assertRaisesRegex(FileNotFoundError, "complete Windows bench ZIP"):
                    bench.run_app(open_browser=False)
                server.assert_not_called()

    def test_app_checks_loopback_readiness_before_opening_browser_and_shuts_down(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "dist").mkdir()
            (root / "dist" / "index.html").write_text("app", encoding="utf-8")
            server = Mock(server_port=8876)
            thread = Mock()
            thread.join.side_effect = [KeyboardInterrupt, None]
            response = Mock()
            response.__enter__ = Mock(return_value=SimpleNamespace(status=200))
            response.__exit__ = Mock(return_value=False)
            opener = Mock()
            opener.open.return_value = response
            with patch.object(bench, "ROOT", root), patch("server.app.BenchServer") as server_type, \
                    patch.object(bench.threading, "Thread", return_value=thread), \
                    patch.object(bench, "build_opener", return_value=opener), \
                    patch.object(bench.webbrowser, "open") as browser:
                server_type.return_value.__enter__.return_value = server
                browser.side_effect = lambda url: opener.open.assert_called_once_with(url + "/api/health", timeout=5) or True
                bench.run_app(8876)
                self.assertEqual(server_type.call_args.args[0], ("127.0.0.1", 8876))
                browser.assert_called_once_with("http://127.0.0.1:8876")
                server.shutdown.assert_called_once()

    def test_setup_installs_requirements_in_an_isolated_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            python = Path(directory) / "python.exe"
            with patch.object(bench, "adapter_python", return_value=python), \
                    patch.object(bench.venv, "EnvBuilder") as builder, \
                    patch.object(bench.subprocess, "run") as run:
                bench.setup_adapter()
                builder.assert_called_once_with(with_pip=True)
                self.assertEqual(run.call_args.args[0], [
                    str(python), "-m", "pip", "install", "-r", str(bench.ROOT / "adapter" / "requirements.txt"),
                ])
                self.assertTrue(run.call_args.kwargs["check"])

    def test_adapter_requires_setup_and_passes_host_without_a_shell(self):
        with tempfile.TemporaryDirectory() as directory:
            python = Path(directory) / "python.exe"
            with patch.object(bench, "adapter_python", return_value=python), patch.object(bench.subprocess, "run") as run:
                with self.assertRaisesRegex(FileNotFoundError, "option 2"):
                    bench.run_adapter("127.0.0.1")
                python.touch()
                for host in ("", "--fake", "host --fake"):
                    with self.assertRaises(ValueError):
                        bench.run_adapter(host)
                run.assert_not_called()
                bench.run_adapter("192.0.2.1")
                self.assertEqual(run.call_args.args[0], [
                    str(python), str(bench.ROOT / "adapter" / "marks_adapter.py"), "--host", "192.0.2.1",
                ])
                self.assertTrue(run.call_args.kwargs["check"])
                self.assertNotIn("shell", run.call_args.kwargs)

    def test_connected_startup_sets_up_missing_dependencies_without_manual_steps(self):
        with tempfile.TemporaryDirectory() as directory:
            python = Path(directory) / "python.exe"
            with patch.object(bench, "adapter_python", return_value=python), \
                    patch.object(bench, "setup_adapter") as setup, \
                    patch.object(bench, "run_app") as app:
                bench.run_connected_app("192.0.2.1", 8879, False)
                setup.assert_called_once()
                app.assert_called_once_with(8879, False, adapter_host="192.0.2.1")
            python.touch()
            for returncode in (0, 1):
                with self.subTest(returncode=returncode), \
                        patch.object(bench, "adapter_python", return_value=python), \
                        patch.object(bench.subprocess, "run", return_value=SimpleNamespace(returncode=returncode)), \
                        patch.object(bench, "setup_adapter") as setup, \
                        patch.object(bench, "run_app"):
                    bench.run_connected_app("127.0.0.1")
                    self.assertEqual(setup.call_count, returncode)

    def test_combined_app_owns_adapter_lifetime_and_uses_matching_service_port(self):
        for exited in (False, True):
            with self.subTest(exited=exited), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                (root / "dist").mkdir()
                (root / "dist" / "index.html").write_text("app", encoding="utf-8")
                server = Mock(server_port=8879)
                thread = Mock()
                if not exited:
                    thread.join.side_effect = [KeyboardInterrupt, None]
                adapter = Mock()
                adapter.poll.return_value = 7 if exited else None
                opener = Mock()
                opener.open.return_value.__enter__ = Mock(return_value=SimpleNamespace(status=200))
                opener.open.return_value.__exit__ = Mock(return_value=False)
                with patch.object(bench, "ROOT", root), patch("server.app.BenchServer") as server_type, \
                        patch.object(bench.threading, "Thread", return_value=thread), \
                        patch.object(bench, "build_opener", return_value=opener), \
                        patch.object(bench.subprocess, "Popen", return_value=adapter) as spawn, \
                        patch.object(bench.webbrowser, "open", return_value=True) as browser:
                    server_type.return_value.__enter__.return_value = server
                    if exited:
                        with self.assertRaisesRegex(RuntimeError, "exit code 7"):
                            bench.run_app(8879, adapter_host="192.0.2.1")
                    else:
                        bench.run_app(8879, adapter_host="192.0.2.1")
                        adapter.terminate.assert_called_once()
                        adapter.wait.assert_called_once_with(timeout=5)
                    self.assertEqual(spawn.call_args.args[0][-4:], [
                        "--host", "192.0.2.1", "--service", "http://127.0.0.1:8879/api/telemetry",
                    ])
                    self.assertNotIn("shell", spawn.call_args.kwargs)
                    browser.assert_called_once_with("http://127.0.0.1:8879?mode=LIVE")
                    server.shutdown.assert_called_once()

    def test_simulator_host_prompt_has_a_working_default_and_rejects_urls(self):
        with patch("builtins.input", return_value=""):
            self.assertEqual(bench.controller_host(None), "127.0.0.1")
        for value in ("http://127.0.0.1", "host --fake", "--fake", ""):
            with self.assertRaises(ValueError):
                bench.controller_host(value)


if __name__ == "__main__":
    unittest.main()
