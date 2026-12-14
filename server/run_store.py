import json
import logging
import sqlite3
import uuid
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

LOG = logging.getLogger("cool_bench")
STATUSES = {"RUNNING", "PASS", "FAIL", "ERROR", "ABORTED"}


def timestamp(value: Any) -> datetime:
    if not isinstance(value, str):
        raise ValueError("Expected a timezone-aware timestamp.")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include its timezone.")
    return parsed


def run_id(value: str) -> str:
    try:
        parsed = uuid.UUID(value)
    except (ValueError, AttributeError) as exc:
        raise ValueError("Run ID must be a UUID.") from exc
    if str(parsed) != value:
        raise ValueError("Use a canonical lowercase UUID.")
    return value


class Store:
    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.directory.mkdir(parents=True, exist_ok=True)
        self.database = self.directory / "results.sqlite3"
        with closing(self._connect()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute("""
                CREATE TABLE IF NOT EXISTS runs (
                    run_id TEXT PRIMARY KEY,
                    scenario TEXT NOT NULL,
                    mode TEXT NOT NULL CHECK (mode IN ('MOCK', 'LIVE')),
                    operator TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT,
                    status TEXT NOT NULL CHECK (status IN ('RUNNING', 'PASS', 'FAIL', 'ERROR', 'ABORTED')),
                    reason TEXT NOT NULL,
                    official_acceptance INTEGER NOT NULL CHECK (official_acceptance = 0),
                    evidence_json TEXT NOT NULL
                )
            """)
            connection.execute("CREATE INDEX IF NOT EXISTS runs_started_at ON runs (started_at DESC)")
            connection.execute("CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            imported = connection.execute("SELECT value FROM metadata WHERE key = ?", ("legacy_json_imported",)).fetchone()
            if imported is None:
                for path in sorted(self.directory.glob("*.json")):
                    candidate = self._prepare(json.loads(path.read_text(encoding="utf-8")))
                    if path.stem != candidate["run_id"]:
                        raise ValueError(f"Legacy filename does not match its run ID: {path.name}.")
                    try:
                        old = self._get(connection, candidate["run_id"])
                    except FileNotFoundError:
                        self._write(connection, candidate)
                    else:
                        if old != candidate:
                            raise ValueError(f"Conflicting legacy evidence: {path.name}.")
                connection.execute("INSERT INTO metadata (key, value) VALUES (?, ?)", ("legacy_json_imported", "1"))
        self.recover()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA synchronous = FULL")
        return connection

    def _get(self, connection: sqlite3.Connection, identifier: str) -> dict[str, Any]:
        row = connection.execute("SELECT evidence_json FROM runs WHERE run_id = ?", (identifier,)).fetchone()
        if row is None:
            raise FileNotFoundError(identifier)
        return json.loads(row["evidence_json"])

    def _write(self, connection: sqlite3.Connection, value: dict[str, Any]) -> None:
        evidence = json.dumps(value, ensure_ascii=True, allow_nan=False)
        connection.execute("""
            INSERT INTO runs (run_id, scenario, mode, operator, started_at, ended_at,
                              status, reason, official_acceptance, evidence_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(run_id) DO UPDATE SET
                ended_at = excluded.ended_at, status = excluded.status,
                reason = excluded.reason, official_acceptance = excluded.official_acceptance,
                evidence_json = excluded.evidence_json
        """, (value["run_id"], value["scenario"], value["mode"], value["operator"],
              value["started_at"], value["ended_at"], value["status"], value["reason"],
              0, evidence))

    def _prepare(self, value: Any) -> dict[str, Any]:
        if not isinstance(value, dict):
            raise ValueError("Run must be an object.")
        for key in ("run_id", "operator", "workflow_version", "reason"):
            if not isinstance(value.get(key), str) or not value[key].strip():
                raise ValueError(f"Missing run field: {key}.")
        run_id(value["run_id"])
        if value.get("scenario") not in {"T01", "T02", "T03", "F01"} or value.get("mode") not in {"MOCK", "LIVE"}:
            raise ValueError("Unknown scenario or mode.")
        if value.get("status") not in STATUSES:
            raise ValueError("Unknown run status.")
        started = timestamp(value.get("started_at"))
        if value["status"] != "RUNNING":
            if timestamp(value.get("ended_at")) < started:
                raise ValueError("Run cannot end before it starts.")
        elif value.get("ended_at") is not None:
            raise ValueError("Running evidence cannot have an end timestamp.")
        if not isinstance(value.get("config"), dict):
            raise ValueError("Run requires its immutable configuration.")
        for key in ("samples", "checks", "events"):
            if not isinstance(value.get(key), list):
                raise ValueError(f"Run requires a {key} array.")
        candidate = dict(value)
        candidate["official_acceptance"] = False
        return candidate

    def recover(self) -> None:
        with closing(self._connect()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            rows = connection.execute("SELECT evidence_json FROM runs WHERE status = ?", ("RUNNING",)).fetchall()
            for row in rows:
                value = json.loads(row["evidence_json"])
                value.update(status="ABORTED", official_acceptance=False,
                             ended_at=datetime.now(timezone.utc).isoformat(),
                             reason="Local service restarted before this run completed.")
                value["events"].append({"at": value["ended_at"], "stage": "COMPLETE", "message": value["reason"]})
                self._write(connection, value)
                LOG.warning("Recovered interrupted run %s as ABORTED", value["run_id"])

    def get(self, identifier: str) -> dict[str, Any]:
        identifier = run_id(identifier)
        with closing(self._connect()) as connection:
            return self._get(connection, identifier)

    def summaries(self) -> list[dict[str, Any]]:
        with closing(self._connect()) as connection:
            rows = connection.execute("""
                SELECT run_id, scenario, mode, operator, started_at, ended_at, status,
                       reason, official_acceptance FROM runs ORDER BY started_at DESC
            """).fetchall()
            return [{**dict(row), "official_acceptance": bool(row["official_acceptance"])} for row in rows]

    def save(self, value: Any) -> dict[str, Any]:
        candidate = self._prepare(value)
        with closing(self._connect()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            try:
                old = self._get(connection, candidate["run_id"])
            except FileNotFoundError:
                old = None
            if old is not None:
                for key in ("scenario", "mode", "operator", "started_at", "workflow_version", "config"):
                    if old[key] != candidate[key]:
                        raise ValueError(f"Run configuration is immutable: {key}.")
                if old["status"] != "RUNNING":
                    if old != candidate:
                        raise ValueError("Completed evidence cannot be overwritten.")
                    return old
            self._write(connection, candidate)
        return candidate

    def abort(self, identifier: str, reason: str) -> dict[str, Any]:
        identifier = run_id(identifier)
        with closing(self._connect()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            value = self._get(connection, identifier)
            if value["status"] == "RUNNING":
                value.update(status="ABORTED", reason=reason, ended_at=datetime.now(timezone.utc).isoformat(), official_acceptance=False)
                value["events"].append({"at": value["ended_at"], "stage": "COMPLETE", "message": reason})
                self._write(connection, value)
            return value

    def delete_mock(self, identifiers: Any) -> list[str]:
        if not isinstance(identifiers, list) or not identifiers:
            raise ValueError("Select at least one completed mock run.")
        if any(not isinstance(identifier, str) for identifier in identifiers):
            raise ValueError("Run IDs must be strings.")
        for identifier in identifiers:
            run_id(identifier)
        if len(set(identifiers)) != len(identifiers):
            raise ValueError("Select each run only once.")
        with closing(self._connect()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            for identifier in identifiers:
                value = self._get(connection, identifier)
                if value["mode"] != "MOCK" or value["status"] not in STATUSES - {"RUNNING"}:
                    raise ValueError("Only completed mock runs can be deleted. Live and active evidence is protected.")
            connection.executemany("DELETE FROM runs WHERE run_id = ?", [(identifier,) for identifier in identifiers])
        LOG.info("Deleted %s completed mock run(s)", len(identifiers))
        return identifiers
