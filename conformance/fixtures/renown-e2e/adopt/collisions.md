# Adoption collisions

This file lives OUTSIDE `corpus/stage-1` and `corpus/stage-2` on purpose: it
carries literal renown digraphs in ordinary prose, which is precisely what the
corpus overlays must never do. `renown adopt` is expected to report the
collisions below and exit 1; step 05 of the r4 section 1.3 catalog runs it on a
temp copy so the repository stays read-only.

A template language that writes the two characters {< as an opening marker
collides head-on with the renown open digraph, and its matching >} closes it.

A bare opening digraph on its own line, with nothing that closes it: {<

A caret that is meant literally in prose (the escape vector) reads ^like this
and must not be mistaken for a rag term.
