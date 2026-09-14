import CatScript.Syntax
/-!
# Lexer — CatScript source text to tokens

{<The lexer decides where a statement may end, and the parser never asks again.
A newline reaches the parser as a token only where language.rn §1's join rule
lets a statement end there: not after `( [ { , = => : | -> .` or a binary
operator, and not before `) ] } . else |` or a binary operator other than `-`
and `!`. Every other newline is whitespace. This is the whole of the
offside-free layout rule, and it lives in one function, `joinNewlines`.
^invariant ^newline-rule ^one-place>}

{<A dotted name whose first segment is capitalized — `List.map`, `Person.parse`
— is ONE identifier token; a lowercase head followed by `.` is a field access
and the `.` is its own token. So `xs.map(f)` is postfix on `xs` and
`List.map(xs, f)` is a call of a global, and the two cannot be confused by the
parser. `#` is not an identifier character: a marked name `x#3` exists only
inside the macro expander and is never lexed. ^invariant ^dotted-names>}
-/

namespace CatScript

inductive TokenKind where
  | ident        -- foo, _, List.map, Person, positions (contextual words are identifiers)
  | number
  | string       -- `text` holds the DECODED value, escapes already applied
  | symbol       -- ( ) { } [ ] , : ; . => = -> | & + - * / % ++ == != < <= > >= && || ! $ @ ...
  | keyword      -- fn let data type macro interface machine lens import from if else match quote escape true false
  | newline
  | eof
deriving Repr, BEq, Inhabited

structure Token where
  kind : TokenKind
  text : String
  line : Nat
  col : Nat
deriving Repr, BEq, Inhabited

namespace Lexer

/-- The reserved words of language.rn §1. `positions directions state readout
update onPos onDir` are deliberately absent: they are contextual, and lex as
identifiers everywhere. -/
def keywords : List String :=
  ["fn", "let", "data", "type", "macro", "interface", "machine", "lens",
   "import", "from", "if", "else", "match", "quote", "escape", "true", "false"]

