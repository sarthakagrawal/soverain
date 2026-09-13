from __future__ import annotations

import json

import pytest
from hypothesis import given, strategies as st

from winnow.core import (
    Analyzer,
    apply_unique_change,
    extract_facts,
    parse_operations,
    parse_xml_document,
    shape_counts,
    version_changes,
)
from winnow.models import (
    AtomOrigin,
    AuthorityTier,
    DocumentKind,
    DocumentRef,
    FactKind,
    Label,
    MatchStatus,
    Mode,
    RunRequest,
    SourceDocument,
)
from winnow.sources import SourceLoader
from winnow.storage import Store


def source_record(path, kind=DocumentKind.BILL, authority=AuthorityTier.OFFICIAL_BILL) -> SourceDocument:
    raw = path.read_bytes()
    import hashlib
    from datetime import UTC, datetime

    return SourceDocument(
        sha256=hashlib.sha256(raw).hexdigest(),
        kind=kind,
        authority=authority,
        citation=path.name,
        retrieved_at=datetime.now(UTC),
        cache_path=str(path),
    )


def test_amendatory_parser_finds_structural_operations(fixtures) -> None:
    document = parse_xml_document(source_record(fixtures / "bill.xml"), (fixtures / "bill.xml").read_bytes())
    operations = parse_operations(document)
    assert [operation.kind.value for operation in operations] == [
        "strike_insert",
        "strike_insert",
        "insert_after",
        "strike_insert",
    ]
    assert operations[0].target_citation == "52 U.S.C. 20502"


@pytest.mark.parametrize(
    ("instruction", "kind"),
    [
        ('Section 1 of title 1, United States Code, is amended by striking “old”.', "strike"),
        ('Section 1 of title 1, United States Code, is amended by inserting “new” before “old”.', "insert_before"),
        ('Section 1 of title 1, United States Code, is amended by inserting “new” after “old”.', "insert_after"),
        ('Section 1 of title 1, United States Code, is amended by adding at the end: “new”.', "add"),
        ('Section 1 of title 1, United States Code, is repealed.', "repeal"),
        ('Section 1 of title 1, United States Code, is amended to read as follows: “new”.', "replace"),
        ('Section 1 of title 1, United States Code, is amended by redesignating paragraph (1) as paragraph (2).', "redesignate"),
        ('Section 1 of title 1, United States Code, is amended in the prescribed manner.', "unsupported"),
    ],
)
def test_every_supported_operation_and_unknown_instruction_remain_visible(fixtures, instruction, kind) -> None:
    raw = f'<bill><section id="s"><text>{instruction}</text></section></bill>'.encode()
    operations = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))
    assert operations and operations[0].kind.value == kind


@pytest.mark.parametrize(
    ("instruction", "kind", "after", "anchor"),
    [
        (
            'Section 1 is amended by striking the date specified in section 2 and inserting <quote>February 16, 2018</quote>.',
            "replace",
            "February 16, 2018",
            "",
        ),
        (
            'Section 1 is amended by inserting <quote>new matter</quote> before the comma at the end.',
            "insert_before",
            "new matter",
            "the comma at the end",
        ),
        (
            'Section 1 is amended by inserting after the first sentence the following sentence: <quote>New sentence.</quote>',
            "insert_after",
            "New sentence.",
            "the first sentence",
        ),
    ],
)
def test_real_house_instruction_variants_preserve_inserted_span(fixtures, instruction, kind, after, anchor) -> None:
    raw = f'<bill><section id="s"><text>{instruction}</text></section></bill>'.encode()
    operations = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))
    assert [(operation.kind.value, operation.after, operation.anchor) for operation in operations] == [
        (kind, after, anchor)
    ]


def test_quoted_block_keeps_literal_insertion_prefix(fixtures) -> None:
    raw = b'''<bill><section id="s"><text>Section 1 is amended.</text><paragraph id="p"><text>by striking <quote>there is appropriated for each</quote> and inserting \xe2\x80\x9cthere is appropriated\xe2\x80\x94</text><quoted-block><subparagraph><enum>(A)</enum><text>for each</text></subparagraph></quoted-block></paragraph></section></bill>'''
    operations = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))
    assert operations[0].before == "there is appropriated for each"
    assert operations[0].after == "there is appropriated\u2014 (A) for each"


