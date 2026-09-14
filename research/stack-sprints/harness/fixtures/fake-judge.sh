#!/bin/sh
# A stand-in for the model binary, so the judge route can be proved without a model.
#
# It answers with the envelope `claude -p --output-format json` documents: one JSON object whose
# `result` field is the reply TEXT. FAKE_JUDGE_MODE picks which fixed reply, so one fixture covers
# the valid path, the two malformed paths and the failed spawn:
#
#   valid          the two-key object alone, verdict fail   (the happy path)
#   prose-wrapped  a sentence, then the object              (the parser's reason for existing)
#   prose-only     prose and no object at all               (a rejection, never an abstain)
#   bad-envelope   stdout that is not JSON                  (a rejection)
#   nonzero        nothing on stdout, exit 1                (a failed spawn)
#
# FAKE_JUDGE_LOG, when set, receives one argument per line followed by --END--, so a test can
# assert which flags the loop actually passed. Never invokes a model and never touches the network.
set -eu

if [ -n "${FAKE_JUDGE_LOG:-}" ]; then
  for a in "$@"; do
    printf '%s\n' "$a" >>"$FAKE_JUDGE_LOG"
  done
  printf '%s\n' '--END--' >>"$FAKE_JUDGE_LOG"
fi

if [ "${1:-}" != "-p" ] || [ -z "${2:-}" ]; then
  printf '%s\n' 'fake-judge.sh expects -p <prompt>' >&2
  exit 64
fi

case "${FAKE_JUDGE_MODE:-valid}" in
  prose-wrapped)
    printf '%s\n' '{"type":"result","subtype":"success","is_error":false,"session_id":"fake","num_turns":3,"result":"I read the request and the tissue.\n\n{\"verdict\":\"pass\",\"rationale\":\"fixture judge: the object follows prose\"}\n"}'
    ;;
  prose-only)
    printf '%s\n' '{"type":"result","subtype":"success","is_error":false,"session_id":"fake","num_turns":3,"result":"I could not decide, so here is a paragraph instead of an object."}'
    ;;
  bad-envelope)
    printf '%s\n' 'this is not JSON at all'
    ;;
  nonzero)
    printf '%s\n' 'fake-judge.sh: refused' >&2
    exit 1
    ;;
  *)
    printf '%s\n' '{"type":"result","subtype":"success","is_error":false,"session_id":"fake","num_turns":3,"result":"{\"verdict\":\"fail\",\"rationale\":\"fixture judge: the reading is a finding by the tissue bar\"}"}'
    ;;
esac
