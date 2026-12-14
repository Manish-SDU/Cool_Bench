"""Windows bench menu: local app, isolated adapter setup, and read-only publishing."""

import argparse
import logging
import subprocess
import sys
import threading
import venv
import webbrowser
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent


def adapter_python() -> Path:
    return ROOT / ".venv" / ("Scripts" if sys.platform == "win32" else "bin") / ("python.exe" if sys.platform == "win32" else "python")


def run_app(port: int = 8765, open_browser: bool = True, adapter_host: str | None = None) -> None:
    from server.app import BenchServer

    if not (ROOT / "dist" / "index.html").is_file():
        raise FileNotFoundError("The app build is missing. Extract the complete Windows bench ZIP, or run npm ci and npm run build in a source checkout.")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    with BenchServer(("127.0.0.1", port), ROOT / "data" / "runs", ROOT / "dist",
                     ROOT / "config" / "acceptance.local.json") as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        adapter = None
        try:
            url = f"http://127.0.0.1:{server.server_port}"
            with build_opener(ProxyHandler({})).open(url + "/api/health", timeout=5) as response:
                if response.status != 200:
                    raise RuntimeError("The local evidence service did not become ready.")
            print(f"\nCOOL-BENCH is ready: {url}\nKeep this window open. Ctrl+C stops the app.\n"
                  "Real evidence stays in data\\runs\\results.sqlite3. Do not expose this service to the internet.", flush=True)
            if adapter_host is not None:
                adapter = subprocess.Popen(
                    [str(adapter_python()), str(ROOT / "adapter" / "marks_adapter.py"),
                     "--host", adapter_host, "--service", url + "/api/telemetry"],
                    cwd=ROOT,
                )
            browser_url = url + ("?mode=LIVE" if adapter_host is not None else "")
            if open_browser and not webbrowser.open(browser_url):
                print(f"The browser could not be opened automatically. Open {browser_url} manually.", flush=True)
            if adapter is None:
                worker.join()
            else:
                while worker.is_alive():
                    code = adapter.poll()
                    if code is not None:
                        raise RuntimeError(f"The controller adapter stopped (exit code {code}). See its error above.")
                    worker.join(timeout=0.25)
        except KeyboardInterrupt:
            print("\nStopping COOL-BENCH. Interrupted tests are not passes.")
        finally:
            try:
                if adapter is not None and adapter.poll() is None:
                    adapter.terminate()
                    try:
                        adapter.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        adapter.kill()
                        adapter.wait()
            finally:
                server.shutdown()
                worker.join()


def setup_adapter() -> None:
    python = adapter_python()
    if not python.is_file():
        venv.EnvBuilder(with_pip=True).create(ROOT / ".venv")
    subprocess.run([str(python), "-m", "pip", "install", "-r", str(ROOT / "adapter" / "requirements.txt")],
                   cwd=ROOT, check=True)
    print("Adapter environment ready. Option 4 starts the app and adapter together.")


def controller_host(host: str | None) -> str:
    if host is None:
        host = input("Controller IP/hostname (Enter for simulator at 127.0.0.1): ").strip() or "127.0.0.1"
    if not host or host.startswith("-") or any(char.isspace() for char in host) or "/" in host or "\\" in host:
        raise ValueError("Enter one controller IP address or hostname, not a URL or command.")
    return host


def run_connected_app(host: str | None = None, port: int = 8765, open_browser: bool = True) -> None:
    host = controller_host(host)
    python = adapter_python()
    if not python.is_file():
        setup_adapter()
    else:
        probe = subprocess.run([str(python), "-c", "import pymodbus"], cwd=ROOT, check=False)
        if probe.returncode != 0:
            print("Adapter dependency check failed; repairing the adapter environment.", flush=True)
            setup_adapter()
    run_app(port, open_browser, adapter_host=host)


def run_adapter(host: str | None = None) -> None:
    python = adapter_python()
    if not python.is_file():
        raise FileNotFoundError("Run menu option 2 (Set up controller adapter) once before using live telemetry.")
    host = controller_host(host)
    print("Read-only adapter: unit 255, address offset -1, big word order, bar(a). Verify with Marks first.\n"
          "Tests are open when fresh telemetry arrives; results are not physical acceptance. Ctrl+C stops publishing.", flush=True)
    subprocess.run([str(python), str(ROOT / "adapter" / "marks_adapter.py"), "--host", host],
                   cwd=ROOT, check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", nargs="?", choices=("app", "setup", "adapter", "connect"))
    parser.add_argument("--host")
    parser.add_argument("--port", type=int, default=8765, help="local app port; the adapter defaults to service port 8765")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.exit(1, "Python 3.11 or newer is required.\n")
    action = args.action
    if action is None:
        print("\nCOOL-BENCH\n1. Start local app (mock or controller tests)\n"
              "2. Set up controller adapter (first time; internet required)\n"
              "3. Start read-only controller adapter (second window)\n"
              "4. Start app + controller adapter together (recommended)\n0. Exit")
        choice = input("Choose: ").strip()
        if choice == "0":
            return 0
        if choice not in {"1", "2", "3", "4"}:
            parser.exit(1, "Choose 1, 2, 3, 4 or 0.\n")
        action = {"1": "app", "2": "setup", "3": "adapter", "4": "connect"}[choice]
    try:
        if action == "app":
            run_app(args.port, not args.no_browser)
        elif action == "setup":
            setup_adapter()
        elif action == "connect":
            run_connected_app(args.host, args.port, not args.no_browser)
        else:
            run_adapter(args.host)
    except KeyboardInterrupt:
        print("\nStopped by operator.")
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"\nCOOL-BENCH could not complete {action}: {exc}\n"
              "For an occupied port, open the existing local app or stop its own terminal first. "
              "Do not close unrelated processes. See docs\\bench-guide.md.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
