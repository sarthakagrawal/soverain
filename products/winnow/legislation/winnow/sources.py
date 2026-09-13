from __future__ import annotations

import hashlib
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import httpx
from defusedxml import ElementTree

from .models import AuthorityTier, DocumentKind, DocumentRef, SourceDocument
from .storage import Store


ALLOWED_HOSTS = {
    "api.congress.gov",
    "congress.gov",
    "docs.house.gov",
    "govinfo.gov",
    "rules.house.gov",
    "uscode.house.gov",
    "www.congress.gov",
    "www.govinfo.gov",
}
MAX_XML_BYTES = 50 * 1024 * 1024
CANONICAL_RE = re.compile(
    r"^(?P<congress>\d{1,3}):(?P<type>[a-z]+):(?P<number>\d+):(?P<version>[a-z0-9]+)$",
    re.IGNORECASE,
)


class SourceError(ValueError):
    pass


def parse_document_ref(
    value: str,
    *,
    kind: DocumentKind,
    authority: AuthorityTier | None = None,
) -> DocumentRef:
    value = value.strip()
    match = CANONICAL_RE.fullmatch(value)
    if match:
        fields = match.groupdict()
        return DocumentRef(
            kind=kind,
            congress=int(fields["congress"]),
            document_type=fields["type"].lower(),
            number=int(fields["number"]),
            version=fields["version"].lower(),
            citation=value,
            authority=authority or AuthorityTier.OFFICIAL_BILL,
        )
    if value.startswith("https://"):
        return DocumentRef(kind=kind, url=value, citation=value, authority=authority)
    return DocumentRef(kind=kind, path=value, citation=Path(value).name, authority=authority)


def canonical_url(reference: DocumentRef) -> str | None:
    if reference.url:
        return reference.url
    if reference.kind == DocumentKind.BILL and all(
        (reference.congress, reference.document_type, reference.number, reference.version)
    ):
        stem = f"{reference.document_type}{reference.number}"
        package = f"BILLS-{reference.congress}{stem}{reference.version}"
        return f"https://www.congress.gov/{reference.congress}/bills/{stem}/{package}.xml"
    return None


def validate_official_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise SourceError("only HTTPS URLs on official congressional hosts are allowed")
    if parsed.username or parsed.password:
        raise SourceError("credentials are not allowed in source URLs")


def safe_xml(raw: bytes) -> None:
    if len(raw) > MAX_XML_BYTES:
        raise SourceError(f"XML exceeds the {MAX_XML_BYTES // (1024 * 1024)} MB limit")
    if raw.lstrip().startswith(b"%PDF"):
        raise SourceError("official structured XML is unavailable; PDF/OCR input is unsupported")
    try:
        ElementTree.fromstring(raw)
    except Exception as error:
        raise SourceError(f"source is not safe, well-formed XML: {error}") from error


def infer_authority(reference: DocumentRef, url: str | None) -> AuthorityTier:
    if reference.authority:
        return reference.authority
    if url and "uscode.house.gov" in url:
        return AuthorityTier.OFFICIAL_CODE
    if url and ("/COMPS-" in url or "/comps" in url.lower()):
        return AuthorityTier.HOUSE_COMPILATION
    if reference.kind in {DocumentKind.BILL, DocumentKind.AMENDMENT}:
        return AuthorityTier.OFFICIAL_BILL
    return AuthorityTier.UNAVAILABLE


