/-!
# The CatScript prelude — written in CatScript

{<The prelude is CatScript source, parsed by the same parser as any program and
compiled by the same emitter. `Expr`, `Pat` and `Lit` mirror Syntax.lean
constructor for constructor (Eval.lean's `Reify` is the bijection); `Lens` and
`Machine` are Poly.lean's `MonoLens` and `MonoMachine` written as data; the
functions after them are the definitions the theorems there are about. A
change to one side is a change to the other. ^invariant ^contract ^prelude>}
-/

namespace CatScript.Prelude

def source : String := "
data Option<T> = None | Some(value: T)
data Result<T, E> = Ok(value: T) | Err(error: E)

data Lit = LNum(value: number) | LStr(value: string) | LBool(value: boolean) | LUnit

data Pat =
  | PWild
  | PBind(name: string)
  | PLit(lit: Lit)
  | PCtor(name: string, args: List<Pat>)
  | PRecord(fields: List<(string, Pat)>)
  | PTuple(items: List<Pat>)
  | PList(items: List<Pat>, rest: Option<Pat>)

data Expr =
  | Const(lit: Lit)
  | Var(name: string)
  | Lam(params: List<string>, body: Expr)
  | App(fn: Expr, args: List<Expr>)
  | Let(name: string, value: Expr, body: Expr)
  | If(cond: Expr, thenBranch: Expr, elseBranch: Expr)
  | Match(scrutinee: Expr, arms: List<(Pat, Expr)>)
  | Record(fields: List<(string, Expr)>)
  | Field(target: Expr, name: string)
  | ListE(items: List<Expr>)
  | Tuple(items: List<Expr>)
  | BinOp(op: string, left: Expr, right: Expr)
  | UnOp(op: string, operand: Expr)
  | Ctor(name: string, args: List<Expr>)
  | Quote(body: Expr)
  | Splice(body: Expr)
  | Escape(body: Expr)
  | MacroCall(name: string, args: List<Expr>)
  | Seq(first: Expr, rest: Expr)

data Value =
  | Null
  | Bool(value: boolean)
  | Num(value: number)
  | Str(value: string)
  | Arr(items: List<Value>)
  | Obj(fields: List<(string, Value)>)

data Cmp = Lt | Le | Gt | Ge | Eq

data TypeSpec =
  | TNumber(integer: boolean, bounds: List<(Cmp, number)>)
  | TString(lengthBounds: List<(Cmp, number)>)
  | TBoolean
  | TLiteral(lit: Lit)
  | TArray(elem: TypeSpec)
  | TObject(fields: List<(string, TypeSpec)>)
  | TOptional(inner: TypeSpec)
  | TUnion(alts: List<TypeSpec>)
  | TUnknown
  | TNamed(name: string)

data TypeError = TypeError(path: string, message: string)

data Lens<PP, PD, QP, QD> = Lens(onPos: (PP) => QP, onDir: (PP, QD) => PD)

data Machine<S, PP, PD> = Machine(state: S, readout: (S) => PP, update: (S, PD) => S)

fn Lens.id<P, D>(): Lens<P, D, P, D> = Lens((p) => p, (p, d) => d)

fn Lens.compose<PP, PD, QP, QD, RP, RD>(f: Lens<PP, PD, QP, QD>, g: Lens<QP, QD, RP, RD>): Lens<PP, PD, RP, RD> =
  match (f, g) {
    (Lens(fPos, fDir), Lens(gPos, gDir)) =>
      Lens((p) => gPos(fPos(p)), (p, r) => fDir(p, gDir(fPos(p), r)))
  }

fn Machine.through<S, PP, PD, QP, QD>(m: Machine<S, PP, PD>, l: Lens<PP, PD, QP, QD>): Machine<S, QP, QD> =
  match (m, l) {
    (Machine(s0, readout, update), Lens(onPos, onDir)) =>
      Machine(s0, (s) => onPos(readout(s)), (s, e) => update(s, onDir(readout(s), e)))
  }

fn Machine.readout<S, P, D>(m: Machine<S, P, D>): P =
  match m { Machine(s, readout, _) => readout(s) }

fn Machine.step<S, P, D>(m: Machine<S, P, D>, d: D): Machine<S, P, D> =
  match m { Machine(s, readout, update) => Machine(update(s, d), readout, update) }

fn Machine.run<S, P, D>(m: Machine<S, P, D>, ds: List<D>): List<P> =
  match ds {
    [] => [Machine.readout(m)],
    [d, ...rest] => [Machine.readout(m)] ++ Machine.run(Machine.step(m, d), rest)
  }

fn Option.map<T, U>(o: Option<T>, f: (T) => U): Option<U> =
  match o { None => None, Some(x) => Some(f(x)) }

fn Option.flatMap<T, U>(o: Option<T>, f: (T) => Option<U>): Option<U> =
  match o { None => None, Some(x) => f(x) }

fn Option.unwrapOr<T>(o: Option<T>, fallback: T): T =
  match o { None => fallback, Some(x) => x }

fn Option.isSome<T>(o: Option<T>): boolean =
  match o { None => false, Some(_) => true }

fn Result.map<T, U, E>(r: Result<T, E>, f: (T) => U): Result<U, E> =
  match r { Ok(x) => Ok(f(x)), Err(e) => Err(e) }

fn Result.mapErr<T, E, F>(r: Result<T, E>, f: (E) => F): Result<T, F> =
  match r { Ok(x) => Ok(x), Err(e) => Err(f(e)) }

fn Result.flatMap<T, U, E>(r: Result<T, E>, f: (T) => Result<U, E>): Result<U, E> =
  match r { Ok(x) => f(x), Err(e) => Err(e) }

fn Result.isOk<T, E>(r: Result<T, E>): boolean =
  match r { Ok(_) => true, Err(_) => false }

fn Result.unwrapOr<T, E>(r: Result<T, E>, fallback: T): T =
  match r { Ok(x) => x, Err(_) => fallback }

fn List.head<T>(xs: List<T>): Option<T> =
  match xs { [] => None, [x, ..._] => Some(x) }

fn List.tail<T>(xs: List<T>): List<T> =
  match xs { [] => [], [_, ...rest] => rest }

fn List.isEmpty<T>(xs: List<T>): boolean =
  match xs { [] => true, _ => false }

fn List.push<T>(xs: List<T>, x: T): List<T> = xs ++ [x]

fn List.any<T>(xs: List<T>, p: (T) => boolean): boolean =
  match xs { [] => false, [x, ...rest] => if p(x) { true } else { List.any(rest, p) } }

fn List.all<T>(xs: List<T>, p: (T) => boolean): boolean =
  match xs { [] => true, [x, ...rest] => if p(x) { List.all(rest, p) } else { false } }

fn List.find<T>(xs: List<T>, p: (T) => boolean): Option<T> =
  match xs { [] => None, [x, ...rest] => if p(x) { Some(x) } else { List.find(rest, p) } }

fn List.zip<T, U>(xs: List<T>, ys: List<U>): List<(T, U)> =
  match (xs, ys) {
    ([x, ...xr], [y, ...yr]) => [(x, y)] ++ List.zip(xr, yr),
    _ => []
  }

fn List.flatMap<T, U>(xs: List<T>, f: (T) => List<U>): List<U> =
  List.foldl(xs, [], (acc, x) => acc ++ f(x))

fn List.sum(xs: List<number>): number =
  List.foldl(xs, 0, (acc, x) => acc + x)

fn List.join(xs: List<string>, sep: string): string =
  match xs {
    [] => \"\",
    [x] => x,
    [x, ...rest] => x ++ sep ++ List.join(rest, sep)
  }

fn List.insertBy<T>(xs: List<T>, x: T, key: (T) => number): List<T> =
  match xs {
    [] => [x],
    [y, ...rest] => if key(x) < key(y) { [x, y] ++ rest } else { [y] ++ List.insertBy(rest, x, key) }
  }

fn List.sortBy<T>(xs: List<T>, key: (T) => number): List<T> =
  List.foldl(xs, [], (acc, x) => List.insertBy(acc, x, key))

fn TypeError.render(e: TypeError): string =
  match e { TypeError(path, message) => if path == \"\" { message } else { path ++ \" \" ++ message } }

fn Value.quote(s: string): string =
  \"\\\"\" ++ List.join(List.map(String.chars(s), (c) =>
    if c == \"\\\"\" { \"\\\\\\\"\" }
    else if c == \"\\\\\" { \"\\\\\\\\\" }
    else if c == \"\\n\" { \"\\\\n\" }
    else if c == \"\\t\" { \"\\\\t\" }
    else if c == \"\\r\" { \"\\\\r\" }
    else { c }), \"\") ++ \"\\\"\"

fn Value.render(v: Value): string =
  match v {
    Null => \"null\",
    Bool(b) => show(b),
    Num(n) => show(n),
    Str(s) => Value.quote(s),
    Arr(items) => \"[\" ++ List.join(List.map(items, Value.render), \",\") ++ \"]\",
    Obj(fields) => \"{\" ++ List.join(List.map(fields, (f) => match f { (k, x) => Value.quote(k) ++ \":\" ++ Value.render(x) }), \",\") ++ \"}\",
  }

fn Value.lookup(fields: List<(string, Value)>, name: string): Option<Value> =
  match fields {
    [] => None,
    [(k, x), ...rest] => if k == name { Some(x) } else { Value.lookup(rest, name) },
  }

fn Value.field(fields: List<(string, Value)>, name: string): Value =
  Option.unwrapOr(Value.lookup(fields, name), Null)

fn Value.asNumber(v: Value): number = match v { Num(x) => x, _ => fail(\"expected a number\") }
fn Value.asString(v: Value): string = match v { Str(x) => x, _ => fail(\"expected a string\") }
fn Value.asBool(v: Value): boolean = match v { Bool(x) => x, _ => fail(\"expected a boolean\") }
fn Value.asList(v: Value): List<Value> = match v { Arr(xs) => xs, _ => fail(\"expected an array\") }
fn Value.asFields(v: Value): List<(string, Value)> = match v { Obj(fs) => fs, _ => fail(\"expected an object\") }

fn Lit.text(l: Lit): string =
  match l { LNum(n) => show(n), LStr(s) => \"'\" ++ s ++ \"'\", LBool(b) => show(b), LUnit => \"()\" }

fn Lit.matches(l: Lit, v: Value): boolean =
  match (l, v) {
    (LNum(n), Num(x)) => n == x,
    (LStr(s), Str(x)) => s == x,
    (LBool(b), Bool(x)) => b == x,
    _ => false,
  }

fn TypeSpec.expected(spec: TypeSpec): string =
  match spec {
    TNumber(integer, _) => if integer { \"an integer\" } else { \"a number\" },
    TString(_) => \"a string\",
    TBoolean => \"a boolean\",
    TLiteral(l) => Lit.text(l),
    TArray(_) => \"an array\",
    TObject(_) => \"an object\",
    TOptional(inner) => TypeSpec.expected(inner),
    TUnion(alts) => List.join(List.map(alts, TypeSpec.expected), \" or \"),
    TUnknown => \"anything\",
    TNamed(name) => name,
  }

fn Cmp.holds(c: Cmp, x: number, n: number): boolean =
  match c { Lt => x < n, Le => x <= n, Gt => x > n, Ge => x >= n, Eq => x == n }

fn Cmp.text(c: Cmp): string =
  match c { Lt => \"<\", Le => \"<=\", Gt => \">\", Ge => \">=\", Eq => \"==\" }

fn validate(spec: TypeSpec, v: Value): Result<Value, TypeError> = validateAt(\"\", spec, v)

fn joinPath(path: string, key: string): string = if path == \"\" { key } else { path ++ \".\" ++ key }

fn validateBounds(path: string, x: number, bounds: List<(Cmp, number)>, was: string): Result<Value, TypeError> =
  match bounds {
    [] => Ok(Num(x)),
    [(c, n), ...rest] =>
      if Cmp.holds(c, x, n) { validateBounds(path, x, rest, was) }
      else { Err(TypeError(path, \"must be \" ++ Cmp.text(c) ++ \" \" ++ show(n) ++ \" (was \" ++ was ++ \")\")) },
  }

fn validateLength(path: string, s: string, bounds: List<(Cmp, number)>): Result<Value, TypeError> =
  match bounds {
    [] => Ok(Str(s)),
    [(c, n), ...rest] =>
      if Cmp.holds(c, String.length(s), n) { validateLength(path, s, rest) }
      else { Err(TypeError(path, \"must have length \" ++ Cmp.text(c) ++ \" \" ++ show(n) ++ \" (was \" ++ show(String.length(s)) ++ \")\")) },
  }

fn validateItems(path: string, elem: TypeSpec, items: List<Value>, i: number): Result<Value, TypeError> =
  match items {
    [] => Ok(Null),
    [x, ...rest] => match validateAt(path ++ \"[\" ++ show(i) ++ \"]\", elem, x) {
      Err(e) => Err(e),
      Ok(_) => validateItems(path, elem, rest, i + 1),
    },
  }

fn validateFields(path: string, specs: List<(string, TypeSpec)>, fields: List<(string, Value)>): Result<Value, TypeError> =
  match specs {
    [] => Ok(Null),
    [(k, s), ...rest] => {
      let here = joinPath(path, k)
      let step = match Value.lookup(fields, k) {
        None => match s {
          TOptional(_) => Ok(Null),
          TUnknown => Ok(Null),
          _ => Err(TypeError(here, \"must be \" ++ TypeSpec.expected(s) ++ \" (was missing)\")),
        },
        Some(x) => validateAt(here, s, x),
      }
      match step {
        Err(e) => Err(e),
        Ok(_) => validateFields(path, rest, fields),
      }
    },
  }

fn validateAt(path: string, spec: TypeSpec, v: Value): Result<Value, TypeError> =
  match spec {
    TUnknown => Ok(v),
    TNamed(name) => Err(TypeError(path, \"unresolved type \" ++ name)),
    TBoolean => match v {
      Bool(_) => Ok(v),
      _ => Err(TypeError(path, \"must be a boolean (was \" ++ Value.render(v) ++ \")\")),
    },
    TNumber(integer, bounds) => match v {
      Num(x) =>
        if integer && !isInteger(x) { Err(TypeError(path, \"must be an integer (was \" ++ show(x) ++ \")\")) }
        else { validateBounds(path, x, bounds, show(x)) },
      _ => Err(TypeError(path, \"must be \" ++ TypeSpec.expected(spec) ++ \" (was \" ++ Value.render(v) ++ \")\")),
    },
    TString(bounds) => match v {
      Str(s) => validateLength(path, s, bounds),
      _ => Err(TypeError(path, \"must be a string (was \" ++ Value.render(v) ++ \")\")),
    },
    TLiteral(l) =>
      if Lit.matches(l, v) { Ok(v) }
      else { Err(TypeError(path, \"must be \" ++ Lit.text(l) ++ \" (was \" ++ Value.render(v) ++ \")\")) },
    TArray(elem) => match v {
      Arr(items) => match validateItems(path, elem, items, 0) { Err(e) => Err(e), Ok(_) => Ok(v) },
      _ => Err(TypeError(path, \"must be an array (was \" ++ Value.render(v) ++ \")\")),
    },
    TObject(specs) => match v {
      Obj(fields) => match validateFields(path, specs, fields) { Err(e) => Err(e), Ok(_) => Ok(v) },
      _ => Err(TypeError(path, \"must be an object (was \" ++ Value.render(v) ++ \")\")),
    },
    TOptional(inner) => match v {
      Null => Ok(v),
      _ => validateAt(path, inner, v),
    },
    TUnion(alts) =>
      if List.any(alts, (a) => Result.isOk(validateAt(path, a, v))) { Ok(v) }
      else { Err(TypeError(path, \"must be \" ++ TypeSpec.expected(spec) ++ \" (was \" ++ Value.render(v) ++ \")\")) },
  }
"

end CatScript.Prelude