/-- The binary operators, by their symbol. -/
def binarySymbols : List String :=
  ["++", "==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "<", ">"]

/-- Symbols, longest first: `find?` over this list is maximal munch. -/
def symbolTable : List String :=
  ["...",
   "=>", "->", "++", "==", "!=", "<=", ">=", "&&", "||",
   "(", ")", "{", "}", "[", "]", ",", ":", ";", ".", "=", "|", "&",
   "+", "-", "*", "/", "%", "<", ">", "!", "$", "@"]

def isIdentStart (c : Char) : Bool := c.isAlpha || c == '_'
def isIdentPart (c : Char) : Bool := c.isAlpha || c.isDigit || c == '_'

def matchSymbol (cs : List Char) : Option String :=
  symbolTable.find? (fun s => s.toList.isPrefixOf cs)

/-- Consume `.segment` for as long as one follows; called only when the first
segment is capitalized. -/
partial def identDotted (cs : List Char) (acc : List Char) : List Char × List Char :=
  match cs with
  | '.' :: d :: rest =>
    if isIdentStart d then
      let seg := (d :: rest).takeWhile isIdentPart
      let rem := (d :: rest).dropWhile isIdentPart
      identDotted rem (acc ++ ('.' :: seg))
    else (acc, cs)
  | _ => (acc, cs)

/-- A decimal literal: digits, an optional fraction, an optional exponent.
A `.` not followed by a digit belongs to the next token, so `xs.map` never
lexes as a number. -/
def lexNumber (cs : List Char) : List Char × List Char :=
  let intPart := cs.takeWhile Char.isDigit
  let r1 := cs.dropWhile Char.isDigit
  let (fracPart, r2) :=
    match r1 with
    | '.' :: d :: t =>
      if d.isDigit then
        let f := (d :: t).takeWhile Char.isDigit
        ('.' :: f, (d :: t).dropWhile Char.isDigit)
      else ([], r1)
    | _ => ([], r1)
  let (expPart, r3) :=
    match r2 with
    | e :: t =>
      if e == 'e' || e == 'E' then
        match t with
        | s :: u =>
          if s == '+' || s == '-' then
            let d := u.takeWhile Char.isDigit
            if d.isEmpty then ([], r2) else (e :: s :: d, u.dropWhile Char.isDigit)
          else if s.isDigit then
            let d := t.takeWhile Char.isDigit
            (e :: d, t.dropWhile Char.isDigit)
          else ([], r2)
        | [] => ([], r2)
      else ([], r2)
    | [] => ([], r2)
  (intPart ++ fracPart ++ expPart, r3)

/-- A double-quoted string with the escapes of language.rn §1: `\n \t \r \\ \" \0`.
`$` is a literal inside a string. Returns the decoded value. -/
partial def lexString (cs : List Char) (line col : Nat) (acc : List Char) :
    Except String (String × List Char × Nat) :=
  match cs with
  | [] => .error s!"{line}:{col}: unterminated string"
  | '"' :: rest => .ok (String.ofList acc.reverse, rest, col + 1)
  | '\n' :: _ => .error s!"{line}:{col}: a string may not contain a line break"
  | '\\' :: e :: rest =>
    let v : Option Char :=
      match e with
      | 'n' => some '\n'
      | 't' => some '\t'
      | 'r' => some '\r'
      | '\\' => some '\\'
      | '"' => some '"'
      | '0' => some (Char.ofNat 0)
      | _ => none
    match v with
    | some c => lexString rest line (col + 2) (c :: acc)
    | none => .error s!"{line}:{col}: unknown escape `\\{e}` in a string"
  | ['\\'] => .error s!"{line}:{col}: unterminated string"
  | c :: rest => lexString rest line (col + 1) (c :: acc)

/-- Skip `/* … */`, counting the lines it crosses. -/
partial def skipBlockComment (cs : List Char) (line col : Nat) (startLine startCol : Nat) :
    Except String (List Char × Nat × Nat) :=
  match cs with
  | [] => .error s!"{startLine}:{startCol}: unterminated block comment"
  | '*' :: '/' :: rest => .ok (rest, line, col + 2)
  | '\n' :: rest => skipBlockComment rest (line + 1) 1 startLine startCol
  | _ :: rest => skipBlockComment rest line (col + 1) startLine startCol

/-- Raw tokens, one `newline` token per line break. -/
partial def lexAux (cs : List Char) (line col : Nat) (acc : List Token) :
    Except String (List Token) :=
  match cs with
  | [] => .ok (({ kind := .eof, text := "", line := line, col := col } : Token) :: acc).reverse
  | c :: rest =>
    if c == '\n' then
      lexAux rest (line + 1) 1 ({ kind := .newline, text := "\n", line := line, col := col } :: acc)
    else if c == ' ' || c == '\t' || c == '\r' then
      lexAux rest line (col + 1) acc
    else if c == '/' && rest.headD ' ' == '/' then
      let text := cs.takeWhile (· != '\n')
      lexAux (cs.dropWhile (· != '\n')) line (col + text.length) acc
    else if c == '/' && rest.headD ' ' == '*' then
      match skipBlockComment (rest.drop 1) line (col + 2) line col with
      | .error e => .error e
      | .ok (rem, line', col') =>
        -- a comment that crossed a line break may end a statement
        let acc := if line' > line then
            ({ kind := .newline, text := "\n", line := line, col := col } : Token) :: acc
          else acc
        lexAux rem line' col' acc
    else if c == '"' then
      match lexString rest line (col + 1) [] with
      | .error e => .error e
      | .ok (s, rem, col') =>
        lexAux rem line col' ({ kind := .string, text := s, line := line, col := col } :: acc)
    else if c.isDigit then
      let (text, rem) := lexNumber cs
      lexAux rem line (col + text.length)
        ({ kind := .number, text := String.ofList text, line := line, col := col } :: acc)
    else if isIdentStart c then
      let seg := cs.takeWhile isIdentPart
      let rem := cs.dropWhile isIdentPart
      let (text, rem) := if c.isUpper then identDotted rem seg else (seg, rem)
      let s := String.ofList text
      let kind := if keywords.contains s then TokenKind.keyword else TokenKind.ident
      lexAux rem line (col + text.length) ({ kind := kind, text := s, line := line, col := col } :: acc)
    else
      match matchSymbol cs with
      | some s =>
        lexAux (cs.drop s.length) line (col + s.length)
          ({ kind := .symbol, text := s, line := line, col := col } :: acc)
      | none => .error s!"{line}:{col}: unexpected character `{c}`"

/-- A newline after one of these is not a separator (language.rn §1). -/
def suppressAfter (t : Token) : Bool :=
  (t.kind == .symbol &&
    (["(", "[", "{", ",", "=", "=>", ":", "|", "->", "."].contains t.text
      || binarySymbols.contains t.text))

/-- A newline before one of these is not a separator: the closers, a leading
`.` or `|` or `else` continuing the line above, and every binary operator
except `-` and `!`, which may begin a statement. -/
def suppressBefore (t : Token) : Bool :=
  (t.kind == .symbol &&
    ([")", "]", "}", ".", "|"].contains t.text
      || (binarySymbols.contains t.text && t.text != "-")))
  || (t.kind == .keyword && t.text == "else")

/-- Apply the join rule: drop every newline that is not a separator, collapse
runs, and drop the ones at the two ends of the file. -/
partial def joinNewlines (lastKept : Option Token) (ts : List Token) (acc : List Token) :
    List Token :=
  match ts with
  | [] => acc.reverse
  | t :: rest =>
    if t.kind == .newline then
      match lastKept with
      | none => joinNewlines lastKept rest acc
      | some p =>
        if p.kind == .newline || suppressAfter p then joinNewlines lastKept rest acc
        else
          match rest.find? (fun u => u.kind != .newline) with
          | none => joinNewlines lastKept rest acc
          | some n =>
            if n.kind == .eof || suppressBefore n then joinNewlines lastKept rest acc
            else joinNewlines (some t) rest (t :: acc)
    else joinNewlines (some t) rest (t :: acc)

end Lexer

/-- Tokenize a source text. Newline tokens are emitted only where a statement
may end (Lexer.joinNewlines). The last token is always `eof`, and it carries
the position of the end of the file so that an error there can be located. -/
def tokenize (src : String) : Except String (List Token) :=
  match Lexer.lexAux src.toList 1 1 [] with
  | .error e => .error e
  | .ok ts => .ok (Lexer.joinNewlines none ts [])

end CatScript
