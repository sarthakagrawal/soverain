# Soverain Rewrite — Synthesis, Iteration 01

This is a testable decision for iteration 1 of 5, not canonical draft 2.

## BLUF

Sell one browser-only concierge pilot to one buyer: an independent Christian
podcaster or minister with a reachable adult email audience, three already-public
solo episodes on one subject, and authority to license them for a paid study. The
creator must be able to invite 25 listeners to a dated launch; no staff or technical
skill is required.

The paid promise is exact. After a free five-minute cited sample and a rights-complete
intake, $99 buys a complete draft within two business days of one private, adult-only,
four-week study made from at most three episodes (180 audio minutes) and two notes
(10,000 words). Creator onboarding, review, and launch take at most three hours. Every
material teaching statement opens its exact source; quotation, paraphrase, and
editorial inference remain distinct; nothing publishes until the creator approves the
exact release. The study serves at most 25 learners at $19 and includes five
scholarships.

After publication, the creator pays $39 per month while enrollment is open plus a 5%
application fee on receipts after refunds. Processor fees are separate and disclosed.
There are no overages or annual contract. This chooses the missionary's $99 problem
first and rejects—not averages with—the $15,000 operator-grade offer. It is a capped
ten-customer, 90-day experiment, not a venture case. General platform work stays
frozen.

## Buyer and non-goals

A qualified buyer publishes Christian teaching or reflective nonfiction under their
own name, controls a direct channel to at least 500 adults, will launch within 30 days,
and can grant storage, transcription, named-model processing, excerpting, commercial
derivative, and publication rights for the selected material.

Exclude guests, licensed music, disputed quotations or translations, confidential
stories, minors, regulated health/legal/financial instruction, personalized pastoral
counsel, live events, subscriptions, certification, full-archive import, public
community, direct messages, learner-created threads, and AI replies. An uncertain
right excludes the source; it never becomes a liability checkbox.

Spiritual discipline is operational. Creator, guest, source, editor, learner, operator,
and model remain differently named. Public availability is not permission; citation is
not faithful interpretation; approval is not authorship. Corrections append to history.
The machine may propose, never become pastor, counselor, conscience, or authority.

## Exact onboarding and shipped output

1. The creator opens **Start a guided pilot**, enters email, sees one named guide, and
   pastes the public RSS URL. The browser shows cover art and episode titles; nothing
   is fetched until selected.
2. They choose one solo episode and answer source-specific questions about speaker,
   ownership, music, quotations, transcription, named-provider egress, and paid use.
   **I am not sure** sends nothing and routes to the guide.
3. After consent, a short selected passage yields a free mini-lesson beside transcript
   and timestamped audio within five minutes. Only then may the creator pay $99.
4. On a 30-minute call, they choose two more episodes and up to two notes, name one
   adult learner outcome, and state theological and pastoral boundaries. The guide
   confirms when the two-business-day clock begins.
5. The browser surfaces only high-risk transcript exceptions first: names, scripture
   references/translations, speaker attribution, low-confidence words, and overlaps.
6. The complete draft arrives in split view: learner page beside exact sources,
   semantic labels, rights warnings, and changes. The creator edits, rejects, or
   approves each component in ordinary text boxes.
7. They preview phone and desktop, open citations, test purchase, review exact fees,
   connect provider-hosted payouts with the guide, and press **Publish this version**.
   Later material changes show a diff and re-open only affected approvals.

The output is one welcome page; four 8–12 minute lessons; one timestamped assignment,
practice, optional check, and bounded thread weekly; progress, email, reporting,
scholarships, refund path, and source map. Export includes corrected transcripts,
lessons, citations, rights, approval history, and permitted assets.
**Pause this release** immediately closes enrollment and hides affected lessons while
a human handles correction, notice, replacement, access, or refund.

## Human and automation boundary