def test_context_only_amendment_leadin_is_not_a_duplicate_change(fixtures) -> None:
    raw = b'''<bill><section id="s"><text>Section 1 is amended\xe2\x80\x94</text><paragraph><text>by striking <quote>old</quote> and inserting <quote>new</quote>.</text></paragraph></section></bill>'''
    operations = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))
    assert [operation.kind.value for operation in operations] == ["strike_insert"]


def test_range_strike_resolves_exact_baseline_span(fixtures) -> None:
    raw = b'''<bill><section><text>Section 1 of title 1, United States Code, is amended by striking <quote>alpha</quote> and all that follows through <quote>omega</quote> and inserting <quote>replacement</quote>.</text></section></bill>'''
    operation = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))[0]
    assert operation.range_start == "alpha"
    assert operation.range_end == "omega"

    target_raw = b'<usc><section><header>1 U.S.C. 1</header><text>prefix alpha middle omega suffix</text></section></usc>'
    target = parse_xml_document(
        source_record(fixtures / "code.xml", kind=DocumentKind.OFFICIAL_XML, authority=AuthorityTier.OFFICIAL_CODE),
        target_raw,
    )
    target.source.current_through = "Public Law 119-1"
    from winnow.core import _resolve_match, _target_before

    status, provision = _resolve_match(operation, target)
    assert status == MatchStatus.UNIQUE
    assert _target_before(operation, provision, status) == "alpha middle omega"


def test_plural_redesignation_emits_each_exact_enumerator(fixtures) -> None:
    raw = b'''<bill><section><text>Section 1 is amended by redesignating subclauses (I) through (III) as items (aa) through (cc), respectively, and adjusting the margins accordingly.</text></section></bill>'''
    operations = parse_operations(parse_xml_document(source_record(fixtures / "bill.xml"), raw))
    assert [(operation.before, operation.after) for operation in operations] == [
        ("(I)", "(aa)"),
        ("(II)", "(bb)"),
        ("(III)", "(cc)"),
    ]


def test_bill_law_analysis_is_exact_ranked_and_counted(tmp_path, fixtures) -> None:
    store = Store(tmp_path / "winnow.db")
    loader = SourceLoader(tmp_path, store)
    analyzer = Analyzer(store, loader)
    request = RunRequest(
        mode=Mode.BILL_LAW,
        source=DocumentRef(kind=DocumentKind.BILL, path=str(fixtures / "bill.xml"), authority=AuthorityTier.OFFICIAL_BILL),
        target=DocumentRef(
            kind=DocumentKind.OFFICIAL_XML,
            path=str(fixtures / "code.xml"),
            authority=AuthorityTier.OFFICIAL_CODE,
            current_through="Public Law 119-102",
        ),
        member_profile=str(fixtures / "member.example.yaml"),
    )
    result, _ = analyzer.analyze(request)
    assert len(result.changes) == 4
    assert sum(result.shape.values()) == 4
    assert result.shape[Label.FUNDING] == 1
    assert result.shape[Label.DEADLINE] == 1
    assert all(change.match_status == MatchStatus.UNIQUE for change in result.changes)
    assert all(change.verified for change in result.changes)
    funding = next(change for change in result.changes if change.primary_label == Label.FUNDING)
    assert funding.facts[0].before == "$5,000,000"
    assert funding.facts[0].after == "$8,000,000"
    assert funding.facts[0].normalized_after == "8000000"
    insertion = next(change for change in result.changes if "Juneau" in change.after_text)
    assert insertion.relevance_tier == 1
    assert insertion.relevance_evidence[0].reason == "District match: Juneau"
    assert all(change.source_span_ids for change in result.changes)
    assert all(change.target_span_ids for change in result.changes)
    assert all(token.span_id in change.evidence_span_ids for change in result.changes for token in change.before_tokens)
    assert all(token.span_id in change.evidence_span_ids for change in result.changes for token in change.after_tokens)
    with store.connect() as connection:
        assert connection.execute("SELECT count(*) FROM provisions").fetchone()[0] == 6
        assert connection.execute("SELECT count(*) FROM changes").fetchone()[0] == 4


def test_missing_baseline_never_asserts_fact(tmp_path, fixtures) -> None:
    store = Store(tmp_path / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path, store))
    result, _ = analyzer.analyze(
        RunRequest(
            mode=Mode.BILL_LAW,
            source=DocumentRef(kind=DocumentKind.BILL, path=str(fixtures / "bill.xml")),
        )
    )
    assert all(change.match_status == MatchStatus.MISSING for change in result.changes)
    assert all(change.needs_review for change in result.changes)
    assert all(not change.facts for change in result.changes)


