# Tradeoff store contract

Use `<project>/genAI-tradeoffs` as the durable store and `scripts/tradeoffs.py` as its only
writer. Pass the Git worktree with the global `--project` option before the subcommand.

## Directory

```text
genAI-tradeoffs/
├── README.md
├── kinds_of_tradeoffs.json
├── tradeoffs.csv
├── analyses/
│   ├── .gitkeep
│   └── <slug>.md
└── proposed_plans/
    ├── .gitkeep
    └── <slug>.md
```

The generated README describes this shape and catalogs registered kinds, analyses, and plans.
Regenerate it whenever those indexes change. Analysis Markdown begins with the one-sentence
recommendation, contains all generated sections and evidence, and ends with the question and
revision log.

## Kind registry

`kinds_of_tradeoffs.json` is canonical two-space-indented JSON with a final newline:

```json
{
  "kinds": [
    {
      "description": "A non-empty one-line description.",
      "id": "kebab-case-id",
      "name": "Human-facing name"
    }
  ],
  "schema_version": 1
}
```

Sort kinds by `id`; require unique IDs and case-insensitive names. Initialize and retain these
11 required IDs:

- `build-cost`
- `builder-developer-experience`
- `customer-developer-experience`
- `maintenance-cost`
- `mathematical-formal-guarantees`
- `non-source-code-implementation-cost`
- `proxy-goals`
- `reliability`
- `security`
- `ultimate-goal`
- `user-experience`

Only `kind add`, `kind edit`, and `kind remove` may modify the registry. Never remove a required
kind. Refuse to remove a referenced added kind. Renaming a kind ID migrates every CSV and analysis
reference in one transaction.

## CSV

Use exactly this header:

```csv
identified_at,slug,name,synopsis,analysis_link,kinds,human_comments,user_found_analysis_useful,user_agreed_top_line_recommendation,user_agreed_all_assumptions,plan_requested,plan_link
```

- Use UTF-8, RFC 4180 quoting, LF line endings, and a final newline.
- Sort rows by `(identified_at, slug)`.
- Make `slug` unique lower-case hyphenated words.
- Limit `synopsis` to 75 words with the CLI's Unicode word-token counter.
- Encode `analysis_link` as `[analysis](analyses/<slug>.md)`.
- Encode `kinds` as a compact, sorted JSON list containing registered IDs only.
- Encode `human_comments` as a compact JSON list. Each object has `at`, `origin`, and `text`.
- Encode the four feedback/authorization cells only as empty, `True`, or `False`. Empty means
  pending; it is not a third answered value.
- Encode an existing plan as `[plan](proposed_plans/<slug>.md)`; otherwise leave `plan_link`
  empty.

Feedback answers always use this order: agreement with all assumptions, agreement with and desire
to execute the recommendation, and authorization for a same-model/same-reasoning planning
subagent. Persist answers 1 and 2 in the corresponding agreement columns and answer 3 in
`plan_requested`. Answer 3 `Yes` also sets usefulness `True`. A later follow-up sets usefulness
`True` when the first two stored answers are both `True`. Never infer usefulness `False`.

## Tradeoff JSON

Supply `tradeoff add` and `tradeoff edit` a UTF-8 JSON file, which may live in `/tmp`:

```json
{
  "identified_at": "2026-07-22T20:15:00Z",
  "slug": "latency-versus-verification",
  "name": "Latency versus stronger verification",
  "description": "What is gained and lost by performing stronger verification before responding.",
  "synopsis": "Stronger verification can improve correctness while increasing latency and cost.",
  "recommendation": "Verify when expected error cost exceeds verification latency and operating cost.",
  "assumptions": [
    {
      "id": "A1",
      "text": "Expected material-error cost can be estimated well enough to set a threshold."
    }
  ],
  "alternatives": [
    {
      "name": "Always verify",
      "description": "Use the strongest verification for every response.",
      "if_assumptions_incorrect": ["A1"]
    },
    {
      "name": "Verify only on request",
      "description": "Make verification caller-controlled.",
      "if_assumptions_incorrect": ["A1"]
    }
  ],
  "kinds": ["reliability", "user-experience"],
  "goal_and_formal_effects": {
    "ultimate_goal": "Describe the effect or explicitly state why it is unchanged.",
    "proxy_goals": [
      {
        "goal": "Response latency",
        "effect": "Optimizing it alone can conflict with correctness."
      }
    ],
    "mathematical_guarantees": "Describe strengthened, weakened, or unchanged guarantees.",
    "formal_guarantees": "Describe strengthened, weakened, or unchanged guarantees."
  },
  "expert_human_sources": [
    {
      "document_title": "A human-authored document",
      "document_url": "https://example.org/document",
      "human_authored": true,
      "authors": ["Named Human Author"],
      "expertise_labels": ["software-engineering"],
      "credential_evidence": [
        {
          "person": "Named Human Author",
          "credential": "A relevant degree, appointment, fellowship, or comparable recognition",
          "recognizing_body": "A named human institution or professional body",
          "evidence_url": "https://example.edu/credential-evidence",
          "expertise_labels": ["software-engineering"]
        }
      ],
      "relevance": "Explain how the document bears on this specific tradeoff."
    }
  ],
  "freeform_analysis_markdown": "Structure the remaining analysis as best fits the decision."
}
```

