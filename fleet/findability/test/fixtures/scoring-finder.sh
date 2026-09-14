#!/bin/sh
set -eu

question=""
while IFS= read -r line; do
  case "$line" in
    "Question: "*) question=${line#Question: }; break ;;
  esac
done

case "$question" in
  "Which source is the exact case?")
    printf '%s\n%s\n' 'README.md' 'Soverain is a proposal to invert computer science'
    ;;
  "Which source is the near case?")
    printf '%s\n%s\n' 'rags/abstract-and-concrete.rn' '## The law, stated once'
    ;;
  *)
    printf '%s\n%s\n' 'nowhere/missing.rn' 'not the anchor'
    ;;
esac
