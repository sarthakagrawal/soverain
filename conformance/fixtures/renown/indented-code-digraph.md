This paragraph is ordinary prose with no open sequence anywhere in the file.

    a first indented code line so the block is a maximal indented run
    the last indented code line contains a {< digraph the exemption scan misses

The digraph above sits in an indented code block, which the markdown profile
does not exempt (renown-spec-1.0 frozen-header adjudication D1; CONFLICTS #4).
No sequence was open when it activated, so it is ordinary strict prose: it
opens a sequence that is never closed, and this document must fail with RN001
unclosed-sequence reported at end of the prose stream.
