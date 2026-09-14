from __future__ import annotations

import re
import time
import uuid
from dataclasses import dataclass
from difflib import SequenceMatcher
from hashlib import sha256
from pathlib import Path
from typing import Iterable

import yaml
from defusedxml import ElementTree

from .models import (
    AtomOrigin,
    AuthorityTier,
    Change,
    CrossReference,
    DocumentRef,
    ExtractedFact,
    FactKind,
    Label,
    MatchStatus,
    MemberProfile,
    Mode,
    OperationKind,
    ProfileTerm,
    RelevanceEvidence,
    RunRequest,
    RunResult,
    SourceDocument,
    SourceSpan,
    TokenEvidence,
    ViewAtom,
)
from .sources import SourceLoader
from .storage import Store


SPACE_RE = re.compile(r"\s+")
TOKEN_RE = re.compile(r"\$\d[\d,]*(?:\.\d+)?|[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*|[^\w\s]")
MONEY_RE = re.compile(r"\$\s?\d[\d,]*(?:\.\d+)?(?:\s+(?:million|billion|trillion))?", re.I)
MONTH = r"(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sept?\.?|Oct\.?|Nov\.?|Dec\.?)"
DATE_RE = re.compile(rf"\b{MONTH}\s+\d{{1,2}}(?:,\s*\d{{4}})?\b|\b(?:19|20)\d{{2}}\b", re.I)
DURATION_RE = re.compile(r"\b\d+(?:\.\d+)?\s+(?:business\s+)?(?:day|days|month|months|year|years)\b", re.I)
DIRECT_USC_RE = re.compile(r"\b(\d+)\s+U\.?\s*S\.?\s*C\.?\s*§?\s*(\d+[A-Za-z0-9-]*(?:\([A-Za-z0-9]+\))*)", re.I)
TITLE_USC_RE = re.compile(
    r"section\s+([0-9A-Za-z-]+(?:\([A-Za-z0-9]+\))*)\s+of\s+title\s+(\d+)\s*,?\s+United States Code",
    re.I,
)
ACT_RE = re.compile(r"section\s+([0-9A-Za-z-]+)\s+of\s+the\s+([^.;]{2,120}?\bAct(?:\s+of\s+\d{4})?)", re.I)
PUBLIC_LAW_RE = re.compile(r"Public Law\s+(\d+-\d+)", re.I)
CITATION_RE = re.compile(
    r"\b\d+\s+U\.?S\.?C\.?\s*§?\s*\d+[A-Za-z0-9-]*(?:\([A-Za-z0-9]+\))*|Public Law\s+\d+-\d+",
    re.I,
)
def normalize_text(value: str) -> str:
    return SPACE_RE.sub(" ", value).strip()


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def stable_id(*parts: str) -> str:
    return sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:20]


@dataclass(slots=True)
class Provision:
    id: str
    key: str
    heading: str
    text: str
    span: SourceSpan


@dataclass(slots=True)
class ParsedDocument:
    source: SourceDocument
    provisions: list[Provision]
    instructions: list["InstructionUnit"]

    @property
    def text(self) -> str:
        return "\n".join(provision.text for provision in self.provisions)


@dataclass(slots=True)
class Operation:
    kind: OperationKind
    instruction: str
    instruction_span_id: str
    target_citation: str | None
    before: str = ""
    after: str = ""
    anchor: str = ""
    range_start: str = ""
    range_end: str = ""


@dataclass(slots=True)
class InstructionUnit:
    id: str
    text: str
    marked_text: str
    target_citation: str | None
    span: SourceSpan
    block_texts: list[str]


def legislative_text(element: object) -> str:
    return normalize_text(" ".join(text for text in element.itertext() if text))


def marked_legislative_text(element: object) -> str:
    parts: list[str] = []

    def visit(node: object) -> None:
        if node.text:
            parts.append(node.text)
        for child in list(node):
            child_name = local_name(child.tag)
            parent_name = local_name(node.tag)
            quoted = child_name in {"quote", "term"}
            if child_name == "enum" and parent_name == "section":
                parts.append("SEC. ")
            if quoted:
                parts.append("“")
            visit(child)
            if quoted:
                parts.append("”")
            if child_name in {"header", "heading", "header-in-text"}:
                rendered = "".join(parts).rstrip()
                if rendered and rendered[-1] not in ".;:!?—-":
                    parts.append(".—" if parent_name in {"subsection", "paragraph", "subparagraph", "clause", "subclause"} else ".")
            inline_header = child_name in {"header", "heading", "header-in-text"} and parent_name in {
                "subsection",
                "paragraph",
                "subparagraph",
                "clause",
                "subclause",
            }
            if child_name in {"enum", "header", "heading", "header-in-text", "enum-in-header"} and not inline_header:
                parts.append(" ")
            if child.tail:
                parts.append(child.tail)

    visit(element)
    return normalize_text("".join(parts))


def direct_text_element(element: object) -> object | None:
    return next((child for child in list(element) if local_name(child.tag) == "text"), None)


