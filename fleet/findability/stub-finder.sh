#!/bin/sh
set -eu

question=""
while IFS= read -r line; do
  case "$line" in
    "Question: "*) question=${line#Question: }; break ;;
  esac
done

bank=${FINDABILITY_BANK:-fleet/findability/questions.rn}
awk -v wanted="$question" '
/^\{<record: findability-item$/ {
  active = 1
  question = ""
  path = ""
  anchor = ""
}
active && /^question: / { question = substr($0, 11) }
active && /^answer-path: / { path = substr($0, 14) }
active && /^answer-anchor: / { anchor = substr($0, 16) }
active && /^\^findability-item/ {
  if (question == wanted) {
    print path
    print anchor
    found = 1
    exit 0
  }
  active = 0
}
END {
  if (!found) exit 4
}
' "$bank"
