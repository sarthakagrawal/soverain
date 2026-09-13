from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Mode(StrEnum):
    BILL_LAW = "bill-law"
    AMENDMENT_BILL = "amendment-bill"
    VERSION_VERSION = "version-version"


class DocumentKind(StrEnum):
    BILL = "bill"
    AMENDMENT = "amendment"
    OFFICIAL_XML = "official_xml"


class AuthorityTier(StrEnum):
    OFFICIAL_CODE = "official_code"
    OFFICIAL_BILL = "official_bill"
    HOUSE_COMPILATION = "house_compilation"
    UNAVAILABLE = "unavailable"


class MatchStatus(StrEnum):
    UNIQUE = "unique"
    AMBIGUOUS = "ambiguous"
    MISSING = "missing"
    UNSUPPORTED = "unsupported"


class Label(StrEnum):
    FUNDING = "funding"
    DEADLINE = "deadline"
    ELIGIBILITY = "eligibility"
    NEW = "new"
    REPEALED = "repealed"
    AUTHORIZATION = "authorization"
    SUNSET = "sunset"
    TECHNICAL = "technical"
    OTHER = "other"


class OperationKind(StrEnum):
    STRIKE_INSERT = "strike_insert"
    STRIKE = "strike"
    INSERT_BEFORE = "insert_before"
    INSERT_AFTER = "insert_after"
    ADD = "add"
    REPEAL = "repeal"
    REPLACE = "replace"
    REDESIGNATE = "redesignate"
    VERSION_DIFF = "version_diff"
    UNSUPPORTED = "unsupported"


class FactKind(StrEnum):
    MONEY = "money"
    DATE = "date"
    DURATION = "duration"


class AtomOrigin(StrEnum):
    SOURCE_TEXT = "source_text"
    EXTRACTED_VALUE = "extracted_value"
    FRAME_LITERAL = "frame_literal"
    ENUM_LABEL = "enum_label"
    PROFILE_LITERAL = "profile_literal"


class DocumentRef(StrictModel):
    kind: DocumentKind
    congress: int | None = None
    document_type: str | None = None
    number: int | None = None
    version: str | None = None
    citation: str | None = None
    url: str | None = None
    path: str | None = None
    xml_text: str | None = Field(default=None, repr=False)
    authority: AuthorityTier | None = None
    current_through: str | None = None

    @model_validator(mode="after")
    def has_source(self) -> "DocumentRef":
        canonical = self.congress and self.document_type and self.number and self.version
        if not any((canonical, self.url, self.path, self.xml_text)):
            raise ValueError("document requires a canonical citation, URL, path, or XML text")
        return self


class RunRequest(StrictModel):
    mode: Mode
    source: DocumentRef
    target: DocumentRef | None = None
    member_profile: str | None = None

    @model_validator(mode="after")
    def target_required(self) -> "RunRequest":
        if self.mode in {Mode.AMENDMENT_BILL, Mode.VERSION_VERSION} and not self.target:
            raise ValueError(f"{self.mode.value} requires an explicit target document")
        return self


class SourceDocument(StrictModel):
    sha256: str
    kind: DocumentKind
    authority: AuthorityTier
    citation: str
    official_url: str | None = None
    retrieved_at: datetime
    current_through: str | None = None
    premis_sha256_verified: bool | None = None
    cache_path: str


class SourceSpan(StrictModel):
    id: str
    document_sha256: str
    provision_id: str
    sequence: int
    text: str


class ExtractedFact(StrictModel):
    kind: FactKind
    before: str
    after: str
    normalized_before: str | None = None
    normalized_after: str | None = None


class RelevanceEvidence(StrictModel):
    tier: int = Field(ge=1, le=5)
    kind: str
    term: str
    reason: str


class CrossReference(StrictModel):
    source_span_id: str
    target_citation: str
    status: str = "re-check"


class ViewAtom(StrictModel):
    text: str
    origin: AtomOrigin


class TokenEvidence(StrictModel):
    text: str
    start: int
    end: int
    span_id: str
    span_start: int
    span_end: int


class Change(StrictModel):
    id: str
    sequence: int
    operation: OperationKind
    target_citation: str | None = None
    instruction_span_id: str
    evidence_span_ids: list[str]
    source_span_ids: list[str] = Field(default_factory=list)
    target_span_ids: list[str] = Field(default_factory=list)
    before_text: str
    after_text: str
    before_tokens: list[TokenEvidence] = Field(default_factory=list)
    after_tokens: list[TokenEvidence] = Field(default_factory=list)
    facts: list[ExtractedFact] = Field(default_factory=list)
    primary_label: Label
    label_judgment_pending: bool = False
    needs_review: bool
    authority_tier: AuthorityTier
    match_status: MatchStatus
    relevance_tier: int = 4
    relevance_evidence: list[RelevanceEvidence] = Field(default_factory=list)
    rendered_line: list[ViewAtom] = Field(default_factory=list)

    @property
    def verified(self) -> bool:
        return self.authority_tier in {
            AuthorityTier.OFFICIAL_CODE,
            AuthorityTier.OFFICIAL_BILL,
        } and self.match_status == MatchStatus.UNIQUE


class RunResult(StrictModel):
    id: str
    status: str
    mode: Mode
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    elapsed_ms: int = 0
    sources: list[SourceDocument]
    baseline_currency: str | None = None
    shape: dict[Label, int] = Field(default_factory=dict)
    changes: list[Change] = Field(default_factory=list)
    coverage_gaps: list[str] = Field(default_factory=list)
    cross_references: list[CrossReference] = Field(default_factory=list)

    def public_dict(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


class ProfileTerm(StrictModel):
    term: str
    reason: str | None = None


class CommitteeProfile(StrictModel):
    system_code: str | None = None
    name: str
    terms: list[ProfileTerm] = Field(default_factory=list)


class DistrictProfile(StrictModel):
    state: str
    district: str | int | None = None
    places: list[ProfileTerm] = Field(default_factory=list)
    facilities: list[ProfileTerm] = Field(default_factory=list)


class MemberProfile(StrictModel):
    member_id: str
    display_name: str
    committees: list[CommitteeProfile] = Field(default_factory=list)
    district: DistrictProfile
    policy_terms: list[ProfileTerm] = Field(default_factory=list)


class JudgmentItem(StrictModel):
    change_id: str
    label: Label
    evidence_span_ids: list[str] = Field(min_length=1)


class JudgmentResult(StrictModel):
    labels: list[JudgmentItem]
