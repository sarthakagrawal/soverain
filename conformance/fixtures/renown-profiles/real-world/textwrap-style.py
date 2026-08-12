"""Utilities for wrapping and filling short prose blocks.

This module is deliberately stdlib-shaped: docstrings on the module, the
class, and every public method; `#` commentary where the algorithm needs it;
and f-strings that must stay opaque to any annotation layer.
"""

import re

# Compiled once at import time; the pattern text contains characters that a
# naive comment scanner could misread, so it doubles as a fixture.
_WHITESPACE = re.compile(r"[ \t\n]+")


class Wrapper:
    """Greedy line-filling over a fixed column budget."""

    def __init__(self, width: int = 72) -> None:
        """Remember the column budget; reject unusable widths."""
        if width < 1:
            raise ValueError(f"width must be positive, got {width!r}")
        self.width = width

    def _chunks(self, text: str) -> list[str]:
        # Split on runs of whitespace; empty chunks carry no information.
        return [piece for piece in _WHITESPACE.split(text) if piece]

    def fill(self, text: str) -> str:
        """Return `text` re-flowed to the configured width."""
        lines: list[str] = []
        current: list[str] = []
        used = 0
        for word in self._chunks(text):
            # A word that does not fit starts the next line, unless the
            # current line is empty and the word is simply long.
            if current and used + 1 + len(word) > self.width:
                lines.append(" ".join(current))
                current = []
                used = 0
            current.append(word)
            used += len(word) + (1 if used else 0)
        if current:
            lines.append(" ".join(current))
        return "\n".join(lines)


def shorten(text: str, width: int, placeholder: str = " [...]") -> str:
    """Collapse whitespace and truncate to `width` columns."""
    collapsed = _WHITESPACE.sub(" ", text).strip()
    if len(collapsed) <= width:
        return collapsed
    budget = width - len(placeholder)
    kept = collapsed[: max(budget, 0)].rsplit(" ", 1)[0]
    return f"{kept}{placeholder}"
