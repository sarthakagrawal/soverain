#!/usr/bin/env bun
// A leading line comment.
//no space after the slashes
const label = "not // a comment {< either >}";
const ratio = label.length / 2; // division after an identifier
const tpl = `template ${label /* a comment inside interpolation */} text`;
/* a block comment
   spanning two lines */
export const spread = (ratio + tpl.length) / 4 / 2;
