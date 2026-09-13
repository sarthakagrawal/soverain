from __future__ import annotations

import hashlib

import pytest

from winnow.models import AuthorityTier, DocumentKind, DocumentRef
from winnow.sources import (
    SourceError,
    SourceLoader,
    infer_currency,
    safe_xml,
    validate_official_url,
    verify_premis_sha256,
)
from winnow.storage import Store


def test_only_official_https_hosts_are_allowed() -> None:
    validate_official_url("https://www.congress.gov/119/bills/hr1/example.xml")
    validate_official_url("https://rules.house.gov/files/example.xml")
    with pytest.raises(SourceError):
        validate_official_url("http://www.congress.gov/example.xml")
    with pytest.raises(SourceError):
        validate_official_url("https://example.com/bill.xml")


def test_pdf_and_external_entities_are_rejected() -> None:
    with pytest.raises(SourceError, match="PDF"):
        safe_xml(b"%PDF-1.7")
    with pytest.raises(SourceError):
        safe_xml(b'<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><foo>&xxe;</foo>')


def test_source_is_cached_immutably(tmp_path, fixtures) -> None:
    store = Store(tmp_path / "winnow.db")
    loader = SourceLoader(tmp_path, store)
    document, raw = loader.load(
        DocumentRef(
            kind=DocumentKind.BILL,
            path=str(fixtures / "bill.xml"),
            authority=AuthorityTier.OFFICIAL_BILL,
            citation="test bill",
        )
    )
    assert document.sha256 == hashlib.sha256(raw).hexdigest()
    assert loader.load_cached(document) == raw
    assert store.find_document("test bill") == document


def test_same_bytes_can_have_multiple_baseline_citations(tmp_path, fixtures) -> None:
    store = Store(tmp_path / "winnow.db")
    loader = SourceLoader(tmp_path, store)
    first, _ = loader.load(
        DocumentRef(kind=DocumentKind.OFFICIAL_XML, path=str(fixtures / "code.xml"), citation="52 U.S.C. 20502")
    )
    second, _ = loader.load(
        DocumentRef(kind=DocumentKind.OFFICIAL_XML, path=str(fixtures / "code.xml"), citation="Title 52 baseline")
    )
    assert first.sha256 == second.sha256
    assert store.find_document("52 U.S.C. 20502").sha256 == first.sha256
    assert store.find_document("Title 52 baseline").sha256 == first.sha256


def test_official_url_uses_immutable_offline_cache(tmp_path, fixtures, monkeypatch) -> None:
    store = Store(tmp_path / "winnow.db")
    loader = SourceLoader(tmp_path, store)
    url = "https://www.congress.gov/119/bills/hr1/BILLS-119hr1ih.xml"
    raw = (fixtures / "bill.xml").read_bytes()
    monkeypatch.setattr(loader, "_download", lambda _: raw)
    first, _ = loader.load(DocumentRef(kind=DocumentKind.BILL, url=url, citation=url))
    monkeypatch.setattr(loader, "_download", lambda _: (_ for _ in ()).throw(AssertionError("network used")))
    second, cached_raw = loader.load(DocumentRef(kind=DocumentKind.BILL, url=url, citation=url))
    assert second.sha256 == first.sha256
    assert cached_raw == raw


def test_premis_hash_verification() -> None:
    raw = b"<bill/>"
    digest = hashlib.sha256(raw).hexdigest()
    premis = f"<premis><messageDigest>{digest}</messageDigest></premis>".encode()
    assert verify_premis_sha256(raw, premis) is True
    assert verify_premis_sha256(b"<other/>", premis) is False


def test_baseline_currency_is_source_backed() -> None:
    assert infer_currency(b"<usc><note>Current through Public Law 119-102</note></usc>") == "Public Law 119-102"