Automation may fetch selected sources, transcribe/align, propose speakers and
sequence, flag uncertain words, draft components and citations, render the fixed
template, maintain access/progress, send account mail, calculate fees, and flag spam.
Automatic always means visible and reversible.

The creator declares rights, resolves theology, approves learner content and terms,
and publishes or pauses.
The named operator reviews rights exceptions, scripture, speaker boundaries,
low-confidence text, every citation join, and the learner preview; conducts welcome
and launch calls; and handles login, refunds, sanctions, threats, self-harm, abuse, and
privacy incidents. Normal response is one business day; urgent response is the same
business day.

Automation may not infer rights, broaden selection, publish, change approved meaning,
sanction, answer crises, counsel, or impersonate. Without human judgment, the item blocks.

## Price and terms

- The cited sample is free. Setup is $99 afterward, refunded if the two-day draft is
  missed or one correction pass cannot produce an approvable source-backed study.
- Hosting is $39 per 30 days while enrollment is open. Cancel anytime; sales close,
  paid learners retain read-only access for 90 days from purchase, and export remains.
- The application fee is 5% after refunds. Processor fees appear before launch. Fixed
  caps include all AI, transcription, storage, email, support, and moderation costs.
- Learners pay $19 once, with five scholarships and a seven-day refund path subject to
  stronger applicable rights.
- The creator keeps existing rights and owns corrections and approved course text,
  granting only the processing/publication license required for this release. No
  general-model training opt-in is requested.
- The creator is merchant of record through hosted onboarding and funds refunds and
  chargebacks. The service operates access/support and executes the refund policy. It
  does not claim that approval creates third-party rights or replaces legal/tax advice.

At 20 seats, receipts are $380. Setup, one month, and fee total $157; the creator keeps
$223 before processor fees. Show this before sale.

## Architecture and Soverain evidence contract

There is one hosted web application, account, and Publish button: a creator/operator
queue; a fixed 25-seat learner renderer with one-time payment and four bounded threads;
and an evidence service. The pilot says **hosted**, not local-first. Before egress, it
names the selected media, recipient, purpose, retention/training representation, and
effect of refusal. Unselected feed items are never fetched.

Soverain is an internal evidence boundary, not a customer install. Use only verified
public Writ/Renown surfaces for history and exact references. Harkness is advisory if
shown. Memore, Sprint, Shore, Reknown, Fleet activation, native containment, canonical
type changes, and repository merges are not dependencies. Learn Haven, if used, is
only this fixed renderer/payment wrapper—not a general platform.

The product-local `guided-study-pilot/1` graph fails closed unless it contains:

| Record | Required receipt |
|---|---|
| Source | origin, immutable digest, selected extent/version, declared speaker |
| Rights | declarant/time/source plus separate storage, transcription, egress, quotation, paid-derivative, and publication grants |
| Citation | source digest, audio milliseconds or UTF-8 byte span, excerpt digest, speaker |
| Claim | learner-text digest, named voice, kind (`quotation`, `paraphrase`, `editorial-inference`, `practice`, `question`), citations for material teaching |
| Egress | exact input/output digests, provider, purpose, disclosure, prior consent, time |
| Decision | creator, item/warning digests, approved/corrected/rejected state, time |
| Release | root digest over learner bytes, rights, decisions, price/refund terms, warnings, version |

Missing rights exclude a source; bad spans block dependent claims; citationless teaching
never enters review; stale decisions block publication; imports are idempotent by
release digest. A change to meaning, citation, speaker, semantic kind, rights, outcome,
theology/pastoral guidance, practice, answer, prompt, price, or refund terms invalidates
affected approvals. Non-semantic punctuation/accessibility fixes retain approval but
remain in append-only history. Learners see **creator-approved, AI-assisted editorial
material**, never an authorship fiction. Revocation blocks future use, exposes every
dependent item, preserves the receipt, and forces an explicit replacement/access/refund
remedy for existing buyers.

## Commercial assumptions and 30/60/90 plan

