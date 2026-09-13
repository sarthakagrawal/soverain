from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from .models import RunRequest, RunResult, SourceDocument


SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS documents (
    sha256 TEXT PRIMARY KEY,
    citation TEXT NOT NULL,
    authority TEXT NOT NULL,
    payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_citation ON documents(citation);
CREATE TABLE IF NOT EXISTS document_aliases (
    citation TEXT PRIMARY KEY COLLATE NOCASE,
    sha256 TEXT NOT NULL REFERENCES documents(sha256)
);
CREATE TABLE IF NOT EXISTS provisions (
    document_sha256 TEXT NOT NULL REFERENCES documents(sha256),
    provision_id TEXT NOT NULL,
    provision_key TEXT NOT NULL,
    heading TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    span_id TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (document_sha256, provision_id)
);
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    request_json TEXT NOT NULL,
    result_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS changes (
    run_id TEXT NOT NULL REFERENCES runs(id),
    change_id TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY (run_id, change_id)
);
"""


class Store:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.executescript(SCHEMA)
            columns = {row[1] for row in connection.execute("PRAGMA table_info(runs)")}
            if "error" not in columns:
                connection.execute("ALTER TABLE runs ADD COLUMN error TEXT")

    def connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.db_path)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    def save_document(self, document: SourceDocument) -> None:
        payload = document.model_dump_json()
        with self.connect() as connection:
            connection.execute(
                "INSERT OR IGNORE INTO documents(sha256, citation, authority, payload) VALUES (?, ?, ?, ?)",
                (document.sha256, document.citation, document.authority.value, payload),
            )
            connection.execute(
                "INSERT OR REPLACE INTO document_aliases(citation, sha256) VALUES (?, ?)",
                (document.citation, document.sha256),
            )

    def find_document(self, citation: str) -> SourceDocument | None:
        with self.connect() as connection:
            row = connection.execute(
                """SELECT documents.payload
                   FROM document_aliases
                   JOIN documents USING (sha256)
                   WHERE document_aliases.citation = ? COLLATE NOCASE
                   LIMIT 1""",
                (citation,),
            ).fetchone()
        return SourceDocument.model_validate_json(row["payload"]) if row else None

    def save_provisions(self, document_sha256: str, provisions: list[dict[str, object]]) -> None:
        with self.connect() as connection:
            connection.executemany(
                """INSERT OR REPLACE INTO provisions(
                       document_sha256, provision_id, provision_key, heading, sequence, span_id, text
                   ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        document_sha256,
                        item["provision_id"],
                        item["key"],
                        item["heading"],
                        item["sequence"],
                        item["span_id"],
                        item["text"],
                    )
                    for item in provisions
                ],
            )

    def create_run(self, run_id: str, request: RunRequest) -> None:
        with self.connect() as connection:
            connection.execute(
                "INSERT INTO runs(id, status, request_json) VALUES (?, 'running', ?)",
                (run_id, request.model_dump_json()),
            )

    def save_result(self, result: RunResult) -> None:
        with self.connect() as connection:
            connection.execute(
                "UPDATE runs SET status = ?, result_json = ? WHERE id = ?",
                (result.status, result.model_dump_json(), result.id),
            )
            connection.execute("DELETE FROM changes WHERE run_id = ?", (result.id,))
            connection.executemany(
                "INSERT INTO changes(run_id, change_id, sequence, payload) VALUES (?, ?, ?, ?)",
                [
                    (result.id, change.id, change.sequence, change.model_dump_json())
                    for change in result.changes
                ],
            )

    def fail_run(self, run_id: str, error: str) -> None:
        with self.connect() as connection:
            connection.execute(
                "UPDATE runs SET status = 'failed', error = ? WHERE id = ?",
                (error, run_id),
            )

    def get_result(self, run_id: str) -> RunResult | None:
        with self.connect() as connection:
            row = connection.execute(
                "SELECT result_json FROM runs WHERE id = ?", (run_id,)
            ).fetchone()
        if not row or not row["result_json"]:
            return None
        return RunResult.model_validate_json(row["result_json"])

    def get_request(self, run_id: str) -> RunRequest | None:
        with self.connect() as connection:
            row = connection.execute(
                "SELECT request_json FROM runs WHERE id = ?", (run_id,)
            ).fetchone()
        return RunRequest.model_validate_json(row["request_json"]) if row else None

    def latest_judgment_run_id(self) -> str | None:
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id, result_json FROM runs WHERE result_json IS NOT NULL ORDER BY created_at DESC"
            ).fetchall()
        for row in rows:
            result = RunResult.model_validate_json(row["result_json"])
            if any(change.label_judgment_pending for change in result.changes):
                return row["id"]
        return None

    def list_runs(self, limit: int = 20) -> list[dict[str, str]]:
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id, status, request_json, created_at FROM runs ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "status": row["status"],
                "created_at": row["created_at"],
                "mode": json.loads(row["request_json"])["mode"],
            }
            for row in rows
        ]
