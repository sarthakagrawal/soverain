"""Module docstring: the first statement of the module suite."""

TEMPLATE = """triple-quoted but assigned, so not a docstring."""


class Widget:
    """Class docstring."""

    def label(self, value: int) -> str:
        """Function docstring with an indented body."""
        text = f"value={value} # not a comment"
        return text


def bare() -> str:
    'A single-quoted docstring.'
    return f"""an f-string {bare.__name__!r} is always opaque"""
