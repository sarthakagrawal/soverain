#!/usr/bin/env python3
"""Compile a renown file to Markdown with stray sequences dropped.

A stray thought, by the convention in six-primitives-analysis.rn, is a
sequence carrying `^stray`, or `^salience[x]` with x below a threshold
(default 0.5). This script asks `renown ast` for the byte spans, removes every
stray sequence (delimiters included, nested content included), and hands the
remainder to `renown strip`, so the output is exactly what `renown strip`
would produce for the document with those thoughts never written.

Deterministic spine: no model, no network. Exit codes: 0 ok, 1 renown error,
2 usage.

Usage:
    python3 scripts/rn-compile-excluding.py <file.rn> [--threshold 0.5]
        [--keep-stray-tag]            # ignore ^stray, use only ^salience
        [--renown "bun run packages/renown-index/src/cli.ts"]
        [--out <file.md>]             # default: stdout
        [--rn-out <file.rn>]          # also write the filtered renown

Run from the repository root (bun resolves workspace packages from cwd).
"""
import argparse
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile


def run(cmd, *args):
    p = subprocess.run(cmd + list(args), capture_output=True)
    if p.returncode != 0:
        sys.stderr.write(p.stderr.decode("utf-8", "replace"))
        sys.exit(1)
    return p.stdout


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--threshold", type=float, default=0.5)
    ap.add_argument("--keep-stray-tag", action="store_true")
    ap.add_argument("--renown", default="bun run packages/renown-index/src/cli.ts")
    ap.add_argument("--out")
    ap.add_argument("--rn-out")
    a = ap.parse_args(argv[1:])

    renown = shlex.split(a.renown)
    ast = json.loads(run(renown, "ast", a.file).decode("utf-8"))
    if not ast.get("ok"):
        sys.stderr.write(json.dumps(ast, indent=1))
        return 1

    occ = {o["id"]: o for o in ast["occurrences"]}
    drop = []
    for s in ast["sequences"]:
        if s.get("virtualKind") is not None or not s.get("span"):
            continue
        names = {}
        for rid in s["rags"]:
            o = occ.get(rid)
            if o:
                names[o["name"]] = o.get("modifier")
        stray = False
        if "stray" in names and not a.keep_stray_tag:
            stray = True
        sal = names.get("salience")
        if sal and sal.get("kind") == "scalar":
            try:
                if float(sal["value"]) < a.threshold:
                    stray = True
            except ValueError:
                pass
        if stray:
            drop.append((s["span"]["startByte"], s["span"]["endByte"]))

    src = open(a.file, "rb").read()
    # Merge overlapping ranges (a stray inside a stray) and cut from the end.
    drop.sort()
    merged = []
    for st, en in drop:
        if merged and st <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], en))
        else:
            merged.append((st, en))
    out = bytearray(src)
    for st, en in reversed(merged):
        del out[st:en]
    text = out.decode("utf-8")
    text = re.sub(r"\n{3,}", "\n\n", text)

    if a.rn_out:
        open(a.rn_out, "w", encoding="utf-8").write(text)

    with tempfile.NamedTemporaryFile("w", suffix=".rn", delete=False,
                                     encoding="utf-8", dir=os.path.dirname(os.path.abspath(a.file))) as tf:
        tf.write(text)
        tmp = tf.name
    try:
        md = run(renown, "strip", tmp).decode("utf-8")
    finally:
        os.unlink(tmp)

    if a.out:
        open(a.out, "w", encoding="utf-8").write(md)
        sys.stderr.write(f"dropped {len(merged)} stray span(s); wrote {a.out}\n")
    else:
        sys.stdout.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