class SourceLoader:
    def __init__(self, runtime_dir: Path, store: Store):
        self.runtime_dir = runtime_dir
        self.cache_dir = runtime_dir / "sources"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.store = store

    def load(self, reference: DocumentRef) -> tuple[SourceDocument, bytes]:
        url = self._resolve_url(reference)
        citation = reference.citation or self._citation(reference, url)
        if url and (cached := self.store.find_document(citation)) and cached.official_url == url:
            return cached, self.load_cached(cached)
        if reference.xml_text is not None:
            raw = reference.xml_text.encode("utf-8")
        elif reference.path:
            raw = Path(reference.path).expanduser().resolve().read_bytes()
        elif url:
            validate_official_url(url)
            raw = self._download(url)
        else:
            raise SourceError("document reference could not be resolved")

        safe_xml(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cache_path = self.cache_dir / f"{digest}.xml"
        if not cache_path.exists():
            cache_path.write_bytes(raw)
        premis_verified = self._verify_govinfo_premis(url, raw) if url else None
        document = SourceDocument(
            sha256=digest,
            kind=reference.kind,
            authority=infer_authority(reference, url),
            citation=citation,
            official_url=url,
            retrieved_at=datetime.now(UTC),
            current_through=reference.current_through or infer_currency(raw),
            premis_sha256_verified=premis_verified,
            cache_path=str(cache_path),
        )
        self.store.save_document(document)
        return document, raw

    def load_cached(self, document: SourceDocument) -> bytes:
        raw = Path(document.cache_path).read_bytes()
        if hashlib.sha256(raw).hexdigest() != document.sha256:
            raise SourceError("cached source hash no longer matches its provenance record")
        safe_xml(raw)
        return raw

    def _download(self, url: str) -> bytes:
        current_url = url
        with httpx.Client(follow_redirects=False, timeout=30.0) as client:
            for _ in range(4):
                validate_official_url(current_url)
                with client.stream("GET", current_url, headers={"Accept": "application/xml,text/xml"}) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise SourceError("official source returned a redirect without a destination")
                        current_url = urljoin(current_url, location)
                        validate_official_url(current_url)
                        continue
                    response.raise_for_status()
                    content_type = response.headers.get("content-type", "").lower()
                    if "pdf" in content_type:
                        raise SourceError("official structured XML is unavailable; PDF/OCR input is unsupported")
                    chunks: list[bytes] = []
                    size = 0
                    for chunk in response.iter_bytes():
                        size += len(chunk)
                        if size > MAX_XML_BYTES:
                            raise SourceError("download exceeded the XML size limit")
                        chunks.append(chunk)
                    return b"".join(chunks)
        raise SourceError("official source exceeded the redirect limit")

    def _resolve_url(self, reference: DocumentRef) -> str | None:
        if url := canonical_url(reference):
            return url
        if reference.kind != DocumentKind.AMENDMENT or not all(
            (reference.congress, reference.document_type, reference.number)
        ):
            return None
        api_key = os.environ.get("CONGRESS_API_KEY")
        if not api_key:
            raise SourceError(
                "canonical amendment discovery requires CONGRESS_API_KEY; alternatively provide an official XML URL or upload"
            )
        endpoint = (
            f"https://api.congress.gov/v3/amendment/{reference.congress}/"
            f"{reference.document_type}/{reference.number}/text"
        )
        with httpx.Client(timeout=30.0) as client:
            response = client.get(endpoint, params={"format": "json", "api_key": api_key})
            response.raise_for_status()
            payload = response.json()
        versions = payload.get("textVersions", payload.get("text_versions", []))
        if isinstance(versions, dict):
            versions = versions.get("item", versions.get("items", []))
        for version in versions:
            if reference.version and version.get("type", "").lower() != reference.version.lower():
                continue
            formats = version.get("formats", [])
            if isinstance(formats, dict):
                formats = formats.get("item", formats.get("items", []))
            for item in formats:
                if "xml" in item.get("type", "").lower():
                    url = item.get("url") or item.get("URL")
                    if url:
                        validate_official_url(url)
                        return url
        raise SourceError(
            "Congress.gov exposes no official structured XML for this amendment version; PDF/HTML fallback is unsupported"
        )

    def _verify_govinfo_premis(self, url: str, raw: bytes) -> bool | None:
        match = re.search(r"https://www\.govinfo\.gov/content/pkg/([^/]+)/", url)
        if not match:
            return None
        premis_url = f"https://www.govinfo.gov/metadata/pkg/{match.group(1)}/premis.xml"
        try:
            premis = self._download(premis_url)
            return verify_premis_sha256(raw, premis)
        except (httpx.HTTPError, SourceError):
            return None

    @staticmethod
    def _citation(reference: DocumentRef, url: str | None) -> str:
        if reference.congress and reference.document_type and reference.number and reference.version:
            return f"{reference.congress}:{reference.document_type}:{reference.number}:{reference.version}"
        return url or "uploaded XML"


def verify_premis_sha256(raw: bytes, premis_xml: bytes) -> bool | None:
    """Check a PREMIS sha256 value when one is present; return None when absent."""
    safe_xml(premis_xml)
    root = ElementTree.fromstring(premis_xml)
    values = [text.strip().lower() for text in root.itertext() if text and len(text.strip()) == 64]
    if not values:
        return None
    return hashlib.sha256(raw).hexdigest().lower() in values


def infer_currency(raw: bytes) -> str | None:
    """Read a published current-through marker without inferring beyond source text."""
    root = ElementTree.fromstring(raw)
    text = re.sub(r"\s+", " ", " ".join(root.itertext()))[:100_000]
    patterns = (
        r"(?:current|curren(?:t|cy))\s+through\s+(Public Law\s+\d+-\d+(?:\s*\([^)]*\))?)",
        r"(Public Law\s+\d+-\d+)\s+\([^)]*\)\s*,?\s*(?:except|not including)",
        r"as amended through\s+(Public Law\s+\d+-\d+)",
    )
    for pattern in patterns:
        if match := re.search(pattern, text, re.I):
            return match.group(1)
    return None
