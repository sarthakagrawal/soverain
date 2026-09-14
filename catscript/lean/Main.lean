import CatScript
/-!
# catscript — the command line

  catscript check  <file.cat>            parse, expand, type-check
  catscript expand <file.cat>            print the macro-expanded program
  catscript run    <file.cat>            interpret (the reference semantics)
  catscript build  <file.cat> -o out.rs  emit pure Rust
  catscript ast    <file.cat>            dump the syntax tree
-/

open CatScript

def usage : String :=
  "usage: catscript (check|expand|run|build|ast) <file.cat> [-o out.rs] [--std <dir>]"

def readSource (path : String) : IO String := IO.FS.readFile path

/-- Resolve `import { … } from \"std/x\"` against the std directory and splice
the imported declarations in front of the program. -/
partial def resolveImports (stdDir : String) (p : Program) (seen : List String := []) :
    IO (Except String Program) := do
  let mut out : List Decl := []
  let mut seen := seen
  for d in p.decls do
    match d with
    | .import_ _ path =>
      if seen.contains path then continue
      seen := path :: seen
      -- `import … from "std/json"` names the module `json` in the std directory
      let modulePath := if path.startsWith "std/" then path.drop 4 |>.toString else path
      let file := s!"{stdDir}/{modulePath}.cat"
      let src ← try readSource file catch _ =>
        return .error s!"import: cannot read {file}"
      match parseProgram src with
      | .error e => return .error s!"{file}: {e}"
      | .ok sub =>
        match ← resolveImports stdDir sub seen with
        | .error e => return .error e
        | .ok sub' => out := out ++ sub'.decls
    | _ => out := out ++ [d]
  return .ok ⟨out⟩

/-- The prelude, the imports and the file, in that order; and how many leading
declarations are the prelude.s, so `expand` can print only the user.s. -/
def loadFront (stdDir : String) (path : String) : IO (Except String (Program × Nat)) := do
  let src ← readSource path
  match parseProgram src with
  | .error e => return .error s!"{path}: {e}"
  | .ok p =>
    match ← resolveImports stdDir p with
    | .error e => return .error e
    | .ok p' =>
      match parseProgram Prelude.source with
      | .error e => return .error s!"prelude: {e}"
      | .ok pre =>
        return .ok (⟨pre.decls ++ p'.decls⟩, pre.decls.length)

/-- Expansion then desugaring: the program every later pass sees.
{<`check`, `run` and `build` all see the same program: expanded, then desugared,
with the prelude and the imports in front. `import … from "std/x"` resolves
`x.cat` against `--std`, else `$CATSCRIPT_STD`, else `./std`, in that order.
^invariant ^one-front-end ^std-resolution>} -/
def front (p : Program) : IO (Except String Program) := do
  match ← expandProgram p with
  | .error e => return .error e
  | .ok expanded => return desugarProgram expanded

def main (args : List String) : IO UInt32 := do
  let rec getOpt (flag : String) : List String → Option String
    | a :: b :: rest => if a == flag then some b else getOpt flag (b :: rest)
    | _ => none
  let stdDir := (getOpt "--std" args).getD ((← IO.getEnv "CATSCRIPT_STD").getD "std")
  match args with
  | cmd :: file :: _ =>
    match ← loadFront stdDir file with
    | .error e => IO.eprintln e; return 1
    | .ok (program, preludeCount) =>
      match cmd with
      | "ast" =>
        IO.println (repr program)
        return 0
      | "expand" =>
        match ← expandProgram program with
        | .error e => IO.eprintln e; return 1
        | .ok p => IO.println (Program.render ⟨p.decls.drop preludeCount⟩); return 0
      | "check" =>
        match ← front program with
        | .error e => IO.eprintln e; return 1
        | .ok p =>
          match checkProgram p with
          | .error e => IO.eprintln e; return 1
          | .ok _ => IO.println "ok"; return 0
      | "run" =>
        match ← front program with
        | .error e => IO.eprintln e; return 1
        | .ok p =>
          match checkProgram p with
          | .error e => IO.eprintln e; return 1
          | .ok _ =>
            match loadProgram p with
            | .error e => IO.eprintln e; return 1
            | .ok rt =>
              match ← runMain rt with
              | .error e => IO.eprintln e; return 1
              | .ok () => return 0
      | "build" =>
        match ← front program with
        | .error e => IO.eprintln e; return 1
        | .ok p =>
          match checkProgram p with
          | .error e => IO.eprintln e; return 1
          | .ok tp =>
            let rust := emitProgram tp
            match getOpt "-o" args with
            | some out => IO.FS.writeFile out rust; return 0
            | none => IO.println rust; return 0
      | _ => IO.eprintln usage; return 2
  | _ => IO.eprintln usage; return 2
