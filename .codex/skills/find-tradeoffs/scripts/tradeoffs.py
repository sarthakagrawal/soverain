#!/usr/bin/env python3
"""Deterministic, linted, Git-committed storage for find-tradeoffs."""

from __future__ import annotations

import argparse
import base64
import contextlib
import csv
import datetime as dt
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from typing import Any, Callable, Iterable, Iterator, Optional, Sequence
from urllib.parse import urlparse


STORE_NAME = "genAI-tradeoffs"
SCHEMA_VERSION = 1
CSV_FIELDS = [
    "identified_at",
    "slug",
    "name",
    "synopsis",
    "analysis_link",
    "kinds",
    "human_comments",
    "user_found_analysis_useful",
    "user_agreed_top_line_recommendation",
    "user_agreed_all_assumptions",
    "plan_requested",
    "plan_link",
]
BOOL_STATES = {"", "True", "False"}
EXPERTISE = {
    "software-engineering": "Software engineering",
    "statistics": "Statistics",
    "logic": "Logic",
    "probability": "Probability",
    "type-theory": "Type theory",
    "programming-languages-theory": "Theory of programming languages",
    "design-theory": "Design theory",
    "practical-design": "Practical design",
}
ORIGINS = {"direct-human", "indirect-human", "agent"}
DEFAULT_KINDS = [
    ("build-cost", "Cost to build", "Money, time, labor, opportunity cost, and resources required to build the change."),
    ("builder-developer-experience", "Builder developer experience", "Effects on the user's personal developer experience while building this project."),
    ("customer-developer-experience", "Customer developer experience", "Effects on customer developers who adopt, integrate, debug, operate, or extend the project."),
    ("maintenance-cost", "Cost to maintain", "Ongoing money, time, labor, operational burden, migration work, and support cost."),
    ("mathematical-formal-guarantees", "Mathematical and formal guarantees", "Changes to provable properties, invariants, soundness, completeness, and formal or type-level guarantees."),
    ("non-source-code-implementation-cost", "Non-source-code implementation cost", "Cost of distributing, operating, governing, training for, or supporting additions other than shared source code."),
    ("proxy-goals", "Proxy goals", "Changes to identified proxy goals, their measurement, and their alignment with the ultimate goal."),
    ("reliability", "Reliability", "Changes to availability, fault tolerance, recovery, consistency, failure correctness, and operational predictability."),
    ("security", "Security", "Changes to threats, attack surface, confidentiality, integrity, authorization, privacy, and abuse resistance."),
    ("ultimate-goal", "Ultimate goal", "Changes to the project's ultimate goal, including scope shifts and optimization of a different objective."),
    ("user-experience", "User experience", "Changes to usability, accessibility, comprehension, trust, effort, satisfaction, and user outcomes."),
]
DEFAULT_KIND_IDS = {item[0] for item in DEFAULT_KINDS}
META_RE = re.compile(r"<!-- find-tradeoffs-metadata-v1: ([A-Za-z0-9_-]+) -->")
FOLLOWUP_HEADING = "\n## Follow-up additions\n"
LOG_HEADING = "\n## Question and revision log\n"


class TradeoffsError(RuntimeError):
    """A validation or transactional error suitable for the caller."""


def now_utc() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def text(value: Any, field: str, one_line: bool = False) -> str:
    if not isinstance(value, str) or not value.strip():
        raise TradeoffsError(f"{field} must be a non-empty string")
    result = value.strip()
    if one_line and ("\n" in result or "\r" in result):
        raise TradeoffsError(f"{field} must be one line")
    return result


def verbatim_text(value: Any, field: str, one_line: bool = False) -> str:
    if not isinstance(value, str) or not value.strip():
        raise TradeoffsError(f"{field} must be a non-empty string")
    if one_line and ("\n" in value or "\r" in value):
        raise TradeoffsError(f"{field} must be one line")
    return value


def string_list(value: Any, field: str, nonempty: bool = True) -> list[str]:
    if not isinstance(value, list) or (nonempty and not value):
        raise TradeoffsError(f"{field} must be a{' non-empty' if nonempty else ''} list")
    result = [text(item, f"{field}[{index}]") for index, item in enumerate(value)]
    if len(result) != len(set(result)):
        raise TradeoffsError(f"{field} must not contain duplicates")
    return result


def validate_slug(value: Any, field: str = "slug") -> str:
    result = text(value, field, True)
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)+", result):
        raise TradeoffsError(f"{field} must be lower-case hyphenated words")
    return result


def validate_kind_id(value: Any, field: str = "kind id") -> str:
    result = text(value, field, True)
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", result):
        raise TradeoffsError(f"{field} must be a lower-case kebab-case identifier")
    return result


def validate_timestamp(value: Any, field: str) -> str:
    result = text(value, field, True)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", result):
        raise TradeoffsError(f"{field} must be an RFC 3339 UTC timestamp ending in Z")
    try:
        dt.datetime.strptime(result, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError as exc:
        raise TradeoffsError(f"{field} is not a valid timestamp") from exc
    return result


def validate_https(value: Any, field: str) -> str:
    result = text(value, field, True)
    parsed = urlparse(result)
    if parsed.scheme != "https" or not parsed.netloc:
        raise TradeoffsError(f"{field} must be an HTTPS URL")
    return result


def one_sentence(value: Any, field: str) -> str:
    result = text(value, field, True)
    if not re.fullmatch(r"[^.!?]+[.!?]", result):
        raise TradeoffsError(f"{field} must be exactly one sentence ending in punctuation")
    return result


def compact_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def pretty_json(value: Any) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")


def reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise TradeoffsError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def parse_json(raw: bytes, label: str) -> Any:
    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=reject_duplicate_keys)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise TradeoffsError(f"invalid UTF-8 JSON in {label}: {exc}") from exc


def load_input(path_value: str, suffix: str) -> bytes:
    path = Path(path_value).expanduser()
    if path.is_symlink():
        raise TradeoffsError(f"input may not be a symlink: {path}")
    path = path.resolve(strict=True)
    if not path.is_file() or path.suffix.lower() != suffix:
        raise TradeoffsError(f"input must be a regular {suffix} file: {path}")
    return path.read_bytes()