def parse_xml_document(source: SourceDocument, raw: bytes) -> ParsedDocument:
    root = ElementTree.fromstring(raw)
    parent = {child: element for element in root.iter() for child in list(element)}
    candidates = [element for element in root.iter() if local_name(element.tag) == "section"]
    if not candidates:
        for level in ("subsection", "paragraph", "p"):
            candidates = [element for element in root.iter() if local_name(element.tag) == level]
            if candidates:
                break
    if not candidates:
        candidates = [root]

    provisions: list[Provision] = []
    seen: dict[str, int] = {}
    for sequence, element in enumerate(candidates):
        text = legislative_text(element)
        if not text:
            continue
        heading = ""
        for child in list(element):
            if local_name(child.tag) in {"header", "heading", "enum"}:
                heading = legislative_text(child)
                if heading:
                    break
        raw_key = element.attrib.get("id") or heading or f"provision-{sequence + 1}"
        count = seen.get(raw_key, 0)
        seen[raw_key] = count + 1
        key = raw_key if count == 0 else f"{raw_key}#{count + 1}"
        provision_id = stable_id(source.sha256, key)
        span = SourceSpan(
            id=stable_id(source.sha256, key, text),
            document_sha256=source.sha256,
            provision_id=provision_id,
            sequence=sequence,
            text=text,
        )
        provisions.append(Provision(provision_id, key, heading, text, span))
    instructions: list[InstructionUnit] = []
    operation_words = re.compile(
        r"\b(?:strik(?:e|ing)|insert(?:ed|ing)?|add(?:ed|ing)?|repeal(?:ed|ing)?|redesignat(?:e|ed|ing)|amend(?:ed|ing|s)?)\b",
        re.I,
    )
    for sequence, element in enumerate(root.iter()):
        text_element = direct_text_element(element)
        if text_element is None:
            continue
        text = marked_legislative_text(text_element)
        if not operation_words.search(text):
            continue
        # {<Lead-ins such as ``Section X is amended—`` only establish the ^donor-note>}
        # {<context for operative descendants. They are not separate changes. ^donor-note>}
        if re.search(r"\bis (?:further )?amended\s*[.—:-]?\s*$", text, re.I):
            continue
        context: list[str] = [text]
        ancestor = parent.get(element)
        while ancestor is not None:
            ancestor_text = direct_text_element(ancestor)
            if ancestor_text is not None:
                context.append(legislative_text(ancestor_text))
            ancestor = parent.get(ancestor)
        citation = next((extract_target_citation(item) for item in context if extract_target_citation(item)), None)
        raw_key = element.attrib.get("id") or f"instruction-{sequence + 1}"
        instruction_id = stable_id(source.sha256, "instruction", raw_key)
        span = SourceSpan(
            id=stable_id(source.sha256, "instruction", raw_key, text),
            document_sha256=source.sha256,
            provision_id=instruction_id,
            sequence=sequence,
            text=text,
        )
        blocks = [
            marked_legislative_text(child)
            for child in list(element)
            if local_name(child.tag) == "quoted-block"
        ]
        instructions.append(
            InstructionUnit(
                id=instruction_id,
                text=text,
                marked_text=marked_legislative_text(text_element),
                target_citation=citation,
                span=span,
                block_texts=blocks,
            )
        )
    return ParsedDocument(source=source, provisions=provisions, instructions=instructions)


def extract_target_citation(text: str) -> str | None:
    if match := DIRECT_USC_RE.search(text):
        return f"{match.group(1)} U.S.C. {match.group(2)}"
    if match := TITLE_USC_RE.search(text):
        return f"{match.group(2)} U.S.C. {match.group(1)}"
    if match := PUBLIC_LAW_RE.search(text):
        return f"Public Law {match.group(1)}"
    if match := ACT_RE.search(text):
        return normalize_text(match.group(2))
    return None


