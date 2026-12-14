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


if __name__ == "__main__":
    unittest.main()
