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


def run_app(port: int = 8765, open_browser: bool = True) -> None:
    from server.app import BenchServer

    if not (ROOT / "dist" / "index.html").is_file():
        raise FileNotFoundError("The app build is missing. Extract the complete Windows bench ZIP, or run npm ci and npm run build in a source checkout.")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    with BenchServer(("127.0.0.1", port), ROOT / "data" / "runs", ROOT / "dist",
                     ROOT / "config" / "acceptance.local.json") as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            url = f"http://127.0.0.1:{server.server_port}"
            with build_opener(ProxyHandler({})).open(url + "/api/health", timeout=5) as response:
                if response.status != 200:
                    raise RuntimeError("The local evidence service did not become ready.")
            print(f"\nCOOL-BENCH is ready: {url}\nKeep this window open. Ctrl+C stops the app.\n"
                  "Real evidence stays in data\\runs\\results.sqlite3. Do not expose this service to the internet.", flush=True)
            if open_browser and not webbrowser.open(url):
                print(f"The browser could not be opened automatically. Open {url} manually.", flush=True)
            worker.join()
        except KeyboardInterrupt:
            print("\nStopping COOL-BENCH. Interrupted tests are not passes.")
        finally:
            server.shutdown()
            worker.join()


def setup_adapter() -> None:
    python = adapter_python()
    if not python.is_file():
        venv.EnvBuilder(with_pip=True).create(ROOT / ".venv")
    subprocess.run([str(python), "-m", "pip", "install", "-r", str(ROOT / "adapter" / "requirements.txt")],
                   cwd=ROOT, check=True)
    print("Adapter environment ready. Start the app, then open a second menu and choose 3.")


def run_adapter(host: str | None = None) -> None:
    python = adapter_python()
    if not python.is_file():
        raise FileNotFoundError("Run menu option 2 (Set up controller adapter) once before using live telemetry.")
    host = host if host is not None else input("Verified controller IP/hostname (127.0.0.1 for simulator): ").strip()
    if not host or host.startswith("-") or any(char.isspace() for char in host):
        raise ValueError("Enter one controller IP address or hostname, not a URL or command.")
    print("Read-only adapter: unit 255, address offset -1, big word order, bar(a). Verify with Marks first.\n"
          "Tests remain locked without a genuinely approved local setup. Ctrl+C stops publishing.", flush=True)
    subprocess.run([str(python), str(ROOT / "adapter" / "marks_adapter.py"), "--host", host],
                   cwd=ROOT, check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", nargs="?", choices=("app", "setup", "adapter"))
    parser.add_argument("--host")
    parser.add_argument("--port", type=int, default=8765, help="local app port; the adapter defaults to service port 8765")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.exit(1, "Python 3.11 or newer is required.\n")
    action = args.action
    if action is None:
        print("\nCOOL-BENCH\n1. Start local app (mock or approved live)\n"
              "2. Set up controller adapter (first time; internet required)\n"
              "3. Start read-only controller adapter (second window)\n0. Exit")
        choice = input("Choose: ").strip()
        if choice == "0":
            return 0
        if choice not in {"1", "2", "3"}:
            parser.exit(1, "Choose 1, 2, 3 or 0.\n")
        action = {"1": "app", "2": "setup", "3": "adapter"}[choice]
    try:
        if action == "app":
            run_app(args.port, not args.no_browser)
        elif action == "setup":
            setup_adapter()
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