def git(root: Path, args: Sequence[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(
        ["git", "-C", str(root), *args],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if check and proc.returncode:
        detail = proc.stderr.strip() or proc.stdout.strip()
        raise TradeoffsError(f"git {' '.join(args)} failed: {detail}")
    return proc


def project_root(raw: str) -> Path:
    supplied = Path(raw).expanduser().resolve(strict=True)
    if not supplied.is_dir():
        supplied = supplied.parent
    proc = git(supplied, ["rev-parse", "--show-toplevel"], False)
    if proc.returncode:
        raise TradeoffsError("--project must be inside an existing Git worktree")
    root = Path(proc.stdout.strip()).resolve(strict=True)
    try:
        supplied.relative_to(root)
    except ValueError as exc:
        raise TradeoffsError("--project resolved outside its Git worktree") from exc
    return root


def store_path(root: Path, *parts: str) -> Path:
    base = root / STORE_NAME
    path = base.joinpath(*parts)
    cursor = path if path.exists() else path.parent
    while not cursor.exists() and cursor != root:
        cursor = cursor.parent
    if cursor.resolve(strict=True) != root and root not in cursor.resolve(strict=True).parents:
        raise TradeoffsError(f"managed path escapes the project: {path}")
    if path.is_symlink():
        raise TradeoffsError(f"managed paths may not be symlinks: {path}")
    return path


@contextlib.contextmanager
def repository_lock(root: Path, exclusive: bool) -> Iterator[None]:
    digest = hashlib.sha256(str(root).encode("utf-8")).hexdigest()[:24]
    lock_path = Path(tempfile.gettempdir()) / f"find-tradeoffs-{digest}.lock"
    with lock_path.open("a+b") as handle:
        mode = fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH
        try:
            fcntl.flock(handle.fileno(), mode | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise TradeoffsError("another find-tradeoffs process is using this project") from exc
        try:
            yield
        finally:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def atomic_write(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(temporary)
        raise


def target_status(root: Path, paths: Iterable[Path]) -> str:
    relative = [str(path.relative_to(root)) for path in paths]
    if not relative:
        return ""
    return git(root, ["status", "--porcelain=v1", "--untracked-files=all", "--", *relative]).stdout


def commit_mutation(
    root: Path,
    paths: Sequence[Path],
    message: str,
    mutate: Callable[[], None],
    pre_lint: bool = True,
    pre_allow_pending: bool = False,
    post_allow_pending: bool = False,
) -> Optional[str]:
    unique = sorted(set(paths), key=str)
    dirty = target_status(root, unique)
    if dirty:
        raise TradeoffsError("refusing to overlap pre-existing changes in target paths")
    if pre_lint:
        lint_store(root, pre_allow_pending)
    snapshots: dict[Path, Optional[bytes]] = {
        path: path.read_bytes() if path.is_file() else None for path in unique
    }
    committed = False
    try:
        mutate()
        changed = [
            path
            for path, before in snapshots.items()
            if (path.read_bytes() if path.is_file() else None) != before
        ]
        if not changed:
            return None
        lint_store(root, post_allow_pending)
        relative = [str(path.relative_to(root)) for path in changed]
        git(root, ["add", "-A", "--", *relative])
        git(root, ["commit", "--only", "-m", message, "--", *relative])
        committed = True
        commit_hash = git(root, ["rev-parse", "HEAD"]).stdout.strip()
        if target_status(root, changed):
            raise TradeoffsError("committed targets are unexpectedly dirty")
        return commit_hash
    except BaseException:
        if not committed:
            relative = [str(path.relative_to(root)) for path in unique]
            git(root, ["reset", "-q", "HEAD", "--", *relative], False)
            for path, before in snapshots.items():
                if before is None:
                    if path.is_file():
                        path.unlink()
                else:
                    atomic_write(path, before)
        raise


def default_kinds() -> list[dict[str, str]]:
    return [
        {"id": kind_id, "name": name, "description": description}
        for kind_id, name, description in DEFAULT_KINDS
    ]


def validate_kinds(document: Any) -> list[dict[str, str]]:
    if not isinstance(document, dict) or set(document) != {"schema_version", "kinds"}:
        raise TradeoffsError("kinds_of_tradeoffs.json must contain schema_version and kinds")
    if document["schema_version"] != SCHEMA_VERSION or not isinstance(document["kinds"], list):
        raise TradeoffsError("invalid tradeoff-kind schema")
    kinds: list[dict[str, str]] = []
    ids: set[str] = set()
    names: set[str] = set()
    for index, item in enumerate(document["kinds"]):
        if not isinstance(item, dict) or set(item) != {"id", "name", "description"}:
            raise TradeoffsError(f"kinds[{index}] must contain id, name, and description")
        kind_id = validate_kind_id(item["id"], f"kinds[{index}].id")
        name = text(item["name"], f"kinds[{index}].name", True)
        description = text(item["description"], f"kinds[{index}].description", True)
        if kind_id in ids or name.casefold() in names:
            raise TradeoffsError("kind IDs and names must be unique")
        ids.add(kind_id)
        names.add(name.casefold())
        kinds.append({"id": kind_id, "name": name, "description": description})
    if not DEFAULT_KIND_IDS.issubset(ids):
        raise TradeoffsError("a required canonical tradeoff kind is missing")
    if kinds != sorted(kinds, key=lambda item: item["id"]):
        raise TradeoffsError("tradeoff kinds must be sorted by id")
    return kinds


def read_kinds(root: Path) -> list[dict[str, str]]:
    path = store_path(root, "kinds_of_tradeoffs.json")
    if not path.is_file():
        raise TradeoffsError("missing kinds_of_tradeoffs.json; run init")
    return validate_kinds(parse_json(path.read_bytes(), str(path)))


def kinds_bytes(kinds: list[dict[str, str]]) -> bytes:
    return pretty_json({"schema_version": SCHEMA_VERSION, "kinds": sorted(kinds, key=lambda item: item["id"])})


def normalize_sources(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list) or not value:
        raise TradeoffsError("expert_human_sources must be a non-empty list")
    result: list[dict[str, Any]] = []
    coverage: set[str] = set()
    urls: set[str] = set()
    for source_index, source in enumerate(value):
        prefix = f"expert_human_sources[{source_index}]"
        required = {
            "document_title", "document_url", "human_authored", "authors",
            "expertise_labels", "credential_evidence", "relevance",
        }
        if not isinstance(source, dict) or set(source) != required:
            raise TradeoffsError(f"{prefix} has incorrect fields")
        title_value = text(source["document_title"], f"{prefix}.document_title", True)
        url = validate_https(source["document_url"], f"{prefix}.document_url")
        if url in urls:
            raise TradeoffsError("expert source document URLs must be unique")
        urls.add(url)
        if source["human_authored"] is not True:
            raise TradeoffsError(f"{prefix}.human_authored must be true")
        authors = string_list(source["authors"], f"{prefix}.authors")
        labels = string_list(source["expertise_labels"], f"{prefix}.expertise_labels")
        if set(labels) - set(EXPERTISE):
            raise TradeoffsError(f"{prefix} contains an unknown expertise label")
        raw_credentials = source["credential_evidence"]
        if not isinstance(raw_credentials, list) or not raw_credentials:
            raise TradeoffsError(f"{prefix}.credential_evidence must be non-empty")
        credentials: list[dict[str, Any]] = []
        evidenced: set[str] = set()
        for credential_index, credential in enumerate(raw_credentials):
            field = f"{prefix}.credential_evidence[{credential_index}]"
            expected = {"person", "credential", "recognizing_body", "evidence_url", "expertise_labels"}
            if not isinstance(credential, dict) or set(credential) != expected:
                raise TradeoffsError(f"{field} has incorrect fields")
            person = text(credential["person"], f"{field}.person", True)
            if person not in authors:
                raise TradeoffsError(f"{field}.person must name a document author")
            credential_labels = string_list(credential["expertise_labels"], f"{field}.expertise_labels")
            if set(credential_labels) - set(EXPERTISE):
                raise TradeoffsError(f"{field} contains an unknown expertise label")
            evidenced.update(credential_labels)
            credentials.append({
                "person": person,
                "credential": text(credential["credential"], f"{field}.credential", True),
                "recognizing_body": text(credential["recognizing_body"], f"{field}.recognizing_body", True),
                "evidence_url": validate_https(credential["evidence_url"], f"{field}.evidence_url"),
                "expertise_labels": sorted(credential_labels),
            })
        if not set(labels).issubset(evidenced):
            raise TradeoffsError(f"{prefix} assigns expertise without credential evidence")
        coverage.update(labels)
        result.append({
            "document_title": title_value,
            "document_url": url,
            "human_authored": True,
            "authors": authors,
            "expertise_labels": sorted(labels),
            "credential_evidence": credentials,
            "relevance": text(source["relevance"], f"{prefix}.relevance"),
        })
    missing = set(EXPERTISE) - coverage
    if missing:
        raise TradeoffsError("expert source coverage is missing: " + ", ".join(sorted(missing)))
    return result


def normalize_spec(document: Any, kind_ids: set[str]) -> dict[str, Any]:
    required = {
        "identified_at", "slug", "name", "description", "synopsis", "recommendation",
        "assumptions", "alternatives", "kinds", "goal_and_formal_effects",
        "expert_human_sources", "freeform_analysis_markdown",
    }
    allowed = required | {"schema_version"}
    if not isinstance(document, dict) or set(document) - allowed or required - set(document):
        raise TradeoffsError("tradeoff JSON has missing or unexpected fields")
    if "schema_version" in document and document["schema_version"] != SCHEMA_VERSION:
        raise TradeoffsError("unsupported tradeoff schema_version")
    assumptions_raw = document["assumptions"]
    if not isinstance(assumptions_raw, list) or not assumptions_raw:
        raise TradeoffsError("assumptions must be a non-empty list")
    assumptions: list[dict[str, str]] = []
    assumption_ids: set[str] = set()
    for index, item in enumerate(assumptions_raw):
        if not isinstance(item, dict) or set(item) != {"id", "text"}:
            raise TradeoffsError(f"assumptions[{index}] must contain id and text")
        assumption_id = text(item["id"], f"assumptions[{index}].id", True)
        if not re.fullmatch(r"A[1-9][0-9]*", assumption_id) or assumption_id in assumption_ids:
            raise TradeoffsError("assumption IDs must be unique A1, A2, ... values")
        assumption_ids.add(assumption_id)
        assumptions.append({"id": assumption_id, "text": text(item["text"], f"assumptions[{index}].text")})
    alternatives_raw = document["alternatives"]
    if not isinstance(alternatives_raw, list) or len(alternatives_raw) != 2:
        raise TradeoffsError("alternatives must contain exactly two items")
    alternatives: list[dict[str, Any]] = []
    for index, item in enumerate(alternatives_raw):
        if not isinstance(item, dict) or set(item) != {"name", "description", "if_assumptions_incorrect"}:
            raise TradeoffsError(f"alternatives[{index}] has incorrect fields")
        activates = string_list(item["if_assumptions_incorrect"], f"alternatives[{index}].if_assumptions_incorrect")
        if set(activates) - assumption_ids:
            raise TradeoffsError(f"alternatives[{index}] cites an unknown assumption")
        alternatives.append({
            "name": text(item["name"], f"alternatives[{index}].name", True),
            "description": text(item["description"], f"alternatives[{index}].description"),
            "if_assumptions_incorrect": activates,
        })
    kinds = sorted(string_list(document["kinds"], "kinds"))
    if set(kinds) - kind_ids:
        raise TradeoffsError("all tradeoff kinds must already exist in kinds_of_tradeoffs.json")
    effects = document["goal_and_formal_effects"]
    effect_fields = {"ultimate_goal", "proxy_goals", "mathematical_guarantees", "formal_guarantees"}
    if not isinstance(effects, dict) or set(effects) != effect_fields:
        raise TradeoffsError("goal_and_formal_effects has incorrect fields")
    proxies_raw = effects["proxy_goals"]
    if not isinstance(proxies_raw, list):
        raise TradeoffsError("goal_and_formal_effects.proxy_goals must be a list")
    proxies: list[dict[str, str]] = []
    for index, item in enumerate(proxies_raw):
        if not isinstance(item, dict) or set(item) != {"goal", "effect"}:
            raise TradeoffsError(f"proxy_goals[{index}] must contain goal and effect")
        proxies.append({"goal": text(item["goal"], f"proxy_goals[{index}].goal"), "effect": text(item["effect"], f"proxy_goals[{index}].effect")})
    synopsis = text(document["synopsis"], "synopsis")
    if len(re.findall(r"\b[\w'-]+\b", synopsis, re.UNICODE)) > 75:
        raise TradeoffsError("synopsis must contain at most 75 words")
    freeform = text(document["freeform_analysis_markdown"], "freeform_analysis_markdown")
    if META_RE.search(freeform) or "## Question and revision log" in freeform or "## Follow-up additions" in freeform:
        raise TradeoffsError("freeform analysis contains a reserved marker or heading")
    return {
        "schema_version": SCHEMA_VERSION,
        "identified_at": validate_timestamp(document["identified_at"], "identified_at"),
        "slug": validate_slug(document["slug"]),
        "name": text(document["name"], "name", True),
        "description": text(document["description"], "description"),
        "synopsis": synopsis,
        "recommendation": one_sentence(document["recommendation"], "recommendation"),
        "assumptions": assumptions,
        "alternatives": alternatives,
        "kinds": kinds,
        "goal_and_formal_effects": {
            "ultimate_goal": text(effects["ultimate_goal"], "goal_and_formal_effects.ultimate_goal"),
            "proxy_goals": proxies,
            "mathematical_guarantees": text(effects["mathematical_guarantees"], "goal_and_formal_effects.mathematical_guarantees"),
            "formal_guarantees": text(effects["formal_guarantees"], "goal_and_formal_effects.formal_guarantees"),
        },
        "expert_human_sources": normalize_sources(document["expert_human_sources"]),
        "freeform_analysis_markdown": freeform,
    }


def encode_meta(spec: dict[str, Any]) -> str:
    return base64.urlsafe_b64encode(compact_json(spec).encode("utf-8")).decode("ascii").rstrip("=")


def decode_meta(markdown: str, label: str, kind_ids: set[str]) -> dict[str, Any]:
    matches = META_RE.findall(markdown)
    if len(matches) != 1:
        raise TradeoffsError(f"{label} must contain one metadata marker")
    try:
        raw = base64.urlsafe_b64decode(matches[0] + "=" * (-len(matches[0]) % 4))
    except Exception as exc:
        raise TradeoffsError(f"{label} has invalid metadata") from exc
    return normalize_spec(parse_json(raw, f"metadata in {label}"), kind_ids)


def render_analysis(spec: dict[str, Any], dynamic_tail: Optional[str] = None) -> bytes:
    effects = spec["goal_and_formal_effects"]
    lines = [
        f"Recommendation: {spec['recommendation']}", "", f"# {spec['name']}", "",
        f"<!-- find-tradeoffs-metadata-v1: {encode_meta(spec)} -->", "", "## Description", "",
        spec["description"], "", "## Assumptions", "",
    ]
    lines.extend(f"- {item['id']}: {item['text']}" for item in spec["assumptions"])
    lines.extend(["", "## Best alternatives if an assumption is incorrect", ""])
    for index, alternative in enumerate(spec["alternatives"], 1):
        activated = ", ".join(alternative["if_assumptions_incorrect"])
        lines.append(f"{index}. **{alternative['name']}** (if {activated} is incorrect): {alternative['description']}")
    lines.extend(["", "## Kinds", ""])
    lines.extend(f"- `{kind_id}`" for kind_id in spec["kinds"])
    lines.extend(["", "## Goal and formal effects", "", f"- Ultimate goal: {effects['ultimate_goal']}"])
    if effects["proxy_goals"]:
        lines.append("- Proxy goals:")
        lines.extend(f"  - {item['goal']}: {item['effect']}" for item in effects["proxy_goals"])
    else:
        lines.append("- Proxy goals: No proxy goals identified.")
    lines.extend([
        f"- Mathematical guarantees: {effects['mathematical_guarantees']}",
        f"- Formal guarantees: {effects['formal_guarantees']}", "", "## Expert human sources", "",
    ])
    for source in spec["expert_human_sources"]:
        labels = ", ".join(EXPERTISE[item] for item in source["expertise_labels"])
        lines.append(f"### [{source['document_title']}]({source['document_url']})")
        lines.extend(["", f"- Human authors: {', '.join(source['authors'])}", f"- Expertise: {labels}", f"- Relevance: {source['relevance']}", "- Credential evidence:"])
        for credential in source["credential_evidence"]:
            credential_labels = ", ".join(EXPERTISE[item] for item in credential["expertise_labels"])
            lines.append(f"  - [{credential['person']}: {credential['credential']}]({credential['evidence_url']}) — recognized by {credential['recognizing_body']}; expertise: {credential_labels}.")
        lines.append("")
    lines.extend(["## Analysis", "", spec["freeform_analysis_markdown"].strip(), ""])
    if dynamic_tail is None:
        lines.extend(["## Follow-up additions", "", "_None yet._", "", "## Question and revision log", "", "_None yet._", ""])
        return "\n".join(lines).encode("utf-8")
    return ("\n".join(lines).rstrip("\n") + "\n" + dynamic_tail).encode("utf-8")


def read_rows(root: Path) -> list[dict[str, str]]:
    path = store_path(root, "tradeoffs.csv")
    if not path.is_file():
        raise TradeoffsError("missing tradeoffs.csv; run init")
    try:
        reader = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8"), newline=""))
    except UnicodeDecodeError as exc:
        raise TradeoffsError("tradeoffs.csv must be UTF-8") from exc
    if reader.fieldnames != CSV_FIELDS:
        raise TradeoffsError("tradeoffs.csv has an incorrect header")
    rows = list(reader)
    if any(None in row for row in rows):
        raise TradeoffsError("tradeoffs.csv contains too many columns")
    return [{field: row.get(field, "") for field in CSV_FIELDS} for row in rows]


def rows_bytes(rows: Sequence[dict[str, str]]) -> bytes:
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=CSV_FIELDS, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({field: row[field] for field in CSV_FIELDS})
    return stream.getvalue().encode("utf-8")


def json_list(raw: str, field: str) -> list[Any]:
    value = parse_json(raw.encode("utf-8"), field)
    if not isinstance(value, list):
        raise TradeoffsError(f"{field} must encode a JSON list")
    return value


def comments(raw: str, field: str) -> list[dict[str, str]]:
    result: list[dict[str, str]] = []
    for index, item in enumerate(json_list(raw, field)):
        if not isinstance(item, dict) or set(item) != {"at", "origin", "text"}:
            raise TradeoffsError(f"{field}[{index}] has incorrect fields")
        result.append({
            "at": validate_timestamp(item["at"], f"{field}[{index}].at"),
            "origin": text(item["origin"], f"{field}[{index}].origin", True),
            "text": verbatim_text(item["text"], f"{field}[{index}].text"),
        })
    return result


def analysis_path_from_link(root: Path, link: str, slug: str) -> Path:
    expected = f"[analysis](analyses/{slug}.md)"
    if link != expected:
        raise TradeoffsError(f"analysis_link must be {expected}")
    return store_path(root, "analyses", f"{slug}.md")


def plan_path_from_link(root: Path, link: str, slug: str) -> Optional[Path]:
    if not link:
        return None
    expected = f"[plan](proposed_plans/{slug}.md)"
    if link != expected:
        raise TradeoffsError(f"plan_link must be empty or {expected}")
    return store_path(root, "proposed_plans", f"{slug}.md")


def render_readme(kinds: list[dict[str, str]], rows: list[dict[str, str]]) -> bytes:
    lines = [
        "# Generative-AI tradeoffs", "",
        "This directory is maintained by the `find-tradeoffs` skill. Use its deterministic CLI for every mutation.", "",
        "## Directory shape", "", "```text", "genAI-tradeoffs/", "├── README.md", "├── kinds_of_tradeoffs.json", "├── tradeoffs.csv", "├── analyses/", "└── proposed_plans/", "```", "",
        "`kinds_of_tradeoffs.json` defines the allowed vocabulary. `tradeoffs.csv` contains one row per tradeoff and links to a self-contained analysis. Feedback booleans are empty only while pending and then exactly `True` or `False`.", "",
        "## Tradeoff kinds", "", "| ID | Name | Description |", "| --- | --- | --- |",
    ]
    for item in kinds:
        kind_name = item["name"].replace("|", "\\|")
        kind_description = item["description"].replace("|", "\\|")
        lines.append(f"| `{item['id']}` | {kind_name} | {kind_description} |")
    lines.extend(["", "## Tradeoff catalog", "", "| Identified | Tradeoff | Synopsis | Kinds | Plan |", "| --- | --- | --- | --- | --- |"])
    if not rows:
        lines.append("| — | _No tradeoffs recorded._ | — | — | — |")
    for row in rows:
        kind_cell = ", ".join(f"`{item}`" for item in json_list(row["kinds"], row["slug"]))
        plan_cell = row["plan_link"] or "—"
        name = row["name"].replace("|", "\\|")
        synopsis = row["synopsis"].replace("|", "\\|").replace("\n", " ")
        lines.append(f"| {row['identified_at']} | [{name}](analyses/{row['slug']}.md) | {synopsis} | {kind_cell} | {plan_cell} |")
    lines.extend(["", "Generated deterministically by `find-tradeoffs`.", ""])
    return "\n".join(lines).encode("utf-8")


def validate_text_format(path: Path) -> None:
    raw = path.read_bytes()
    try:
        value = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise TradeoffsError(f"{path} must be UTF-8") from exc
    if "\r" in value or not value.endswith("\n"):
        raise TradeoffsError(f"{path} must use LF and end with a newline")
    if any(line.endswith(" ") or line.endswith("\t") for line in value.splitlines()):
        raise TradeoffsError(f"{path} contains trailing whitespace")


def validate_analysis(root: Path, row: dict[str, str], kind_ids: set[str], allow_pending: bool) -> None:
    path = analysis_path_from_link(root, row["analysis_link"], row["slug"])
    if not path.is_file() or path.is_symlink():
        raise TradeoffsError(f"missing regular analysis file for {row['slug']}")
    validate_text_format(path)
    markdown = path.read_text(encoding="utf-8")
    spec = decode_meta(markdown, str(path), kind_ids)
    for key in ("identified_at", "slug", "name", "synopsis"):
        if spec[key] != row[key]:
            raise TradeoffsError(f"analysis metadata {key} disagrees with CSV for {row['slug']}")
    if spec["kinds"] != json_list(row["kinds"], f"{row['slug']}.kinds"):
        raise TradeoffsError(f"analysis metadata kinds disagree with CSV for {row['slug']}")
    if markdown.splitlines()[0] != f"Recommendation: {spec['recommendation']}":
        raise TradeoffsError(f"{row['slug']} must begin with its one-sentence recommendation")
    expected_prefix = render_analysis(spec).decode("utf-8").split(FOLLOWUP_HEADING, 1)[0]
    actual_prefix = markdown.split(FOLLOWUP_HEADING, 1)[0]
    if actual_prefix != expected_prefix:
        raise TradeoffsError(f"{row['slug']} visible managed analysis disagrees with its metadata")
    headings = ["# ", "## Description", "## Assumptions", "## Best alternatives if an assumption is incorrect", "## Kinds", "## Goal and formal effects", "## Expert human sources", "## Analysis", "## Follow-up additions", "## Question and revision log"]
    positions = [markdown.find(heading) for heading in headings]
    if any(position < 0 for position in positions) or positions != sorted(positions):
        raise TradeoffsError(f"{row['slug']} has missing or reordered managed sections")
    if markdown.count("## Follow-up additions") != 1 or markdown.count("## Question and revision log") != 1:
        raise TradeoffsError(f"{row['slug']} must contain one follow-up section and one revision log")
    if not allow_pending and "Content commit: `PENDING`" in markdown:
        raise TradeoffsError(f"{row['slug']} has unresolved follow-up provenance")


def lint_store(root: Path, allow_pending: bool = False) -> None:
    base = store_path(root)
    if not base.is_dir() or base.is_symlink():
        raise TradeoffsError(f"missing regular {STORE_NAME} directory; run init")
    allowed_top = {"README.md", "kinds_of_tradeoffs.json", "tradeoffs.csv", "analyses", "proposed_plans"}
    if {item.name for item in base.iterdir()} != allowed_top:
        raise TradeoffsError(f"{STORE_NAME} contains missing or unexpected top-level entries")
    for item in base.rglob("*"):
        if item.is_symlink():
            raise TradeoffsError(f"managed paths may not be symlinks: {item}")
    kinds_path = store_path(root, "kinds_of_tradeoffs.json")
    validate_text_format(kinds_path)
    kinds_document = parse_json(kinds_path.read_bytes(), str(kinds_path))
    kinds = validate_kinds(kinds_document)
    if kinds_path.read_bytes() != kinds_bytes(kinds):
        raise TradeoffsError("kinds_of_tradeoffs.json is not canonically formatted")
    rows = read_rows(root)
    if rows != sorted(rows, key=lambda row: (row["identified_at"], row["slug"])):
        raise TradeoffsError("tradeoffs.csv rows must be sorted by timestamp and slug")
    validate_text_format(store_path(root, "tradeoffs.csv"))
    kind_ids = {item["id"] for item in kinds}
    slugs: set[str] = set()
    expected_analyses = {".gitkeep"}
    expected_plans = {".gitkeep"}
    for row in rows:
        validate_timestamp(row["identified_at"], f"{row['slug']}.identified_at")
        slug = validate_slug(row["slug"])
        if slug in slugs:
            raise TradeoffsError(f"duplicate tradeoff slug: {slug}")
        slugs.add(slug)
        text(row["name"], f"{slug}.name", True)
        synopsis = text(row["synopsis"], f"{slug}.synopsis")
        if len(re.findall(r"\b[\w'-]+\b", synopsis, re.UNICODE)) > 75:
            raise TradeoffsError(f"{slug}.synopsis exceeds 75 words")
        selected = json_list(row["kinds"], f"{slug}.kinds")
        if selected != sorted(set(selected)) or not selected or set(selected) - kind_ids:
            raise TradeoffsError(f"{slug}.kinds must be unique, sorted, registered IDs")
        comments(row["human_comments"], f"{slug}.human_comments")
        for field in ("user_found_analysis_useful", "user_agreed_top_line_recommendation", "user_agreed_all_assumptions", "plan_requested"):
            if row[field] not in BOOL_STATES:
                raise TradeoffsError(f"{slug}.{field} must be empty, True, or False")
        validate_analysis(root, row, kind_ids, allow_pending)
        expected_analyses.add(f"{slug}.md")
        plan_path = plan_path_from_link(root, row["plan_link"], slug)
        if plan_path:
            if row["plan_requested"] != "True" or not plan_path.is_file():
                raise TradeoffsError(f"{slug} has an unauthorized or missing plan")
            validate_text_format(plan_path)
            if not plan_path.read_text(encoding="utf-8").lstrip().startswith("#"):
                raise TradeoffsError(f"{slug} plan must begin with a heading")
            expected_plans.add(plan_path.name)
    analyses = store_path(root, "analyses")
    plans = store_path(root, "proposed_plans")
    if not analyses.is_dir() or not plans.is_dir():
        raise TradeoffsError("analyses and proposed_plans must be directories")
    if {item.name for item in analyses.iterdir()} != expected_analyses:
        raise TradeoffsError("analyses directory does not match tradeoffs.csv")
    if {item.name for item in plans.iterdir()} != expected_plans:
        raise TradeoffsError("proposed_plans directory does not match tradeoffs.csv")
    for keep in (analyses / ".gitkeep", plans / ".gitkeep"):
        if not keep.is_file() or keep.read_bytes() != b"":
            raise TradeoffsError(f"{keep} must be an empty regular file")
    readme = store_path(root, "README.md")
    validate_text_format(readme)
    if readme.read_bytes() != render_readme(kinds, rows):
        raise TradeoffsError("README.md is stale or malformed")


def find_row(rows: list[dict[str, str]], raw_slug: str) -> dict[str, str]:
    slug = validate_slug(raw_slug)
    for row in rows:
        if row["slug"] == slug:
            return row
    raise TradeoffsError(f"unknown tradeoff: {slug}")


def command_init(root: Path, _args: argparse.Namespace) -> str:
    base = store_path(root)
    targets = [
        store_path(root, "README.md"), store_path(root, "kinds_of_tradeoffs.json"),
        store_path(root, "tradeoffs.csv"), store_path(root, "analyses", ".gitkeep"),
        store_path(root, "proposed_plans", ".gitkeep"),
    ]
    if base.exists():
        if all(path.is_file() for path in targets):
            lint_store(root)
            return "already initialized; no changes"
        if any(path.is_file() for path in base.rglob("*")):
            raise TradeoffsError(f"refusing to initialize a partial non-empty {STORE_NAME} directory")
    kinds = default_kinds()
    rows: list[dict[str, str]] = []
    def mutate() -> None:
        atomic_write(targets[1], kinds_bytes(kinds))
        atomic_write(targets[2], rows_bytes(rows))
        atomic_write(targets[3], b"")
        atomic_write(targets[4], b"")
        atomic_write(targets[0], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, "find-tradeoffs: initialize store", mutate, False)
    return f"initialized {STORE_NAME}; commit {commit_hash}"


def command_lint(root: Path, _args: argparse.Namespace) -> str:
    lint_store(root)
    return f"{STORE_NAME}: lint passed"


def command_kind_list(root: Path, _args: argparse.Namespace) -> str:
    return json.dumps(read_kinds(root), ensure_ascii=False, indent=2)


def command_kind_add(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    kind_id = validate_kind_id(args.id, "--id")
    name = text(args.name, "--name", True)
    description = text(args.description, "--description", True)
    if any(item["id"] == kind_id or item["name"].casefold() == name.casefold() for item in kinds):
        raise TradeoffsError("kind id or name already exists")
    kinds.append({"id": kind_id, "name": name, "description": description})
    kinds.sort(key=lambda item: item["id"])
    targets = [store_path(root, "kinds_of_tradeoffs.json"), store_path(root, "README.md")]
    def mutate() -> None:
        atomic_write(targets[0], kinds_bytes(kinds))
        atomic_write(targets[1], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: add kind {kind_id}", mutate)
    return f"added kind {kind_id}; commit {commit_hash}"


def analysis_dynamic_tail(markdown: str) -> str:
    index = markdown.find(FOLLOWUP_HEADING)
    if index < 0:
        raise TradeoffsError("analysis is missing its follow-up sections")
    return markdown[index:]


def command_kind_edit(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    old_id = validate_kind_id(args.id)
    matches = [item for item in kinds if item["id"] == old_id]
    if not matches:
        raise TradeoffsError(f"unknown kind: {old_id}")
    item = matches[0]
    new_id = validate_kind_id(args.new_id, "--new-id") if args.new_id else old_id
    new_name = text(args.name, "--name", True) if args.name else item["name"]
    new_description = text(args.description, "--description", True) if args.description else item["description"]
    if not (args.new_id or args.name or args.description):
        raise TradeoffsError("kind edit requires a changed field")
    if any(other is not item and (other["id"] == new_id or other["name"].casefold() == new_name.casefold()) for other in kinds):
        raise TradeoffsError("another kind uses the requested id or name")
    item.update({"id": new_id, "name": new_name, "description": new_description})
    kinds.sort(key=lambda value: value["id"])
    affected = [row for row in rows if old_id in json_list(row["kinds"], row["slug"])] if new_id != old_id else []
    targets = [store_path(root, "kinds_of_tradeoffs.json"), store_path(root, "README.md")]
    if affected:
        targets.append(store_path(root, "tradeoffs.csv"))
        targets.extend(store_path(root, "analyses", f"{row['slug']}.md") for row in affected)
    def mutate() -> None:
        atomic_write(store_path(root, "kinds_of_tradeoffs.json"), kinds_bytes(kinds))
        for row in affected:
            path = store_path(root, "analyses", f"{row['slug']}.md")
            markdown = path.read_text(encoding="utf-8")
            spec = decode_meta(markdown, str(path), ({entry["id"] for entry in kinds} | {old_id}))
            spec["kinds"] = sorted(new_id if value == old_id else value for value in spec["kinds"])
            row["kinds"] = compact_json(spec["kinds"])
            atomic_write(path, render_analysis(spec, analysis_dynamic_tail(markdown)))
        if affected:
            atomic_write(store_path(root, "tradeoffs.csv"), rows_bytes(rows))
        atomic_write(store_path(root, "README.md"), render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: edit kind {old_id}", mutate)
    return f"edited kind {old_id}; commit {commit_hash}"


def command_kind_remove(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    kind_id = validate_kind_id(args.id)
    if kind_id in DEFAULT_KIND_IDS:
        raise TradeoffsError("required canonical kinds cannot be removed")
    if not any(item["id"] == kind_id for item in kinds):
        raise TradeoffsError(f"unknown kind: {kind_id}")
    users = [row["slug"] for row in rows if kind_id in json_list(row["kinds"], row["slug"])]
    if users:
        raise TradeoffsError("cannot remove a referenced kind: " + ", ".join(users))
    kinds = [item for item in kinds if item["id"] != kind_id]
    targets = [store_path(root, "kinds_of_tradeoffs.json"), store_path(root, "README.md")]
    def mutate() -> None:
        atomic_write(targets[0], kinds_bytes(kinds))
        atomic_write(targets[1], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: remove kind {kind_id}", mutate)
    return f"removed kind {kind_id}; commit {commit_hash}"


def row_from_spec(spec: dict[str, Any]) -> dict[str, str]:
    return {
        "identified_at": spec["identified_at"], "slug": spec["slug"], "name": spec["name"],
        "synopsis": spec["synopsis"], "analysis_link": f"[analysis](analyses/{spec['slug']}.md)",
        "kinds": compact_json(spec["kinds"]), "human_comments": "[]",
        "user_found_analysis_useful": "", "user_agreed_top_line_recommendation": "",
        "user_agreed_all_assumptions": "", "plan_requested": "", "plan_link": "",
    }


def load_tradeoff_spec(root: Path, path_value: str) -> dict[str, Any]:
    kinds = read_kinds(root)
    return normalize_spec(parse_json(load_input(path_value, ".json"), path_value), {item["id"] for item in kinds})


def command_tradeoff_add(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    spec = normalize_spec(parse_json(load_input(args.spec, ".json"), args.spec), {item["id"] for item in kinds})
    if any(row["slug"] == spec["slug"] for row in rows):
        raise TradeoffsError(f"tradeoff already exists: {spec['slug']}")
    rows.append(row_from_spec(spec))
    rows.sort(key=lambda row: (row["identified_at"], row["slug"]))
    analysis = store_path(root, "analyses", f"{spec['slug']}.md")
    targets = [analysis, store_path(root, "tradeoffs.csv"), store_path(root, "README.md")]
    def mutate() -> None:
        atomic_write(analysis, render_analysis(spec))
        atomic_write(targets[1], rows_bytes(rows))
        atomic_write(targets[2], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: add {spec['slug']}", mutate)
    return f"added tradeoff {spec['slug']}; commit {commit_hash}"


def command_tradeoff_edit(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    spec = normalize_spec(parse_json(load_input(args.spec, ".json"), args.spec), {item["id"] for item in kinds})
    if spec["slug"] != row["slug"] or spec["identified_at"] != row["identified_at"]:
        raise TradeoffsError("tradeoff edit must preserve slug and identified_at")
    path = store_path(root, "analyses", f"{row['slug']}.md")
    tail = analysis_dynamic_tail(path.read_text(encoding="utf-8"))
    preserved = {field: row[field] for field in CSV_FIELDS if field not in row_from_spec(spec) or field in {"human_comments", "user_found_analysis_useful", "user_agreed_top_line_recommendation", "user_agreed_all_assumptions", "plan_requested", "plan_link"}}
    updated = row_from_spec(spec)
    updated.update(preserved)
    row.update(updated)
    targets = [path, store_path(root, "tradeoffs.csv"), store_path(root, "README.md")]
    def mutate() -> None:
        atomic_write(path, render_analysis(spec, tail))
        atomic_write(targets[1], rows_bytes(rows))
        atomic_write(targets[2], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: edit {row['slug']}", mutate)
    return f"edited tradeoff {row['slug']}; commit {commit_hash}"


def command_tradeoff_remove(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    analysis = store_path(root, "analyses", f"{row['slug']}.md")
    plan = plan_path_from_link(root, row["plan_link"], row["slug"])
    if plan and not args.with_plan:
        raise TradeoffsError("tradeoff has a plan; pass --with-plan to remove both")
    rows = [item for item in rows if item["slug"] != row["slug"]]
    targets = [analysis, store_path(root, "tradeoffs.csv"), store_path(root, "README.md")]
    if plan:
        targets.append(plan)
    def mutate() -> None:
        analysis.unlink()
        if plan:
            plan.unlink()
        atomic_write(store_path(root, "tradeoffs.csv"), rows_bytes(rows))
        atomic_write(store_path(root, "README.md"), render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: remove {row['slug']}", mutate)
    return f"removed tradeoff {row['slug']}; commit {commit_hash}"


def yes_no(value: str, field: str, allow_unset: bool = False) -> str:
    mapping = {"yes": "True", "true": "True", "no": "False", "false": "False"}
    if allow_unset:
        mapping.update({"unset": "", "pending": ""})
    normalized = value.strip().casefold()
    if normalized not in mapping:
        raise TradeoffsError(f"{field} must be yes or no")
    return mapping[normalized]


def command_feedback(root: Path, args: argparse.Namespace) -> str:
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    raw_answers = [item.strip() for item in args.answers.split(",")]
    if len(raw_answers) != 3:
        raise TradeoffsError("--answers must contain exactly three comma-separated Yes/No values")
    assumption_answer, recommendation_answer, plan_answer = [yes_no(value, f"answer {index}") for index, value in enumerate(raw_answers, 1)]
    explicit_useful = yes_no(args.useful, "--useful", True) if args.useful else row["user_found_analysis_useful"]
    if plan_answer == "True" and explicit_useful == "False":
        raise TradeoffsError("a requested plan must mark the analysis useful")
    row["user_agreed_all_assumptions"] = assumption_answer
    row["user_agreed_top_line_recommendation"] = recommendation_answer
    row["plan_requested"] = plan_answer
    row["user_found_analysis_useful"] = "True" if plan_answer == "True" else explicit_useful
    current_comments = comments(row["human_comments"], f"{row['slug']}.human_comments")
    current_comments.append({"at": now_utc(), "origin": "feedback", "text": args.answers})
    if args.comment:
        current_comments.append({"at": now_utc(), "origin": "human", "text": verbatim_text(args.comment, "--comment")})
    row["human_comments"] = compact_json(current_comments)
    target = store_path(root, "tradeoffs.csv")
    def mutate() -> None:
        atomic_write(target, rows_bytes(rows))
    commit_hash = commit_mutation(root, [target], f"find-tradeoffs: record feedback for {row['slug']}", mutate)
    return f"recorded feedback for {row['slug']}; plan_requested={plan_answer}; commit {commit_hash}"


def command_comment(root: Path, args: argparse.Namespace) -> str:
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    current = comments(row["human_comments"], f"{row['slug']}.human_comments")
    current.append({"at": now_utc(), "origin": "human", "text": verbatim_text(args.text, "--text")})
    row["human_comments"] = compact_json(current)
    target = store_path(root, "tradeoffs.csv")
    def mutate() -> None:
        atomic_write(target, rows_bytes(rows))
    commit_hash = commit_mutation(root, [target], f"find-tradeoffs: add comment for {row['slug']}", mutate)
    return f"recorded comment for {row['slug']}; commit {commit_hash}"


def safe_store_file(root: Path, relative_value: Any) -> Path:
    relative = Path(text(relative_value, "searched_store_paths item", True))
    if relative.is_absolute() or ".." in relative.parts:
        raise TradeoffsError("searched_store_paths must contain safe relative paths")
    path = store_path(root, *relative.parts)
    if not path.is_file() or path.is_symlink():
        raise TradeoffsError(f"searched store path is not a regular file: {relative}")
    return path


def normalize_followup(root: Path, document: Any) -> dict[str, Any]:
    required = {"question", "origin", "answer_mode", "answer_markdown", "exact_quotes", "searched_store_paths", "confirmed_no_sufficient_quote", "analysis_addition_markdown"}
    if not isinstance(document, dict) or set(document) != required:
        raise TradeoffsError("follow-up JSON has missing or unexpected fields")
    origin = text(document["origin"], "origin", True)
    if origin not in ORIGINS:
        raise TradeoffsError("origin must be direct-human, indirect-human, or agent")
    mode = text(document["answer_mode"], "answer_mode", True)
    if mode not in {"quote", "generated"}:
        raise TradeoffsError("answer_mode must be quote or generated")
    pending_marker = "Content commit: `PENDING`"
    for field in ("question", "answer_markdown", "analysis_addition_markdown"):
        if isinstance(document[field], str) and pending_marker in document[field]:
            raise TradeoffsError(f"{field} contains the reserved pending-provenance marker")
    searched = [safe_store_file(root, item) for item in string_list(document["searched_store_paths"], "searched_store_paths")]
    searched_set = {path.resolve() for path in searched}
    raw_quotes = document["exact_quotes"]
    if not isinstance(raw_quotes, list):
        raise TradeoffsError("exact_quotes must be a list")
    exact_quotes: list[dict[str, str]] = []
    for index, item in enumerate(raw_quotes):
        if not isinstance(item, dict) or set(item) != {"path", "quote"}:
            raise TradeoffsError(f"exact_quotes[{index}] must contain path and quote")
        path = safe_store_file(root, item["path"])
        if path.resolve() not in searched_set:
            raise TradeoffsError(f"exact_quotes[{index}].path must also appear in searched_store_paths")
        quote = verbatim_text(item["quote"], f"exact_quotes[{index}].quote")
        if quote not in path.read_text(encoding="utf-8"):
            raise TradeoffsError(f"exact_quotes[{index}] is not byte-for-byte present in its path")
        exact_quotes.append({"path": str(path.relative_to(store_path(root))), "quote": quote})
    confirmed = document["confirmed_no_sufficient_quote"]
    if not isinstance(confirmed, bool):
        raise TradeoffsError("confirmed_no_sufficient_quote must be boolean")
    addition = document["analysis_addition_markdown"]
    if mode == "quote":
        if not exact_quotes or confirmed or (isinstance(addition, str) and addition.strip()):
            raise TradeoffsError("quote mode requires quotes, false confirmation, and no analysis addition")
        addition = ""
    else:
        if confirmed is not True:
            raise TradeoffsError("generated mode must confirm that no sufficient quote exists")
        addition = text(addition, "analysis_addition_markdown")
        if LOG_HEADING.strip() in addition or META_RE.search(addition):
            raise TradeoffsError("analysis addition contains a reserved marker")
    return {
        "question": verbatim_text(document["question"], "question", True), "origin": origin,
        "answer_mode": mode, "answer_markdown": text(document["answer_markdown"], "answer_markdown"),
        "exact_quotes": exact_quotes, "searched_store_paths": [str(path.relative_to(store_path(root))) for path in searched],
        "confirmed_no_sufficient_quote": confirmed, "analysis_addition_markdown": addition,
    }


def append_generated_followup(markdown: str, spec: dict[str, Any], timestamp: str, commit_hash: str) -> str:
    if LOG_HEADING not in markdown:
        raise TradeoffsError("analysis lacks its revision log")
    prefix, log = markdown.split(LOG_HEADING, 1)
    prefix = prefix.replace("\n_None yet._\n", "\n", 1).rstrip("\n")
    log = log.replace("\n_None yet._\n", "\n", 1).rstrip("\n")
    section = [
        "", "", f"### {timestamp} — {spec['question']}", "", f"Origin: `{spec['origin']}`.", "",
        "No passage in the stored analysis fully answered this question; this addition is new synthesis based only on the searched store paths.", "",
        spec["analysis_addition_markdown"].strip(), "", "Answer returned:", "", spec["answer_markdown"].strip(),
    ]
    entry = f"- {timestamp} — Question: {json.dumps(spec['question'], ensure_ascii=False)}; origin: `{spec['origin']}`; answer mode: `generated`; Content commit: `{commit_hash}`."
    return prefix + "\n".join(section) + LOG_HEADING + log + ("\n" if log else "") + entry + "\n"


def command_followup(root: Path, args: argparse.Namespace) -> str:
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    spec = normalize_followup(root, parse_json(load_input(args.spec, ".json"), args.spec))
    timestamp = now_utc()
    if spec["origin"] != "agent":
        current = comments(row["human_comments"], f"{row['slug']}.human_comments")
        current.append({"at": timestamp, "origin": "follow-up", "text": spec["question"]})
        row["human_comments"] = compact_json(current)
    if row["user_agreed_all_assumptions"] == "True" and row["user_agreed_top_line_recommendation"] == "True":
        row["user_found_analysis_useful"] = "True"
    csv_path = store_path(root, "tradeoffs.csv")
    if spec["answer_mode"] == "quote":
        def quote_mutate() -> None:
            atomic_write(csv_path, rows_bytes(rows))
        commit_hash = commit_mutation(root, [csv_path], f"find-tradeoffs: record quoted follow-up for {row['slug']}", quote_mutate)
        return f"recorded quote-grounded follow-up for {row['slug']}; commit {commit_hash}"
    analysis_path = store_path(root, "analyses", f"{row['slug']}.md")
    current_markdown = analysis_path.read_text(encoding="utf-8")
    def content_mutate() -> None:
        atomic_write(analysis_path, append_generated_followup(current_markdown, spec, timestamp, "PENDING").encode("utf-8"))
        atomic_write(csv_path, rows_bytes(rows))
    content_hash = commit_mutation(
        root, [analysis_path, csv_path], f"find-tradeoffs: expand {row['slug']} from follow-up",
        content_mutate, True, False, True,
    )
    if not content_hash:
        raise TradeoffsError("generated follow-up produced no content commit")
    def provenance_mutate() -> None:
        pending = analysis_path.read_text(encoding="utf-8")
        if pending.count("Content commit: `PENDING`") != 1:
            raise TradeoffsError("pending provenance marker is missing or ambiguous")
        atomic_write(analysis_path, pending.replace("Content commit: `PENDING`", f"Content commit: `{content_hash}`", 1).encode("utf-8"))
    provenance_hash = commit_mutation(
        root, [analysis_path], f"find-tradeoffs: stamp follow-up provenance for {row['slug']}",
        provenance_mutate, True, True, False,
    )
    return f"recorded generated follow-up for {row['slug']}; content commit {content_hash}; provenance commit {provenance_hash}"


def command_plan_add(root: Path, args: argparse.Namespace) -> str:
    kinds = read_kinds(root)
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    if row["plan_requested"] != "True":
        raise TradeoffsError("the user has not authorized a plan for this tradeoff")
    content = load_input(args.markdown, ".md").decode("utf-8")
    if not content.strip() or not content.lstrip().startswith("#"):
        raise TradeoffsError("plan Markdown must begin with a heading")
    if not content.endswith("\n"):
        content += "\n"
    destination = store_path(root, "proposed_plans", f"{row['slug']}.md")
    if destination.exists():
        raise TradeoffsError("a plan already exists for this tradeoff")
    row["plan_link"] = f"[plan](proposed_plans/{row['slug']}.md)"
    row["user_found_analysis_useful"] = "True"
    targets = [destination, store_path(root, "tradeoffs.csv"), store_path(root, "README.md")]
    def mutate() -> None:
        atomic_write(destination, content.encode("utf-8"))
        atomic_write(targets[1], rows_bytes(rows))
        atomic_write(targets[2], render_readme(kinds, rows))
    commit_hash = commit_mutation(root, targets, f"find-tradeoffs: add plan for {row['slug']}", mutate)
    return f"saved plan for {row['slug']}; commit {commit_hash}"


def command_plan_revise(root: Path, args: argparse.Namespace) -> str:
    rows = read_rows(root)
    row = find_row(rows, args.slug)
    destination = plan_path_from_link(root, row["plan_link"], row["slug"])
    if destination is None or not destination.is_file():
        raise TradeoffsError("tradeoff has no existing plan to revise")
    expected = text(args.expected_sha256, "--expected-sha256", True).lower()
    if not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise TradeoffsError("--expected-sha256 must be a 64-character SHA-256 digest")
    current = hashlib.sha256(destination.read_bytes()).hexdigest()
    if current != expected:
        raise TradeoffsError(
            f"plan digest changed: expected {expected}, found {current}"
        )
    content = load_input(args.markdown, ".md").decode("utf-8")
    if not content.strip() or not content.lstrip().startswith("#"):
        raise TradeoffsError("plan Markdown must begin with a heading")
    if not content.endswith("\n"):
        content += "\n"
    replacement = content.encode("utf-8")
    if replacement == destination.read_bytes():
        return f"plan for {row['slug']} is unchanged; no commit created"
    def mutate() -> None:
        atomic_write(destination, replacement)
    commit_hash = commit_mutation(
        root,
        [destination],
        f"find-tradeoffs: revise plan for {row['slug']}",
        mutate,
    )
    return f"revised plan for {row['slug']}; commit {commit_hash}"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Manage a linted, Git-committed genAI-tradeoffs store.")
    parser.add_argument("--project", default=".", help="path inside the target Git worktree")
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init")
    init.set_defaults(handler=command_init, mutates=True)
    lint = commands.add_parser("lint")
    lint.set_defaults(handler=command_lint, mutates=False)
    kind = commands.add_parser("kind")
    kinds = kind.add_subparsers(dest="kind_command", required=True)
    kind_list = kinds.add_parser("list")
    kind_list.set_defaults(handler=command_kind_list, mutates=False)
    kind_add = kinds.add_parser("add")
    kind_add.add_argument("--id", required=True)
    kind_add.add_argument("--name", required=True)
    kind_add.add_argument("--description", required=True)
    kind_add.set_defaults(handler=command_kind_add, mutates=True)
    kind_edit = kinds.add_parser("edit")
    kind_edit.add_argument("id")
    kind_edit.add_argument("--new-id")
    kind_edit.add_argument("--name")
    kind_edit.add_argument("--description")
    kind_edit.set_defaults(handler=command_kind_edit, mutates=True)
    kind_remove = kinds.add_parser("remove")
    kind_remove.add_argument("id")
    kind_remove.set_defaults(handler=command_kind_remove, mutates=True)
    tradeoff = commands.add_parser("tradeoff")
    tradeoffs = tradeoff.add_subparsers(dest="tradeoff_command", required=True)
    tradeoff_add = tradeoffs.add_parser("add")
    tradeoff_add.add_argument("spec")
    tradeoff_add.set_defaults(handler=command_tradeoff_add, mutates=True)
    tradeoff_edit = tradeoffs.add_parser("edit")
    tradeoff_edit.add_argument("slug")
    tradeoff_edit.add_argument("spec")
    tradeoff_edit.set_defaults(handler=command_tradeoff_edit, mutates=True)
    tradeoff_remove = tradeoffs.add_parser("remove")
    tradeoff_remove.add_argument("slug")
    tradeoff_remove.add_argument("--with-plan", action="store_true")
    tradeoff_remove.set_defaults(handler=command_tradeoff_remove, mutates=True)
    feedback = commands.add_parser("feedback")
    feedback.add_argument("slug")
    feedback.add_argument("--answers", required=True)
    feedback.add_argument("--comment")
    feedback.add_argument("--useful", choices=["yes", "no", "true", "false", "unset", "pending"])
    feedback.set_defaults(handler=command_feedback, mutates=True)
    comment = commands.add_parser("comment")
    comment.add_argument("slug")
    comment.add_argument("--text", required=True)
    comment.set_defaults(handler=command_comment, mutates=True)
    followup = commands.add_parser("followup")
    followup.add_argument("slug")
    followup.add_argument("spec")
    followup.set_defaults(handler=command_followup, mutates=True)
    plan = commands.add_parser("plan")
    plans = plan.add_subparsers(dest="plan_command", required=True)
    plan_add = plans.add_parser("add")
    plan_add.add_argument("slug")
    plan_add.add_argument("markdown")
    plan_add.set_defaults(handler=command_plan_add, mutates=True)
    plan_revise = plans.add_parser("revise")
    plan_revise.add_argument("slug")
    plan_revise.add_argument("markdown")
    plan_revise.add_argument("--expected-sha256", required=True)
    plan_revise.set_defaults(handler=command_plan_revise, mutates=True)
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        root = project_root(args.project)
        with repository_lock(root, bool(args.mutates)):
            result = args.handler(root, args)
        print(result)
        return 0
    except TradeoffsError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