Require at least one assumption with unique `A1`, `A2`, ... IDs and exactly two alternatives.
Each alternative cites at least one assumption it handles. Require one-sentence recommendation
text, registered kinds, and explicit goal/formal effects.

Every tradeoff's sources must collectively cover these exact expertise labels:
`software-engineering`, `statistics`, `logic`, `probability`, `type-theory`,
`programming-languages-theory`, `design-theory`, and `practical-design`. Require HTTPS document
and credential-evidence URLs, named authors, `human_authored: true`, relevance text, and at least
one credential record for every assigned label. A credential's person must be a document author.
The linter checks structure and coverage; the agent must verify factual authorship, credentials,
recognition, and relevance from the linked pages.

`tradeoff edit` preserves the slug, identification timestamp, feedback, comments, plan link, and
question log. `tradeoff remove` deletes the CSV row and analysis; require `--with-plan` to remove
a tradeoff that already has a proposed plan.

## Follow-up JSON

Answer from the store only, then pass `followup` this exact shape:

```json
{
  "question": "The exact question that caused the answer",
  "origin": "direct-human",
  "answer_mode": "quote",
  "answer_markdown": "The answer returned to the user.",
  "exact_quotes": [
    {
      "path": "analyses/latency-versus-verification.md",
      "quote": "A byte-for-byte quotation from that file."
    }
  ],
  "searched_store_paths": ["analyses/latency-versus-verification.md"],
  "confirmed_no_sufficient_quote": false,
  "analysis_addition_markdown": ""
}
```

Allow origins `direct-human`, `indirect-human`, and `agent`. Quote mode requires a verified exact
quote, false confirmation, and no new analysis. Generated mode requires
`confirmed_no_sufficient_quote: true`, a non-empty list of searched store paths, and non-empty
new analysis. Before returning generated text, explicitly tell the user that no stored passage
fully answered the question.

Generated follow-up text uses two commits because a commit cannot contain its own hash. The first
commit integrates the answer and question-log entry with a `PENDING` hash. The second replaces
that marker with the substantive commit hash. Quote-only follow-ups modify only CSV feedback and
comments because they add no analysis.

## CLI

```bash
python3 scripts/tradeoffs.py --project /absolute/project init
python3 scripts/tradeoffs.py --project /absolute/project lint
python3 scripts/tradeoffs.py --project /absolute/project kind list
python3 scripts/tradeoffs.py --project /absolute/project kind add --id new-kind --name "New kind" --description "Description."
python3 scripts/tradeoffs.py --project /absolute/project kind edit new-kind --new-id renamed-kind
python3 scripts/tradeoffs.py --project /absolute/project kind remove renamed-kind
python3 scripts/tradeoffs.py --project /absolute/project tradeoff add /tmp/tradeoff.json
python3 scripts/tradeoffs.py --project /absolute/project tradeoff edit latency-versus-verification /tmp/tradeoff.json
python3 scripts/tradeoffs.py --project /absolute/project tradeoff remove latency-versus-verification --with-plan
python3 scripts/tradeoffs.py --project /absolute/project feedback latency-versus-verification --answers "Yes,No,Yes" --comment "Optional verbatim comment"
python3 scripts/tradeoffs.py --project /absolute/project comment latency-versus-verification --text "Verbatim human comment"
python3 scripts/tradeoffs.py --project /absolute/project followup latency-versus-verification /tmp/followup.json
python3 scripts/tradeoffs.py --project /absolute/project plan add latency-versus-verification /tmp/plan.md
python3 scripts/tradeoffs.py --project /absolute/project plan revise latency-versus-verification /tmp/revised-plan.md --expected-sha256 <current-plan-sha256>
```

## Transaction and lint rules

Hold a per-repository lock. Refuse pre-existing staged or unstaged changes to every target path,
while preserving unrelated work. Read input artifacts without copying them into the store. Before
mutation, lint the current store. Write target files atomically, lint the complete candidate
store, stage only exact target paths with `git add -A -- <paths>`, and commit them with a
`find-tradeoffs:` message. Make no commit for a no-op. Restore exact targets after a pre-commit
failure. Use a separate content and provenance transaction only for generated follow-ups.

The linter validates canonical JSON and CSV, timestamps, word limits, paths, registered kinds,
feedback encodings, complete visible Markdown/metadata agreement, exactly two alternatives,
expert-source credential fields and all eight labels, plan authorization, directory contents,
README equality, UTF-8/LF/final-newline formatting, and unresolved provenance. It performs no
network calls; human-source truth remains an agent research obligation.

`plan revise` may replace only an existing authorized plan. It requires the SHA-256 of the
current plan, refuses pre-existing changes to that plan, validates the replacement with the full
store linter, and creates no commit when the replacement bytes are unchanged.
