"""A small stock ledger, stdlib-shaped for the profile corpus."""

from dataclasses import dataclass, field

#: Sentinel quantity meaning "never counted"; kept as a comment-adjacent
#: constant because reST-style `#:` doc comments are still plain comments.
UNCOUNTED = -1


@dataclass
class Item:
    """One ledger row: a name, a unit price, and an on-hand count."""

    name: str
    unit_price: float
    on_hand: int = UNCOUNTED
    tags: list[str] = field(default_factory=list)

    def value(self) -> float:
        """Total value of the on-hand stock; uncounted rows value at zero."""
        if self.on_hand == UNCOUNTED:
            return 0.0
        return self.unit_price * self.on_hand


class Ledger:
    """An append-only list of items with search helpers."""

    def __init__(self) -> None:
        self._items: list[Item] = []

    def add(self, item: Item) -> None:
        # Append-only by design: corrections are new rows, never edits.
        self._items.append(item)

    def total_value(self) -> float:
        """Sum `Item.value` across the ledger."""
        return sum(item.value() for item in self._items)

    def tagged(self, tag: str) -> list[Item]:
        """Every item carrying `tag`, in insertion order."""
        return [item for item in self._items if tag in item.tags]

    def report(self) -> str:
        """A one-line summary suitable for a log file."""
        counted = [item for item in self._items if item.on_hand != UNCOUNTED]
        return f"{len(self._items)} items, {len(counted)} counted, value {self.total_value():.2f}"
