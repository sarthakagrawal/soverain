#!/usr/bin/env python3
"""Measure how much of this repository's own renown corpus pins its citations.

Run from the repository root:  python3 design/recursive-types/measure-citation-provenance.py

Definitions, stated so the number is re-derivable and arguable rather than quoted:

  RECORD HEADER   a block matching `{<record:` ... `>}` in any tracked .rn file.
  CITES A SOURCE  that block has a field line whose key is one of the source keys
                  below. These are the keys the corpus actually uses to say
                  "this record was made from that".
  PINNED          the value of at least one such field contains a hex run of 7 to
                  64 characters that is not all digits — a git object name or a
                  sha256 digest, with or without surrounding backticks.

The gap between CITES and PINNED is the claim: a citation that names a file and
not a version of it cannot be re-verified, because the file may have changed
since. This is the parameter debt of the corpus, measured at grade three of
design/recursive-types/DEBT-ALGORITHM.rn.

The measure is deliberately generous to the corpus: any hex run anywhere in the
field counts as a pin, so the true pinned share is at most what this prints.
"""

from __future__ import annotations

import os
import re
import sys

SOURCE_KEYS = (
    "subject", "sources", "source", "from", "read", "reviewed",
    "verified-against", "inputs", "supersedes", "companion",
)

RECORD = re.compile(r"\{<record:.*?>\}", re.S)
FIELD = re.compile(r"^(" + "|".join(SOURCE_KEYS) + r"):(.*)$", re.I | re.M)
HEXRUN = re.compile(r"`?\b[0-9a-f]{7,64}\b`?")
SKIP_DIRS = ("node_modules", "/.git", "/.worktrees")


def main(root: str = ".") -> int:
    total = cites = pinned = 0
    unpinned_examples: list[str] = []

    for dirpath, _dirnames, filenames in os.walk(root):
        if any(s in dirpath for s in SKIP_DIRS):
            continue
        for name in filenames:
            if not name.endswith(".rn"):
                continue
            path = os.path.join(dirpath, name)
            try:
                text = open(path, encoding="utf-8", errors="replace").read()
            except OSError:
                continue
            for match in RECORD.finditer(text):
                total += 1
                fields = FIELD.findall(match.group(0))
                if not fields:
                    continue
                cites += 1
                joined = " ".join(value for _key, value in fields)
                hits = [h for h in HEXRUN.findall(joined) if not h.strip("`").isdigit()]
                if hits:
                    pinned += 1
                elif len(unpinned_examples) < 5:
                    unpinned_examples.append(path)

    if total == 0:
        print("no record headers found; run from the repository root", file=sys.stderr)
        return 1

    print(f"record headers                      : {total}")
    print(f"  citing a source at all            : {cites} ({100 * cites / total:.1f}%)")
    print(f"  pinning that source to a digest   : {pinned} ({100 * pinned / total:.1f}% of all, "
          f"{100 * pinned / cites:.1f}% of those that cite)")
    print(f"  citing without pinning            : {cites - pinned} "
          f"({100 * (cites - pinned) / cites:.1f}% of those that cite)")
    if unpinned_examples:
        print("\nfirst unpinned citations, for inspection:")
        for path in unpinned_examples:
            print(f"  {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1] if len(sys.argv) > 1 else "."))