def test_failed_source_run_is_recorded(tmp_path) -> None:
    store = Store(tmp_path / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path, store))
    with pytest.raises(Exception):
        analyzer.analyze(
            RunRequest(
                mode=Mode.BILL_LAW,
                source=DocumentRef(kind=DocumentKind.BILL, path=str(tmp_path / "missing.xml")),
            ),
            run_id="failed-run",
        )
    assert store.list_runs()[0]["status"] == "failed"


def test_version_mode_uses_the_same_change_contract(fixtures) -> None:
    old = parse_xml_document(source_record(fixtures / "version_old.xml"), (fixtures / "version_old.xml").read_bytes())
    new = parse_xml_document(source_record(fixtures / "version_new.xml"), (fixtures / "version_new.xml").read_bytes())
    changes = version_changes(old, new)
    assert changes
    assert all(change.operation.value == "version_diff" for change in changes)
    assert any(change.primary_label == Label.FUNDING for change in changes)
    assert any(change.primary_label == Label.DEADLINE for change in changes)
    assert all(change.source_span_ids or change.target_span_ids for change in changes)


def test_version_alignment_falls_back_to_source_order(fixtures) -> None:
    old_raw = b'<bill><section id="old-id"><header>Old heading</header><text>The amount is $1.</text></section></bill>'
    new_raw = b'<bill><section id="new-id"><header>New heading</header><text>The amount is $2.</text></section></bill>'
    old = parse_xml_document(source_record(fixtures / "version_old.xml"), old_raw)
    new = parse_xml_document(source_record(fixtures / "version_new.xml"), new_raw)
    changes = version_changes(old, new)
    assert any(change.before_text == "$1" and change.after_text == "$2" for change in changes)


def test_amendment_mode_uses_the_same_engine(tmp_path, fixtures) -> None:
    store = Store(tmp_path / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path, store))
    result, _ = analyzer.analyze(
        RunRequest(
            mode=Mode.AMENDMENT_BILL,
            source=DocumentRef(kind=DocumentKind.AMENDMENT, path=str(fixtures / "amendment.xml")),
            target=DocumentRef(
                kind=DocumentKind.BILL,
                path=str(fixtures / "version_old.xml"),
                authority=AuthorityTier.OFFICIAL_BILL,
            ),
        )
    )
    assert result.mode == Mode.AMENDMENT_BILL
    assert result.changes
    assert all(change.operation.value != "version_diff" for change in result.changes)


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("eligible applicant", "qualified applicant"),
        ("a person residing in the State", "a citizen residing in the State"),
        ("may receive assistance", "may apply for assistance"),
    ],
)
def test_unprovable_change_never_asserts_an_effect(tmp_path, before, after) -> None:
    store = Store(tmp_path / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path, store))
    source = f'<bill><section id="s"><text>Section 1 of title 1, United States Code, is amended by striking “{before}” and inserting “{after}”.</text></section></bill>'
    result, _ = analyzer.analyze(
        RunRequest(mode=Mode.BILL_LAW, source=DocumentRef(kind=DocumentKind.BILL, xml_text=source))
    )
    change = result.changes[0]
    assert change.needs_review
    assert not change.facts
    assert change.before_text == before
    assert change.after_text == after
    assert "review" in change.rendered_line[0].text.lower()


@pytest.mark.parametrize(
    ("instruction", "baseline", "expected"),
    [
        ('striking “$1” and inserting “$2”', '$1', Label.FUNDING),
        ('striking “January 1, 2025” and inserting “January 2, 2025”', 'January 1, 2025', Label.DEADLINE),
        ('inserting “a new program” after “the program”', 'the program', Label.NEW),
        ('redesignating paragraph (1) as paragraph (2)', 'paragraph (1)', Label.TECHNICAL),
        ('striking “eligible person” and inserting “qualified person”', 'eligible person', Label.ELIGIBILITY),
    ],
)
def test_shape_counts_match_five_hand_counted_examples(tmp_path, instruction, baseline, expected) -> None:
    store = Store(tmp_path / expected.value / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path / expected.value, store))
    source = f'<bill><section id="s"><text>Section 1 of title 1, United States Code, is amended by {instruction}.</text></section></bill>'
    target = f'<usc><section id="s"><header>1 U.S.C. 1</header><text>{baseline}</text></section></usc>'
    result, _ = analyzer.analyze(
        RunRequest(
            mode=Mode.BILL_LAW,
            source=DocumentRef(kind=DocumentKind.BILL, xml_text=source),
            target=DocumentRef(
                kind=DocumentKind.OFFICIAL_XML,
                xml_text=target,
                authority=AuthorityTier.OFFICIAL_CODE,
                current_through="Public Law 119-1",
            ),
        )
    )
    assert len(result.changes) == 1
    assert result.shape[expected] == 1
    assert sum(result.shape.values()) == len(result.changes)