Assume 20 seats, $157 platform revenue, $25 cash delivery cost, and fully loaded labor
at $75/hour. Cash break-even permits only 1.75 internal hours: `($157-$25)/$75`.
Concierge delivery will initially exceed that, so all ten pilots are explicitly
subsidized research. Report margin with labor loaded. This test can prove paid demand,
usability, outcomes, repeat purchase, and delivery cost; it cannot alone prove a price
premium for provenance.

**Days 0–30 — sell:** build only selection, consent, sample, payment, and review in the
browser; run the rest manually. Demo 15 of 30 qualified prospects and accept at most
five paid pilots. Gate: fewer than three unrelated payments means change buyer or
promise, not architecture.

**Days 31–60 — deliver:** ship five identical studies, time every sales/rights/QA/
support minute, require the dated $19 invitation, and automate only a step repeated in
three pilots with an explicit evidence boundary. Halt on any rights/egress/approval
breach. Narrow or stop if pilot five exceeds six internal hours, creator review exceeds
three, material rewrite exceeds 25%, or fewer than half sell ten seats.

**Days 61–90 — repeat:** deliver at most five more through the best channel. Count only
a paid second study or a referral that pays. Compare pilot ten with pilot one and
publish release-level P&L and incident/rights reports. Do not build the broad platform
or seek venture funding unless a later full-price offer can reach 60% contribution
margin. Stop or reprice if pilot ten exceeds three hours with no measured path to the
1.75-hour break-even.

## Scorecard and kill criteria

Trust thresholds are absolute: every egress has matching prior consent; every material
teaching claim has valid citation and label; every published byte has current approval;
and there are zero silent source expansions, material post-approval edits, AI pastoral
replies, or unresolved rights warnings.

By day 90 require five paid creators (two beyond existing relationships); 80% of valid
feeds sampled within five minutes; 90% of complete intakes drafted within two business
days; median creator time at most three hours; rewrite below 25%; median ten paid and
five completing learners; refunds below 10%; creator program labor below 30 minutes
weekly; support/moderation below one operator hour per cohort weekly; two paid repeats
or closed referrals; and declining internal time (pilot five at most six hours, pilot
ten at most three).

Kill this buyer/price combination if demand, outcomes, repeat, or labor fails. Kill the
broad thesis if sales require whole-archive import, replacement of creator email,
open-ended community/live access, hidden labor, or unfinished Soverain milestones.
Preserve the evidence component if it proves valuable without supporting this business.

## Compact anti-hypocrisy test

Before sales copy ships, demand its receipt: **selective** means no unselected fetch;
**creator-owned** means export and exit; **approved** means displayed bytes equal the
approved digest; **traceable** means the right speaker, words, and second open;
**AI saves time** means all human minutes are in P&L; **safe community** means a named
person answers harm today. Without the receipt, remove the claim or fix the product.
Virtuous vocabulary launders nothing.

## Specific delta from draft 1

| Draft 1 | Iteration 01 decision |
|---|---|
| Podcasters and text creators with valuable archives | One independent Christian podcaster with three rights-clean solo episodes |
| Learning program plus paid community | One four-week, 25-adult study; four bounded threads are the whole community |
| Local studio plus broad Learn Haven plane | One hosted account/guide; internal evidence seam and fixed renderer only |
| Broad ingestion and transcription benchmark | Three episodes/two notes under hard caps; no pipeline R&D blocks sale |
| General `haven/release@1` | Product-local seven-record `guided-study-pilot/1` |
| Configurable fee and vague pilot | $99 + $39/open month + 5%, $19 learner price, five scholarships, no overages |
| H0–H5 platform roadmap | Ten paid pilots in 90 days; general build frozen |
| Provenance presented as differentiation | Preserved as the thesis, but must earn repeat/referral behavior before any moat claim |

This is small enough to tell the truth about every byte, hour, dollar, and promise, and
large enough to charge money, teach real people, and keep creator conscience at the
final gate.
