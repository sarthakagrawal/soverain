#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# A leading comment block
# that continues on a second line.

GREETING = "not # a comment"
QUOTED = 'also # not {< a comment >}'


def main() -> None:
    # An indented comment.
    print(GREETING, QUOTED)  # trailing comment


if __name__ == "__main__":
    main()