def test_code_baseline_without_currency_cannot_be_verified(tmp_path) -> None:
    store = Store(tmp_path / "winnow.db")
    analyzer = Analyzer(store, SourceLoader(tmp_path, store))
    source = '<bill><section id="s"><text>Section 1 of title 1, United States Code, is amended by striking “old” and inserting “new”.</text></section></bill>'
    target = '<usc><section id="s"><header>1 U.S.C. 1</header><text>old</text></section></usc>'
    result, _ = analyzer.analyze(
        RunRequest(
            mode=Mode.BILL_LAW,
            source=DocumentRef(kind=DocumentKind.BILL, xml_text=source),
            target=DocumentRef(kind=DocumentKind.OFFICIAL_XML, xml_text=target, authority=AuthorityTier.OFFICIAL_CODE),
        )
    )
    assert result.changes[0].match_status == MatchStatus.MISSING
    assert not result.changes[0].verified


def test_twenty_hand_labeled_facts_are_verbatim(fixtures) -> None:
    gold = json.loads((fixtures / "facts_gold.json").read_text())
    assert len(gold) == 20 and len({item["bill"] for item in gold}) == 5
    for item in gold:
        facts = extract_facts(item["before"], item["after"])
        selected = next(fact for fact in facts if fact.kind.value == item["kind"])
        assert selected.before == item["before"]
        assert selected.after == item["after"]


def test_house_comparative_print_gold_spans_are_emitted(fixtures) -> None:
    gold = json.loads((fixtures / "comparative_print_gold.json").read_text())
    for item in gold:
        source = f'<bill><section id="s"><text>Section 1 of title 1, United States Code, is amended by striking “{item["before"]}” and inserting “{item["after"]}”.</text></section></bill>'.encode()
        baseline = f'<usc><section id="s"><header>1 U.S.C. 1</header><text>The rule applies {item["before"]}.</text></section></usc>'.encode()
        left_record = source_record(fixtures / "bill.xml")
        left_record = left_record.model_copy(update={"sha256": "a" * 64})
        right_record = source_record(fixtures / "code.xml", DocumentKind.OFFICIAL_XML, AuthorityTier.OFFICIAL_CODE)
        right_record = right_record.model_copy(update={"sha256": "b" * 64, "current_through": "Public Law 115-100"})
        operation = parse_operations(parse_xml_document(left_record, source))[0]
        from winnow.core import _make_change

        change = _make_change(
            sequence=0,
            operation=operation,
            target=parse_xml_document(right_record, baseline),
            source_sha=left_record.sha256,
        )
        assert change.before_text == item["before"]
        assert change.after_text == item["after"]
        assert change.verified


@given(
    before=st.from_regex(r"[A-Za-z]{1,12}", fullmatch=True),
    after=st.from_regex(r"[A-Za-z]{1,12}", fullmatch=True),
)
def test_rendered_atoms_never_gain_an_unapproved_origin(before: str, after: str) -> None:
    from winnow.core import render_line

    atoms = render_line(Label.OTHER, [], before, after)
    assert {atom.origin for atom in atoms} <= set(AtomOrigin)
    assert all(atom.origin != AtomOrigin.SOURCE_TEXT or atom.text in {before, after} for atom in atoms)


@given(
    prefix=st.from_regex(r"[0-9 ]{0,20}", fullmatch=True),
    before=st.from_regex(r"[A-Za-z]{1,12}", fullmatch=True),
    after=st.from_regex(r"[A-Za-z]{1,12}", fullmatch=True),
    suffix=st.from_regex(r"[0-9 ]{0,20}", fullmatch=True),
)
def test_applying_emitted_exact_span_reconstructs_target(prefix: str, before: str, after: str, suffix: str) -> None:
    original = f"{prefix}<{before}>{suffix}"
    expected = f"{prefix}<{after}>{suffix}"
    assert apply_unique_change(original, before, after) == expected