ENUM_SERIES = (
    tuple(f"({value})" for value in range(1, 101)),
    tuple(f"({value})" for value in "abcdefghijklmnopqrstuvwxyz"),
    tuple(f"({value})" for value in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
    tuple(f"({value}{value})" for value in "abcdefghijklmnopqrstuvwxyz"),
    tuple(f"({value}{value})" for value in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
    ("(i)", "(ii)", "(iii)", "(iv)", "(v)", "(vi)", "(vii)", "(viii)", "(ix)", "(x)"),
    ("(I)", "(II)", "(III)", "(IV)", "(V)", "(VI)", "(VII)", "(VIII)", "(IX)", "(X)"),
)


def _expand_enum_expression(value: str) -> list[str]:
    tokens = re.findall(r"\([^)]+\)", value)
    if " through " not in value.lower() or len(tokens) != 2:
        return tokens
    start, end = tokens
    for series in ENUM_SERIES:
        if start in series and end in series and series.index(start) <= series.index(end):
            return list(series[series.index(start) : series.index(end) + 1])
    return tokens


def parse_operations(document: ParsedDocument) -> list[Operation]:
    operations: list[Operation] = []
    quote_token = r"(?:“|‘‘|\")(?P<{}>.*?)(?:”|’’|\")"
    strike_insert = re.compile(
        r"striking\s+" + quote_token.format("before") + r"\s+and\s+inserting(?:\s+in\s+lieu\s+thereof)?\s+" + quote_token.format("after"),
        re.I,
    )
    range_strike_insert = re.compile(
        r"striking\s+"
        + quote_token.format("range_start")
        + r"\s+and\s+all\s+that\s+follows\s+through\s+"
        + quote_token.format("range_end")
        + r"\s+and\s+inserting(?:\s+in\s+lieu\s+thereof)?\s+"
        + quote_token.format("after"),
        re.I,
    )
    qualified_strike_insert = re.compile(
        r"striking\s+"
        + quote_token.format("before")
        + r"\s+(?:each\s+place[^;]{0,100}?|wherever[^;]{0,100}?)\s+and\s+inserting"
        r"(?:\s+in\s+lieu\s+thereof)?\s+"
        + quote_token.format("after"),
        re.I,
    )
    insert_anchor = re.compile(
        r"inserting\s+" + quote_token.format("added") + r"\s+(?P<where>before|after)\s+" + quote_token.format("anchor"),
        re.I,
    )
    insert_anchor_first = re.compile(
        r"inserting\s+(?P<where>before|after)\s+"
        + quote_token.format("anchor")
        + r"(?:\s+the\s+following\s*:?)?\s+"
        + quote_token.format("added"),
        re.I,
    )
    insert_added_unquoted_anchor = re.compile(
        r"inserting\s+"
        + quote_token.format("added")
        + r"\s+(?P<where>before|after)\s+(?P<anchor>the\s+[^;:.]{1,100})",
        re.I,
    )
    insert_unquoted_anchor_first = re.compile(
        r"inserting\s+(?P<where>before|after)\s+"
        r"(?P<anchor>the\s+[^:]{1,100}?)"
        r"\s+the\s+following(?:\s+sentence)?\s*:?\s+"
        + quote_token.format("added"),
        re.I,
    )
    strike_insert_after_only = re.compile(
        r"striking\s+(?P<descriptor>[^;]{1,180}?)\s+and\s+inserting"
        r"(?:\s+in\s+lieu\s+thereof)?\s+"
        + quote_token.format("after"),
        re.I,
    )
    strike_only = re.compile(r"striking\s+" + quote_token.format("before"), re.I)
    redesignate = re.compile(
        r"redesignating\s+(?P<before>[^,;.]{1,80}?)\s+as\s+(?P<after>[^,;.]{1,80})",
        re.I,
    )
    redesignate_enums = re.compile(
        r"redesignating\s+(?:paragraphs?|subparagraphs?|clauses?|subclauses?|items?)\s+"
        r"(?P<before>.+?)\s+as\s+(?:paragraphs?|subparagraphs?|clauses?|subclauses?|items?)\s+"
        r"(?P<after>.+?)(?:,\s*respectively)?(?:;|\.|,\s+and\s+(?:adjusting|moving))",
        re.I,
    )

    for unit in document.instructions:
        provision_start = len(operations)
        text = unit.marked_text
        instruction = unit.text
        citation = unit.target_citation
        consumed: list[tuple[int, int]] = []
        for match in range_strike_insert.finditer(text):
            operations.append(
                Operation(
                    OperationKind.STRIKE_INSERT,
                    instruction,
                    unit.span.id,
                    citation,
                    after=normalize_text(match.group("after")),
                    range_start=normalize_text(match.group("range_start")),
                    range_end=normalize_text(match.group("range_end")),
                )
            )
            consumed.append(match.span())
        for match in qualified_strike_insert.finditer(text):
            operations.append(
                Operation(
                    OperationKind.STRIKE_INSERT,
                    instruction,
                    unit.span.id,
                    citation,
                    before=normalize_text(match.group("before")),
                    after=normalize_text(match.group("after")),
                )
            )
            consumed.append(match.span())
        for match in strike_insert.finditer(text):
            if any(start <= match.start() < end for start, end in consumed):
                continue
            operations.append(
                Operation(
                    OperationKind.STRIKE_INSERT,
                    instruction,
                    unit.span.id,
                    citation,
                    normalize_text(match.group("before")),
                    normalize_text(match.group("after")),
                )
            )
            consumed.append(match.span())
        for match in insert_anchor.finditer(text):
            kind = OperationKind.INSERT_BEFORE if match.group("where").lower() == "before" else OperationKind.INSERT_AFTER
            operations.append(
                Operation(
                    kind,
                    instruction,
                    unit.span.id,
                    citation,
                    "",
                    normalize_text(match.group("added")),
                    normalize_text(match.group("anchor")),
                )
            )
            consumed.append(match.span())
        for match in insert_anchor_first.finditer(text):
            kind = OperationKind.INSERT_BEFORE if match.group("where").lower() == "before" else OperationKind.INSERT_AFTER
            operations.append(
                Operation(
                    kind,
                    instruction,
                    unit.span.id,
                    citation,
                    "",
                    normalize_text(match.group("added")),
                    normalize_text(match.group("anchor")),
                )
            )
            consumed.append(match.span())
        for pattern in (insert_added_unquoted_anchor, insert_unquoted_anchor_first):
            for match in pattern.finditer(text):
                if any(start <= match.start() < end for start, end in consumed):
                    continue
                kind = OperationKind.INSERT_BEFORE if match.group("where").lower() == "before" else OperationKind.INSERT_AFTER
                operations.append(
                    Operation(
                        kind,
                        instruction,
                        unit.span.id,
                        citation,
                        "",
                        normalize_text(match.group("added")),
                        normalize_text(match.group("anchor")),
                    )
                )
                consumed.append(match.span())
        for match in strike_insert_after_only.finditer(text):
            if any(start <= match.start() < end for start, end in consumed):
                continue
            descriptor = normalize_text(match.group("descriptor")).lower()
            before = "." if re.search(r"\bperiod\b", descriptor) else "," if re.search(r"\bcomma\b", descriptor) else ""
            operations.append(
                Operation(
                    OperationKind.REPLACE,
                    instruction,
                    unit.span.id,
                    citation,
                    before=before,
                    after=normalize_text(match.group("after")),
                )
            )
            consumed.append(match.span())
        for match in strike_only.finditer(text):
            if any(start <= match.start() < end for start, end in consumed):
                continue
            if unit.block_texts and re.search(r"\bstriking\b.*\binserting\b", text, re.I):
                continue
            operations.append(
                Operation(
                    OperationKind.STRIKE,
                    instruction,
                    unit.span.id,
                    citation,
                    normalize_text(match.group("before")),
                )
            )
        enum_redesignation = redesignate_enums.search(text)
        if enum_redesignation:
            old_enums = _expand_enum_expression(enum_redesignation.group("before"))
            new_enums = _expand_enum_expression(enum_redesignation.group("after"))
            if len(old_enums) == len(new_enums):
                for old_enum, new_enum in zip(old_enums, new_enums, strict=True):
                    operations.append(
                        Operation(
                            OperationKind.REDESIGNATE,
                            instruction,
                            unit.span.id,
                            citation,
                            old_enum,
                            new_enum,
                        )
                    )
        else:
            for match in redesignate.finditer(text):
                operations.append(
                    Operation(
                        OperationKind.REDESIGNATE,
                        instruction,
                        unit.span.id,
                        citation,
                        normalize_text(match.group("before")),
                        normalize_text(match.group("after")),
                    )
                )
        if re.search(r"\bis repealed\b", text, re.I):
            operations.append(Operation(OperationKind.REPEAL, instruction, unit.span.id, citation))
        elif re.search(r"amended\s+to\s+read\s+as\s+follows", text, re.I):
            marker = re.split(r"amended\s+to\s+read\s+as\s+follows\s*:?", instruction, maxsplit=1, flags=re.I)
            after = unit.block_texts[0] if unit.block_texts else marker[-1].strip()
            operations.append(
                Operation(OperationKind.REPLACE, instruction, unit.span.id, citation, after=after)
            )
        elif re.search(r"(?:by\s+)?adding\s+at\s+the\s+end", text, re.I):
            marker = re.split(r"adding\s+at\s+the\s+end(?:\s+the\s+following)?\s*:?", instruction, maxsplit=1, flags=re.I)
            after = unit.block_texts[0] if unit.block_texts else marker[-1].strip()
            operations.append(Operation(OperationKind.ADD, instruction, unit.span.id, citation, after=after))
        elif unit.block_texts and re.search(r"\badding\s+(?:after|before)\b", text, re.I):
            operations.append(Operation(OperationKind.ADD, instruction, unit.span.id, citation, after=unit.block_texts[0]))
        elif unit.block_texts and re.search(r"\bstriking\b.*\binserting\b", text, re.I):
            quoted = re.findall(r"(?:“|‘‘|\")(.*?)(?:”|’’|\")", text)
            prefix_match = re.search(
                r"\band\s+inserting(?:\s+in\s+lieu\s+thereof)?\s+[“\"]?(.*)$",
                text,
                re.I,
            )
            prefix = normalize_text(prefix_match.group(1)).strip("“\"") if prefix_match else ""
            after = normalize_text(" ".join(part for part in (prefix, unit.block_texts[0]) if part))
            operations.append(
                Operation(
                    OperationKind.REPLACE,
                    instruction,
                    unit.span.id,
                    citation,
                    before=normalize_text(quoted[0]) if quoted else "",
                    after=after,
                )
            )
        if len(operations) == provision_start and re.search(r"\bamend(?:ed|ing|s)?\b|\brepeal", text, re.I):
            operations.append(Operation(OperationKind.UNSUPPORTED, instruction, unit.span.id, citation))
    return operations


def normalize_money(value: str) -> str:
    raw = value.lower().replace("$", "").replace(",", "").strip()
    factor = 1
    for name, amount in (("million", 10**6), ("billion", 10**9), ("trillion", 10**12)):
        if raw.endswith(name):
            raw = raw[: -len(name)].strip()
            factor = amount
            break
    try:
        number = float(raw) * factor
    except ValueError:
        return value
    return str(int(number)) if number.is_integer() else str(number)


def extract_facts(before: str, after: str) -> list[ExtractedFact]:
    if not before or not after:
        return []
    facts: list[ExtractedFact] = []
    for kind, pattern, normalizer in (
        (FactKind.MONEY, MONEY_RE, normalize_money),
        (FactKind.DATE, DATE_RE, lambda value: value),
        (FactKind.DURATION, DURATION_RE, lambda value: value.lower()),
    ):
        old_values = pattern.findall(before)
        new_values = pattern.findall(after)
        for old, new in zip(old_values, new_values, strict=False):
            if old == new:
                continue
            facts.append(
                ExtractedFact(
                    kind=kind,
                    before=old,
                    after=new,
                    normalized_before=normalizer(old),
                    normalized_after=normalizer(new),
                )
            )
    return facts


def classify(operation: OperationKind, before: str, after: str, facts: list[ExtractedFact], instruction: str) -> tuple[Label, bool]:
    fact_kinds = {fact.kind for fact in facts}
    joined = f"{before} {after} {instruction}".lower()
    if FactKind.MONEY in fact_kinds:
        return Label.FUNDING, False
    if FactKind.DATE in fact_kinds or FactKind.DURATION in fact_kinds or "deadline" in joined:
        return Label.DEADLINE, False
    if operation == OperationKind.REPEAL:
        return Label.REPEALED, False
    if "sunset" in joined or "shall cease" in joined or "terminate on" in joined:
        return Label.SUNSET, False
    if "eligib" in joined or "qualif" in joined:
        return Label.ELIGIBILITY, True
    if "authoriz" in joined:
        return Label.AUTHORIZATION, False
    if operation in {OperationKind.ADD, OperationKind.INSERT_AFTER, OperationKind.INSERT_BEFORE}:
        return Label.NEW, False
    if operation == OperationKind.REDESIGNATE or "conforming" in joined or "technical" in joined:
        return Label.TECHNICAL, False
    return Label.OTHER, True


def render_line(label: Label, facts: list[ExtractedFact], before: str, after: str) -> list[ViewAtom]:
    if facts:
        fact = facts[0]
        subject = "Funding" if fact.kind == FactKind.MONEY else "Deadline"
        return [
            ViewAtom(text=f"{subject} changed from ", origin=AtomOrigin.FRAME_LITERAL),
            ViewAtom(text=fact.before, origin=AtomOrigin.EXTRACTED_VALUE),
            ViewAtom(text=" to ", origin=AtomOrigin.FRAME_LITERAL),
            ViewAtom(text=fact.after, origin=AtomOrigin.EXTRACTED_VALUE),
            ViewAtom(text=".", origin=AtomOrigin.FRAME_LITERAL),
        ]
    frames = {
        Label.ELIGIBILITY: "Eligibility language changed; review the exact text.",
        Label.NEW: "New language was inserted.",
        Label.REPEALED: "The cited provision was repealed.",
        Label.AUTHORIZATION: "Authorization language changed.",
        Label.SUNSET: "Sunset language changed.",
        Label.TECHNICAL: "Technical or conforming language changed.",
        Label.OTHER: "Other language changed; review the exact text.",
        Label.FUNDING: "Funding language changed; review the exact text.",
        Label.DEADLINE: "Deadline language changed; review the exact text.",
    }
    return [ViewAtom(text=frames[label], origin=AtomOrigin.FRAME_LITERAL)]


def _candidate_provisions(operation: Operation, target: ParsedDocument) -> list[Provision]:
    if not operation.target_citation:
        return target.provisions
    citation = operation.target_citation.lower()
    candidates = [
        provision
        for provision in target.provisions
        if citation in f"{provision.heading} {provision.text}".lower()
    ]
    if not candidates and citation in target.source.citation.lower():
        return target.provisions
    return candidates


def _resolve_match(operation: Operation, target: ParsedDocument | None) -> tuple[MatchStatus, Provision | None]:
    if operation.kind == OperationKind.UNSUPPORTED:
        return MatchStatus.UNSUPPORTED, None
    if target is None:
        return MatchStatus.MISSING, None
    if target.source.authority in {AuthorityTier.OFFICIAL_CODE, AuthorityTier.HOUSE_COMPILATION} and not target.source.current_through:
        return MatchStatus.MISSING, None
    candidates = _candidate_provisions(operation, target)
    if operation.target_citation and not candidates:
        return MatchStatus.MISSING, None
    if operation.range_start and operation.range_end:
        matches = []
        for provision in candidates:
            start = provision.text.find(operation.range_start)
            end = provision.text.find(operation.range_end, start + len(operation.range_start)) if start >= 0 else -1
            unique_start = start >= 0 and provision.text.find(operation.range_start, start + 1) < 0
            unique_end = end >= 0 and provision.text.find(operation.range_end, end + 1) < 0
            if unique_start and unique_end:
                matches.append(provision)
        if len(matches) == 1:
            return MatchStatus.UNIQUE, matches[0]
        if len(matches) > 1:
            return MatchStatus.AMBIGUOUS, None
        return MatchStatus.MISSING, None
    anchor = operation.before or operation.anchor
    if not anchor:
        if len(candidates) == 1:
            return MatchStatus.UNIQUE, candidates[0]
        if len(candidates) > 1:
            return MatchStatus.AMBIGUOUS, None
        return MatchStatus.MISSING, None
    matches: list[Provision] = []
    for provision in candidates:
        matches.extend([provision] * provision.text.count(anchor))
    if len(matches) == 1:
        return MatchStatus.UNIQUE, matches[0]
    if len(matches) > 1:
        return MatchStatus.AMBIGUOUS, None
    return MatchStatus.MISSING, None


def _target_before(operation: Operation, matched: Provision | None, status: MatchStatus) -> str:
    if operation.before:
        return operation.before
    if operation.range_start and operation.range_end and matched and status == MatchStatus.UNIQUE:
        start = matched.text.index(operation.range_start)
        end = matched.text.index(operation.range_end, start + len(operation.range_start)) + len(operation.range_end)
        return matched.text[start:end]
    if operation.kind in {OperationKind.REPEAL, OperationKind.REPLACE} and matched and status == MatchStatus.UNIQUE:
        return matched.text
    return ""


def _token_evidence(text: str, *, span_id: str, span_text: str, occurrence: str) -> list[TokenEvidence]:
    if not text:
        return []
    base = span_text.find(occurrence)
    if base < 0:
        base = 0
    return [
        TokenEvidence(
            text=token,
            start=start,
            end=end,
            span_id=span_id,
            span_start=base + start,
            span_end=base + end,
        )
        for token, start, end in _token_spans(text)
    ]


def _make_change(
    *,
    sequence: int,
    operation: Operation,
    target: ParsedDocument | None,
    source_sha: str,
) -> Change:
    status, matched = _resolve_match(operation, target)
    before = _target_before(operation, matched, status)
    after = operation.after
    facts = extract_facts(before, after) if status == MatchStatus.UNIQUE else []
    label, label_pending = classify(operation.kind, before, after, facts, operation.instruction)
    review = label_pending
    authority = target.source.authority if target else AuthorityTier.UNAVAILABLE
    if status != MatchStatus.UNIQUE:
        review = True
    change_id = stable_id(source_sha, str(sequence), operation.instruction_span_id, before, after)
    source_span_ids = [operation.instruction_span_id]
    target_span_ids = [matched.span.id] if matched else []
    evidence = [*source_span_ids, *target_span_ids]
    before_span_id = matched.span.id if matched and status == MatchStatus.UNIQUE else operation.instruction_span_id
    before_span_text = matched.text if matched and status == MatchStatus.UNIQUE else operation.instruction
    return Change(
        id=change_id,
        sequence=sequence,
        operation=operation.kind,
        target_citation=operation.target_citation,
        instruction_span_id=operation.instruction_span_id,
        evidence_span_ids=evidence,
        source_span_ids=source_span_ids,
        target_span_ids=target_span_ids,
        before_text=before,
        after_text=after,
        before_tokens=_token_evidence(
            before,
            span_id=before_span_id,
            span_text=before_span_text,
            occurrence=before,
        ),
        after_tokens=_token_evidence(
            after,
            span_id=operation.instruction_span_id,
            span_text=operation.instruction,
            occurrence=after,
        ),
        facts=facts,
        primary_label=label,
        label_judgment_pending=label_pending,
        needs_review=review,
        authority_tier=authority,
        match_status=status,
        rendered_line=render_line(label, facts, before, after),
    )


def _token_spans(text: str) -> list[tuple[str, int, int]]:
    return [(match.group(), match.start(), match.end()) for match in TOKEN_RE.finditer(text)]


def _slice_tokens(text: str, tokens: list[tuple[str, int, int]], start: int, end: int) -> str:
    if start == end or not tokens:
        return ""
    return text[tokens[start][1] : tokens[end - 1][2]]


def apply_unique_change(original: str, before: str, after: str) -> str:
    """Apply one emitted exact span; refuse a non-unique or absent anchor."""
    if not before:
        return original + after
    if original.count(before) != 1:
        raise ValueError("before span must occur exactly once")
    return original.replace(before, after, 1)


def _aligned_provisions(left: ParsedDocument, right: ParsedDocument) -> list[tuple[str, Provision | None, Provision | None]]:
    left_by_key = {item.key.lower(): item for item in left.provisions}
    right_by_key = {item.key.lower(): item for item in right.provisions}
    pairs: list[tuple[str, Provision | None, Provision | None]] = []
    used_right: set[str] = set()
    unmatched_left: list[Provision] = []
    for provision in left.provisions:
        key = provision.key.lower()
        if key in right_by_key:
            pairs.append((key, provision, right_by_key[key]))
            used_right.add(key)
        else:
            unmatched_left.append(provision)

    right_heading: dict[str, list[Provision]] = {}
    for provision in right.provisions:
        if provision.key.lower() in used_right or not provision.heading:
            continue
        right_heading.setdefault(provision.heading.lower(), []).append(provision)
    matched_left: set[str] = set()
    for provision in unmatched_left:
        candidates = right_heading.get(provision.heading.lower(), []) if provision.heading else []
        if len(candidates) == 1:
            candidate = candidates[0]
            pairs.append((provision.heading.lower(), provision, candidate))
            used_right.add(candidate.key.lower())
            matched_left.add(provision.key.lower())
    remaining_left = [item for item in unmatched_left if item.key.lower() not in matched_left]
    remaining_right = [item for item in right.provisions if item.key.lower() not in used_right]
    shared = min(len(remaining_left), len(remaining_right))
    for index in range(shared):
        old = remaining_left[index]
        new = remaining_right[index]
        pairs.append((f"source-order:{old.span.sequence}:{new.span.sequence}", old, new))
    for provision in remaining_left[shared:]:
        pairs.append((provision.key.lower(), provision, None))
    for provision in remaining_right[shared:]:
        pairs.append((provision.key.lower(), None, provision))
    return pairs


def version_changes(left: ParsedDocument, right: ParsedDocument) -> list[Change]:
    changes: list[Change] = []
    sequence = 0
    for key, old, new in _aligned_provisions(left, right):
        old_text = old.text if old else ""
        new_text = new.text if new else ""
        old_tokens = _token_spans(old_text)
        new_tokens = _token_spans(new_text)
        matcher = SequenceMatcher(
            a=[token[0] for token in old_tokens],
            b=[token[0] for token in new_tokens],
            autojunk=False,
        )
        for tag, a1, a2, b1, b2 in matcher.get_opcodes():
            if tag == "equal":
                continue
            before = _slice_tokens(old_text, old_tokens, a1, a2)
            after = _slice_tokens(new_text, new_tokens, b1, b2)
            facts = extract_facts(before, after)
            label, label_pending = classify(OperationKind.VERSION_DIFF, before, after, facts, f"{key} {before} {after}")
            span_ids = [span.id for span in (old.span if old else None, new.span if new else None) if span]
            source_span_ids = [old.span.id] if old else []
            target_span_ids = [new.span.id] if new else []
            change_id = stable_id(left.source.sha256, right.source.sha256, key, str(sequence), before, after)
            changes.append(
                Change(
                    id=change_id,
                    sequence=sequence,
                    operation=OperationKind.VERSION_DIFF,
                    target_citation=key,
                    instruction_span_id=span_ids[-1],
                    evidence_span_ids=span_ids,
                    source_span_ids=source_span_ids,
                    target_span_ids=target_span_ids,
                    before_text=before,
                    after_text=after,
                    before_tokens=_token_evidence(
                        before,
                        span_id=old.span.id if old else span_ids[-1],
                        span_text=old_text,
                        occurrence=before,
                    ),
                    after_tokens=_token_evidence(
                        after,
                        span_id=new.span.id if new else span_ids[-1],
                        span_text=new_text,
                        occurrence=after,
                    ),
                    facts=facts,
                    primary_label=label,
                    label_judgment_pending=label_pending,
                    needs_review=label_pending,
                    authority_tier=AuthorityTier.OFFICIAL_BILL
                    if left.source.authority == right.source.authority == AuthorityTier.OFFICIAL_BILL
                    else right.source.authority,
                    match_status=MatchStatus.UNIQUE,
                    rendered_line=render_line(label, facts, before, after),
                )
            )
            sequence += 1
    return changes


def _coerce_terms(values: Iterable[object]) -> list[dict[str, str | None]]:
    terms: list[dict[str, str | None]] = []
    for value in values:
        if isinstance(value, str):
            terms.append({"term": value, "reason": None})
        elif isinstance(value, dict):
            terms.append(value)
    return terms


def load_member_profile(path: str | None) -> MemberProfile | None:
    if not path:
        return None
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    for committee in data.get("committees", []):
        committee["terms"] = _coerce_terms(committee.get("terms", []))
    district = data.setdefault("district", {"state": ""})
    district["places"] = _coerce_terms(district.get("places", []))
    district["facilities"] = _coerce_terms(district.get("facilities", []))
    data["policy_terms"] = _coerce_terms(data.get("policy_terms", []))
    return MemberProfile.model_validate(data)


def _term_matches(text: str, term: ProfileTerm) -> bool:
    return re.search(rf"(?<!\w){re.escape(term.term.lower())}(?!\w)", text.lower()) is not None


def rank_changes(changes: list[Change], profile: MemberProfile | None) -> list[Change]:
    for change in changes:
        text = f"{change.before_text} {change.after_text}".lower()
        evidence: list[RelevanceEvidence] = []
        if profile:
            district_terms = [*profile.district.places, *profile.district.facilities]
            for term in district_terms:
                if _term_matches(text, term):
                    evidence.append(
                        RelevanceEvidence(
                            tier=1,
                            kind="district",
                            term=term.term,
                            reason=term.reason or f"District match: {term.term}",
                        )
                    )
            for committee in profile.committees:
                for term in committee.terms:
                    if _term_matches(text, term):
                        evidence.append(
                            RelevanceEvidence(
                                tier=2,
                                kind="committee",
                                term=term.term,
                                reason=term.reason or f"Committee match: {committee.name} — {term.term}",
                            )
                        )
            for term in profile.policy_terms:
                if _term_matches(text, term):
                    evidence.append(
                        RelevanceEvidence(
                            tier=3,
                            kind="policy",
                            term=term.term,
                            reason=term.reason or f"Office policy match: {term.term}",
                        )
                    )
        default_tier = 5 if change.primary_label == Label.TECHNICAL else 4
        change.relevance_evidence = evidence
        change.relevance_tier = min((item.tier for item in evidence), default=default_tier)
    return sorted(changes, key=lambda item: (item.relevance_tier, -len(item.relevance_evidence), item.sequence))


def shape_counts(changes: list[Change]) -> dict[Label, int]:
    counts = {label: 0 for label in Label}
    for change in changes:
        counts[change.primary_label] += 1
    return counts


def build_cross_references(result: RunResult, parsed_documents: list[ParsedDocument]) -> list[CrossReference]:
    targets = {change.target_citation for change in result.changes if change.target_citation}
    changed_spans = {
        span_id
        for change in result.changes
        for span_id in [change.instruction_span_id, *change.target_span_ids]
    }
    references: list[CrossReference] = []
    seen: set[tuple[str, str]] = set()
    for document in parsed_documents:
        for provision in document.provisions:
            if provision.span.id in changed_spans:
                continue
            for citation in CITATION_RE.findall(provision.text):
                normalized = normalize_text(citation)
                for target in targets:
                    if normalized.lower() == target.lower() and (provision.span.id, target) not in seen:
                        seen.add((provision.span.id, target))
                        references.append(CrossReference(source_span_id=provision.span.id, target_citation=target))
    return references


class Analyzer:
    def __init__(self, store: Store, loader: SourceLoader):
        self.store = store
        self.loader = loader

    def analyze(self, request: RunRequest, run_id: str | None = None) -> tuple[RunResult, list[ParsedDocument]]:
        run_id = run_id or uuid.uuid4().hex[:16]
        self.store.create_run(run_id, request)
        try:
            return self._analyze(request, run_id)
        except Exception as error:
            self.store.fail_run(run_id, str(error))
            raise

    def _analyze(self, request: RunRequest, run_id: str) -> tuple[RunResult, list[ParsedDocument]]:
        started = time.perf_counter()
        source_document, source_raw = self.loader.load(request.source)
        source = parse_xml_document(source_document, source_raw)
        self._save_provisions(source)
        parsed_documents = [source]
        source_records = [source_document]
        target: ParsedDocument | None = None
        if request.target:
            target_document, target_raw = self.loader.load(request.target)
            target = parse_xml_document(target_document, target_raw)
            self._save_provisions(target)
            parsed_documents.append(target)
            source_records.append(target_document)

        gaps: list[str] = []
        if request.mode == Mode.VERSION_VERSION:
            assert target is not None
            changes = version_changes(source, target)
        else:
            operations = parse_operations(source)
            if not operations:
                gaps.append("No supported amendatory instructions were found in the source XML.")
            changes = []
            for sequence, operation in enumerate(operations):
                operation_target = target
                if operation_target is None and operation.target_citation:
                    cached = self.store.find_document(operation.target_citation)
                    if cached and cached.sha256 != source_document.sha256:
                        raw = self.loader.load_cached(cached)
                        operation_target = parse_xml_document(cached, raw)
                        self._save_provisions(operation_target)
                        if all(item.source.sha256 != cached.sha256 for item in parsed_documents):
                            parsed_documents.append(operation_target)
                            source_records.append(cached)
                changes.append(
                    _make_change(
                        sequence=sequence,
                        operation=operation,
                        target=operation_target,
                        source_sha=source.source.sha256,
                    )
                )
            unresolved = sum(change.match_status != MatchStatus.UNIQUE for change in changes)
            if unresolved:
                gaps.append(f"{unresolved} change(s) lack a unique authoritative baseline match.")

        profile = load_member_profile(request.member_profile)
        changes = rank_changes(changes, profile)
        currency_values = sorted({item.current_through for item in source_records if item.current_through})
        result = RunResult(
            id=run_id,
            status="complete",
            mode=request.mode,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
            sources=source_records,
            baseline_currency="; ".join(currency_values) or None,
            shape=shape_counts(changes),
            changes=changes,
            coverage_gaps=gaps,
        )
        self.store.save_result(result)
        return result, parsed_documents

    def _save_provisions(self, document: ParsedDocument) -> None:
        self.store.save_provisions(
            document.source.sha256,
            [
                {
                    "provision_id": provision.id,
                    "key": provision.key,
                    "heading": provision.heading,
                    "sequence": provision.span.sequence,
                    "span_id": provision.span.id,
                    "text": provision.text,
                }
                for provision in document.provisions
            ],
        )

    def attach_cross_references(self, run_id: str, parsed_documents: list[ParsedDocument]) -> RunResult:
        result = self.store.get_result(run_id)
        if result is None:
            raise KeyError(run_id)
        result.cross_references = build_cross_references(result, parsed_documents)
        self.store.save_result(result)
        return result
