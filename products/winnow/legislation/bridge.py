from __future__ import annotations
import base64
import io
import json
import re
import sys
import tempfile
from datetime import UTC, datetime
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin

from winnow.core import Analyzer, parse_xml_document
from winnow.models import AuthorityTier, DocumentKind, DocumentRef, RunRequest, SourceDocument
from winnow.sources import SourceLoader
from winnow.storage import Store


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.ignored = 0
        self.head = False
        self.title = False
        self.title_parts = []
        self.metadata = {}
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {"script", "style", "noscript", "template"}:
            self.ignored += 1
        if tag == "head":
            self.head = True
        if tag == "title":
            self.title = True
        if tag == "meta":
            key = attrs.get("name", attrs.get("property", "")).lower()
            if key:
                self.metadata.setdefault(key, []).append(attrs.get("content", ""))
        if tag == "a" and attrs.get("href"):
            self.links.append(attrs["href"])
        if tag in {"p", "div", "section", "article", "h1", "h2", "h3", "li", "br", "tr"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript", "template"}:
            self.ignored = max(0, self.ignored - 1)
        if tag == "head":
            self.head = False
        if tag == "title":
            self.title = False
        if tag in {"p", "div", "section", "article", "li", "tr"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if self.title:
            self.title_parts.append(data)
        if not self.ignored and not self.head:
            self.parts.append(data)


def raw_bytes(request):
    raw = base64.b64decode(request["data"], validate=True)
    if len(raw) > 16 * 1024 * 1024:
        raise ValueError("Source exceeds the 16 MB extraction limit.")
    return raw


def extract(request):
    raw = raw_bytes(request)
    fmt = request["format"]
    gaps = []
    meta = {}
    sections = []
    links = []
    if fmt == "pdf":
        from pypdf import PdfReader
        pdf = PdfReader(io.BytesIO(raw), strict=True)
        if pdf.is_encrypted:
            raise ValueError("Encrypted PDF requires an unlocked source.")
        if len(pdf.pages) > 1000:
            raise ValueError("PDF exceeds the 1000-page extraction limit.")
        pages = [p.extract_text() or "" for p in pdf.pages]
        text = "\n\n".join(pages)
        if not text.strip():
            raise ValueError("This PDF has no extractable text. OCR is not verified source text.")
        gaps.append("PDF text is an extracted projection; layout, reading order, and images require the original PDF.")
        for i, page in enumerate(pages):
            if not page.strip():
                gaps.append("Page " + str(i + 1) + " has no extractable text.")
        meta["title"] = str((pdf.metadata or {}).get("/Title", "") or "")
    elif fmt == "html":
        decoded = raw.decode("utf-8-sig", errors="strict")
        parser = Page()
        parser.feed(decoded)
        text = "\n".join(line.strip() for line in "".join(parser.parts).splitlines() if line.strip())
        def first(*names):
            return next((parser.metadata[n][0] for n in names if parser.metadata.get(n)), "")
        meta = {"title": first("citation_title", "og:title") or "".join(parser.title_parts).strip(),
                "authors": parser.metadata.get("citation_author", parser.metadata.get("author", [])),
                "date": first("citation_publication_date", "article:published_time", "date"),
                "publisher": first("citation_publisher", "og:site_name"),
                "doi": first("citation_doi"), "container": first("citation_journal_title")}
        base = request.get("url", "")
        links = list(dict.fromkeys(urljoin(base, x) for x in parser.links if urljoin(base, x).startswith(("https://", "http://"))))[:100]
        gaps.append("HTML was converted to an inert text projection; the original bytes are preserved.")
    elif fmt == "xml":
        source = SourceDocument(sha256=sha256(raw).hexdigest(), kind=DocumentKind.OFFICIAL_XML,
                                authority=AuthorityTier.UNAVAILABLE, citation="captured.xml",
                                retrieved_at=datetime.now(UTC), cache_path="captured.xml")
        parsed = parse_xml_document(source, raw)
        text = parsed.text
        sections = [{"id": p.id, "heading": p.heading, "text": p.text} for p in parsed.provisions]
        gaps.append("XML evidence addresses the preserved legislative text projection and its original XML digest.")
    else:
        text = raw.decode("utf-8-sig", errors="strict")
    if len(text.encode()) > 16 * 1024 * 1024:
        raise ValueError("Extracted text exceeds the 16 MB limit.")
    return {"text": text, "metadata": meta, "gaps": gaps, "sections": sections, "references": links,
            "extractor": "winnow-extract/1"}


def analyze(request):
    # {<Only already-captured bytes reach this adapter; provider URLs and arbitrary paths are never accepted. ^invariant>}
    with tempfile.TemporaryDirectory(prefix="winnow-legislation-") as temporary:
        root = Path(temporary)
        store = Store(root / "index.sqlite")
        loader = SourceLoader(root, store)
        def reference(item):
            raw = base64.b64decode(item["data"], validate=True)
            if len(raw) > 16 * 1024 * 1024:
                raise ValueError("XML exceeds the adapter limit.")
            return DocumentRef(kind=DocumentKind(item.get("kind", "official_xml")),
                               xml_text=raw.decode("utf-8-sig"), citation=item.get("citation", "captured.xml"),
                               authority=AuthorityTier(item.get("authority", "unavailable")),
                               current_through=item.get("currentThrough") or None)
        source = reference(request["source"])
        target = reference(request["target"])
        loader.load(target)
        result, parsed = Analyzer(store, loader).analyze(RunRequest(mode=request["mode"], source=source, target=target))
        result = Analyzer(store, loader).attach_cross_references(result.id, parsed)
        out = result.public_dict()
        for item in out["sources"]:
            item.pop("cache_path", None)
        return out


if __name__ == "__main__":
    try:
        body = sys.stdin.buffer.read(48 * 1024 * 1024 + 1)
        if len(body) > 48 * 1024 * 1024:
            raise ValueError("Adapter input is too large.")
        request = json.loads(body)
        action = request.get("action")
        if action not in {"probe", "extract", "analyze"}:
            raise ValueError("Unknown adapter operation.")
        if action == "probe":
            from pypdf import PdfReader as _PdfReader
            result = {"adapter": "winnow-source-adapter/1"}
        else:
            result = extract(request) if action == "extract" else analyze(request)
        print(json.dumps({"ok": True, "result": result}, ensure_ascii=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:1000]}))
        sys.exit(1)
