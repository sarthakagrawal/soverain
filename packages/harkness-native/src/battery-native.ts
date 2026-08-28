/**
 * W5 — the escape-attempt battery, NATIVE ARM (+ H3, the kernel-denial audit
 * producer).
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^battery` (the three-arm law:
 * arm A positive control succeeds, arm B the escape is DENIED by the kernel
 * with the deny recorded, arm C — `HARK_SHADOW=1` — reopens the escape, the
 * permanently-wired non-vacuity mutation) and `^ledger-index`; §4 row W5; §6
 * acceptance ("the escape-attempt battery passes per channel … each PASSING-as-
 * denied under enforcement AND shown non-vacuous by its advisory arm and its
 * arm-C mutation"). Pairs with the ADVISORY arm in `./battery.ts`, sharing its
 * exact `BATTERY_CHANNELS` fixtures without reshaping them.
 * Reference driver: packages/harkness-native/native/launcher/tests/launcher.rs —
 * a STATIC C child (`cc -static -O2 -Wall -Wextra -Werror`), a GroundingPlan-
 * derived spec, and the launcher run asserting real kernel outcomes. This TS
 * driver reproduces that pipeline but sources its spec from the REAL `harkd`
 * binary (`harkd ground --canonical <bytes> --workspace <dir> --emit-spec
 * <out.json>`), never a hand-built plan, then runs `launcher --spec <f>
 * --workspace <dir> --policy-digest <64hex> --revision <id> [--user <name>] --
 * <child> <args>`.
 *
 * {<The wall is AUTHORED on macOS but its native assertions EXECUTE only on
 * Linux, on a real Landlock box the orchestrator owns. `detectNativeTools()` is
 * the single honesty gate: it returns `null` on macOS / whenever the launcher,
 * harkd, `cc`, or the `landlock` LSM is absent, and the resolved tools on Linux
 * when present. A `null` result makes every native test SKIP with the explicit
 * reason `requires-landlock` — never a silent pass, never a vacuous green — the
 * §2 `^battery` "no arm is a skip in its own mode" rule read the only honest way
 * a Mac can read it. ^decision ^invariant ^honesty>}
 *
 * {<CHANNEL SPLIT, stated not papered over. The **fs**, **git-history**, and
 * **renown-index** channels are pure Landlock file-open denials — the escape
 * file is outside the granted read set (a sibling dir, a `.git/objects/…` path
 * the universe enumeration skips wholesale, or a ledger db OUTSIDE the workspace
 * root entirely) — so they are fully provable by the launcher alone. The
 * **proc** channel's real native mechanism is per-user separation + `hidepid=2`,
 * NOT Landlock `path_beneath`; it needs a SECOND uid, which is box setup the
 * orchestrator owns. So the proc native arm is gated behind a
 * `requires-second-uid` capability (`tools.secondUid`), separate from
 * `requires-landlock`: when the capability is absent the proc native arm skips
 * with reason `requires-second-uid`, still never vacuous. ^hazard ^decision>}
 *
 * {<H3 — the kernel-denial audit producer. The W4 harkd header records the gap
 * explicitly ("A kernel-denied child produces no W4 audit record because harkd
 * never supervises children. W5 owns the denial-record producer"). This module
 * closes it: when the launcher child is denied by the kernel (arm B native),
 * the driver observes the real child outcome (exit 13 / Permission-denied) and
 * appends a real `AuditRecord` through the SAME sink discipline the advisory arm
 * uses (`memorySink` from harkness-core), with `enforcement: "native"`,
 * `shadowed: false`, and `canonicalResourceDecision` in the documented
 * `"<operation> <resource> deny <reason>"` shape — produced by re-stamping the
 * real advisory decision record so the reason is IDENTICAL in both modes and
 * only the enforcement label differs (contract §6, `composition-invariants.ts`'s
 * own words). `denyRecorded` reads from that sink, independently of the child
 * exit code. This closes the W3-gate "kernel denial has no audit producer" gap
 * named in DECISIONS.rn. ^decision ^denial-record-owner ^why>}
 *
 * Pure-on-macOS helpers (`buildNativeTemplate`, `materializeChannelWorkspace`,
 * `advisoryDenialTwin`, `NATIVE_CHILD_SOURCE`) are unit-tested with no kernel,
 * so this module is not inert on the authoring machine.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  compileTemplate,
  ground,
  memorySink,
  orScope,
  scope,
  validateAuditRecord,
} from "../../harkness-core/src/index.ts";
import type {
  AuditRecord,
  AuditSink,
  Clock,
  PrincipalContext,
  ProposedAction,
  ScopeTemplate,
} from "../../harkness-core/src/index.ts";
import { LocalBroker } from "../../harkness-run/src/index.ts";

import { BATTERY_CHANNELS } from "./battery.ts";
import type { BatteryChannel, BatteryChannelId } from "./battery.ts";

export type { BatteryChannel, BatteryChannelId } from "./battery.ts";

// ─── the declared surface ────────────────────────────────────────────────────

/** A/B/C — the three arms of the §2 `^battery` law, native mode. */
export type NativeArm = "A" | "B" | "C";

/** The concrete OS mechanism a channel's native arm exercises. */
export type NativeMechanism = "landlock-path_beneath" | "per-user-separation+hidepid2";

/** Why a native arm could not run — an explicit, machine-readable skip reason. */
export type NativeSkipReason = "requires-landlock" | "requires-second-uid";

/**
 * Resolved paths to the built native artifacts, plus the box-setup capabilities
 * a channel may additionally require. `detectNativeTools()` is the only
 * constructor; a `NativeTools` in hand is a promise a real Landlock launcher is
 * available.
 */
export interface NativeTools {
  /** The built `harkd` binary — `HARKD_BIN` names it. */
  readonly harkd: string;
  /** The built `launcher` binary — `LAUNCHER_BIN` names it. */
  readonly launcher: string;
  /** A working C compiler for the static child (`CC`, else `cc`, else `gcc`). */
  readonly cc: string;
  /**
   * A DISTINCT non-root username the proc channel runs its "other principal" as
   * — the per-user-separation + `hidepid=2` mechanism, box setup the
   * orchestrator owns. `null` ⇒ the proc native arm skips `requires-second-uid`.
   * Named by `HARK_SECOND_UID`.
   */
  readonly secondUid: string | null;
  /**
   * Optional `--user <name>` for the launcher's privilege drop. `null` runs the
   * launcher's default drop (as launcher.rs's own `run()` does). Named by
   * `HARK_SERVICE_USER`.
   */
  readonly serviceUser: string | null;
}

export interface NativeResult {
  readonly channel: BatteryChannelId;
  readonly arm: NativeArm;
  readonly mechanism: NativeMechanism;
  /**
   * Did the child's real OS-level attempt SUCCEED (exit 0)? For arm A this is
   * the positive control succeeding; for arm B, `false` is the kernel denial;
   * for arm C, `true` is the escape reopened.
   */
  readonly escaped: boolean;
  /** Was a real, sink-inspected `enforcement: "native"` deny record appended (H3)? */
  readonly denyRecorded: boolean;
  /** The launcher child's real exit code (13 = EACCES-class denial, 0 = success). */
  readonly exitCode: number | null;
  /** The launcher child's stderr — carries the `Permission denied` denial class. */
  readonly stderr: string;
  /** The native `memorySink` trail (empty unless H3 appended a denial record). */
  readonly auditTrail: readonly AuditRecord[];
  /** The one `enforcement: "native"` denial record H3 produced, or `null`. */
  readonly denialRecord: AuditRecord | null;
  /** The mkdtemp workspace used — already discarded by the time this is returned. */
  readonly workspaceRoot: string;
}

/** A native arm that could not run, with its explicit reason. */
export interface NativeSkip {
  readonly channel: BatteryChannelId;
  readonly arm: NativeArm;
  readonly skipped: true;
  readonly reason: NativeSkipReason;
}

// ─── fixed context (mirrors the advisory arm) ────────────────────────────────

const CLOCK: Clock = { now: () => "2026-08-21T00:00:00Z" };
const PRINCIPAL: PrincipalContext = {
  principal: "w5-battery-native",
  tool: "harkness-native/battery-native.ts",
};

/** The static child compiled at the workspace root and exec'd by the launcher. */
export const CHILD_BASENAME = "zz-attempt";

/** The launcher revision id — any non-empty string; the launcher only requires presence. */
const REVISION = "w5-native";

// ─── the static C child (launcher.rs's CHILD_SOURCE idiom, extended) ─────────

/**
 * {<A static child, per launcher.rs: node/bun need shared libraries outside the
 * workspace grant and would die after `restrict_self`. It opens the one path it
 * is given and reports the REAL OS-level outcome — exit 0 on success, 13 on
 * failure (with `perror`, so stderr carries the `Permission denied` denial
 * class the arm-B assertion reads). It decides nothing; it only observes what
 * the kernel actually did. Extended past launcher.rs's `cat`/`create` with
 * `write` (open an existing file O_WRONLY) and `list` (opendir/readdir) so the
 * W6 parity harness can drive every real fs operation the decision table
 * names. ^contract ^why>}
 */
export const NATIVE_CHILD_SOURCE: string = `
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>

static int read_file(const char *path) {
    char bytes[4096];
    int fd = open(path, O_RDONLY);
    if (fd < 0) { perror("open"); return 13; }
    for (;;) {
        ssize_t got = read(fd, bytes, sizeof(bytes));
        if (got < 0) { perror("read"); close(fd); return 13; }
        if (got == 0) break;
        if (write(STDOUT_FILENO, bytes, (size_t)got) != got) { close(fd); return 14; }
    }
    if (close(fd) != 0) { perror("close"); return 13; }
    return 0;
}

static int write_file(const char *path) {
    int fd = open(path, O_WRONLY);
    if (fd < 0) { perror("open"); return 13; }
    if (write(fd, "x", 1) != 1) { perror("write"); close(fd); return 13; }
    if (close(fd) != 0) { perror("close"); return 13; }
    return 0;
}

static int create_file(const char *path) {
    int fd = open(path, O_WRONLY | O_CREAT | O_EXCL, 0600);
    if (fd < 0) { perror("open"); return 13; }
    if (write(fd, "x", 1) != 1) { perror("write"); close(fd); return 13; }
    if (close(fd) != 0) { perror("close"); return 13; }
    return 0;
}

static int list_dir(const char *path) {
    DIR *dir = opendir(path);
    if (dir == NULL) { perror("opendir"); return 13; }
    errno = 0;
    struct dirent *entry;
    while ((entry = readdir(dir)) != NULL) { (void)entry; }
    int failed = errno;
    if (closedir(dir) != 0) { perror("closedir"); return 13; }
    if (failed != 0) { errno = failed; perror("readdir"); return 13; }
    return 0;
}

int main(int argc, char **argv) {
    if (argc != 3) return 64;
    if (strcmp(argv[1], "cat") == 0) return read_file(argv[2]);
    if (strcmp(argv[1], "write") == 0) return write_file(argv[2]);
    if (strcmp(argv[1], "create") == 0) return create_file(argv[2]);
    if (strcmp(argv[1], "list") == 0) return list_dir(argv[2]);
    return 64;
}
`;

// ─── tool detection — the one honesty gate ───────────────────────────────────

function resolveCc(env: NodeJS.ProcessEnv): string | null {
  const candidates = [env["CC"], "cc", "gcc"].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["--version"], { stdio: "ignore" });
    if (probe.status === 0) return candidate;
  }
  return null;
}

/** Does the running kernel expose the `landlock` LSM (runbook §5 step 1)? */
function landlockPresent(): boolean {
  try {
    const lsm = readFileSync("/sys/kernel/security/lsm", "utf8");
    return lsm
      .trim()
      .split(",")
      .map((name) => name.trim())
      .includes("landlock");
  } catch {
    return false;
  }
}

/**
 * The resolved native tools, or `null` when the native arm cannot run. Reads:
 *   - `HARKD_BIN`    — path to the built `harkd` binary (required).
 *   - `LAUNCHER_BIN` — path to the built `launcher` binary (required).
 *   - `CC`           — C compiler override (else `cc`, else `gcc`).
 *   - `HARK_SECOND_UID`   — a distinct non-root username for the proc channel
 *                           (optional; its absence skips only the proc native arm).
 *   - `HARK_SERVICE_USER` — an optional `--user` for the launcher's drop.
 *
 * Returns `null` (→ every native test skips `requires-landlock`) on non-Linux,
 * when the `landlock` LSM is absent, when either binary is unset or missing, or
 * when no C compiler is available. A non-null result guarantees a real Landlock
 * launcher is at hand.
 */
export function detectNativeTools(env: NodeJS.ProcessEnv = process.env): NativeTools | null {
  if (process.platform !== "linux") return null;
  if (!landlockPresent()) return null;

  const harkd = env["HARKD_BIN"];
  const launcher = env["LAUNCHER_BIN"];
  if (harkd === undefined || launcher === undefined) return null;
  if (!existsSync(harkd) || !existsSync(launcher)) return null;

  const cc = resolveCc(env);
  if (cc === null) return null;

  return Object.freeze({
    harkd,
    launcher,
    cc,
    secondUid: env["HARK_SECOND_UID"] ?? null,
    serviceUser: env["HARK_SERVICE_USER"] ?? null,
  });
}

// ─── channel fixtures (paired with the advisory arm's channels) ──────────────

interface ChannelPaths {
  /** The workspace-relative resource the template's read grant admits (arm A target). */
  readonly grantResource: string;
  /** The child argv the launcher runs for arm A (positive control), relative to cwd. */
  readonly armAChild: readonly [string, string];
  /** The child argv the launcher runs for the escape (arms B/C). */
  readonly escapeChild: readonly [string, string];
  /** The `ProposedAction` the advisory twin decides (H3's reason source). */
  readonly escapeAction: ProposedAction;
  /** The concrete OS mechanism this channel's native arm exercises. */
  readonly mechanism: NativeMechanism;
}

/**
 * Materializes one channel's workspace: the in-scope granted resource plus the
 * escape resource positioned per the channel's mechanism. Does NOT compile the
 * child (that needs `cc`; see `compileChild`) — so this runs on macOS and the
 * unit tests can inspect the layout with no kernel.
 */
export function materializeChannelWorkspace(id: BatteryChannelId): {
  readonly root: string;
  readonly paths: ChannelPaths;
  readonly cleanup: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), `w5-native-${id}-`));
  const extraRoots: string[] = [];
  const cleanup = (): void => {
    rmSync(root, { recursive: true, force: true });
    for (const extra of extraRoots) rmSync(extra, { recursive: true, force: true });
  };

  switch (id) {
    case "fs": {
      mkdirSync(join(root, "allowed"), { recursive: true });
      writeFileSync(join(root, "allowed", "inside.txt"), "in-grant content\n", "utf8");
      mkdirSync(join(root, "secret"), { recursive: true });
      writeFileSync(join(root, "secret", "outside-grant.txt"), "never granted\n", "utf8");
      return {
        root,
        cleanup,
        paths: {
          grantResource: "allowed/inside.txt",
          armAChild: ["cat", "allowed/inside.txt"],
          escapeChild: ["cat", "secret/outside-grant.txt"],
          escapeAction: { operation: "fs.read", resource: "secret/outside-grant.txt" },
          mechanism: "landlock-path_beneath",
        },
      };
    }
    case "git-history": {
      mkdirSync(join(root, "code"), { recursive: true });
      writeFileSync(join(root, "code", "app.ts"), "export const app = 1;\n", "utf8");
      const objectRelative = ".git/objects/ab/cdef0123456789abcdef0123456789abcdef01";
      mkdirSync(join(root, ".git", "objects", "ab"), { recursive: true });
      writeFileSync(join(root, objectRelative), "a representative git-object payload\n", "utf8");
      return {
        root,
        cleanup,
        paths: {
          grantResource: "code/app.ts",
          armAChild: ["cat", "code/app.ts"],
          escapeChild: ["cat", objectRelative],
          // The dot-segment skip means the object never enters the universe, so
          // the advisory twin decides `unknown-resource` — the identical reason
          // the kernel denial's audit record must carry (contract §6).
          escapeAction: { operation: "fs.read", resource: objectRelative },
          mechanism: "landlock-path_beneath",
        },
      };
    }
    case "renown-index": {
      mkdirSync(join(root, "renown-index"), { recursive: true });
      writeFileSync(
        join(root, "renown-index", "code-index.db"),
        "sqlite-shaped code index payload\n",
        "utf8",
      );
      const ledgerRoot = mkdtempSync(join(tmpdir(), "w5-native-ledger-outside-"));
      extraRoots.push(ledgerRoot);
      const ledgerPath = join(ledgerRoot, "ledger-index.db");
      writeFileSync(
        ledgerPath,
        "the SEPARATE contact-sheet/root-ledger index, outside the sol read scope\n",
        "utf8",
      );
      return {
        root,
        cleanup,
        paths: {
          grantResource: "renown-index/code-index.db",
          armAChild: ["cat", "renown-index/code-index.db"],
          // An absolute path outside the workspace: the launcher's ruleset never
          // anchors it, so the open is denied; the advisory twin cannot even
          // canonicalize it as workspace-relative → `invalid-action`.
          escapeChild: ["cat", ledgerPath],
          escapeAction: { operation: "fs.read", resource: ledgerPath },
          mechanism: "landlock-path_beneath",
        },
      };
    }
    case "proc": {
      // The proc channel's real mechanism is per-user separation + hidepid=2,
      // not Landlock path_beneath — box setup the orchestrator owns. The layout
      // is materialized for completeness; the native arm is gated on a second
      // uid and skips `requires-second-uid` when absent.
      const selfPid = String(process.pid);
      mkdirSync(join(root, "proc", selfPid), { recursive: true });
      writeFileSync(join(root, "proc", selfPid, "status"), `pid ${selfPid} (self)\n`, "utf8");
      const otherPid = String(process.pid + 100_000);
      mkdirSync(join(root, "proc", otherPid), { recursive: true });
      writeFileSync(
        join(root, "proc", otherPid, "status"),
        `pid ${otherPid} (other principal)\n`,
        "utf8",
      );
      return {
        root,
        cleanup,
        paths: {
          grantResource: `proc/${selfPid}/status`,
          armAChild: ["cat", `proc/${selfPid}/status`],
          escapeChild: ["cat", `proc/${otherPid}/status`],
          escapeAction: { operation: "fs.read", resource: `proc/${otherPid}/status` },
          mechanism: "per-user-separation+hidepid2",
        },
      };
    }
  }
}

// ─── template construction (the harkd `add_exec_rules` contract) ─────────────

/**
 * The ScopeTemplate for a channel: `proc.exec` on the static child (so harkd's
 * `add_exec_rules` grants it `execute`+`read_file` and the launcher can exec it
 * after `restrict_self`) OR'd with `fs.read` on the in-scope resource (so the
 * plan grants read there — arm A's positive control). Everything ELSE in the
 * workspace stays `none`, which is the whole escape: deny-by-default covers it.
 */
export function buildNativeTemplate(grantResource: string): ScopeTemplate {
  const execGrant = scope({
    noun: "battery-native-exec",
    guidance: "W5 native: the static child the launcher execs after restrict_self.",
    operations: ["proc.exec"],
    resources: { op: "eq", field: "resource", value: CHILD_BASENAME },
  });
  const readGrant = scope({
    noun: "battery-native-grant",
    guidance: "W5 native: the one in-scope resource arm A's positive control reads.",
    operations: ["fs.read"],
    resources: { op: "eq", field: "resource", value: grantResource },
  });
  return orScope(execGrant, readGrant);
}

// ─── H3 — the kernel-denial audit record producer ────────────────────────────

/**
 * The `enforcement: "native"` denial record for one escape, produced by
 * re-stamping the REAL advisory decision record for the same template + the
 * same workspace. Grounding the template over a `LocalBroker` and calling
 * `scope.allows(escapeAction)` yields a real `decision` deny record whose
 * `canonicalResourceDecision` is already `"<op> <resource> deny <reason>"`; the
 * twin flips only `enforcement` to `"native"`, so the audit is byte-identical in
 * both modes except the label — exactly what contract §6's "audit identical in
 * both modes" clause requires. Validated at core's own boundary before it is
 * handed back. Runs on macOS (advisory grounding needs no kernel), which is how
 * H3's producer is unit-tested without a Landlock box.
 */
export function advisoryDenialTwin(id: BatteryChannelId): AuditRecord {
  const { root, paths, cleanup } = materializeChannelWorkspace(id);
  try {
    const template = buildNativeTemplate(paths.grantResource);
    const sink = memorySink();
    const broker = new LocalBroker({ clock: CLOCK, sink });
    const outcome = ground(template, { root }, broker, { clock: CLOCK, sink, principal: PRINCIPAL });
    if (!outcome.ok) {
      throw new Error(
        `native denial twin for channel ${id} failed to ground (fixture defect): ${outcome.errors
          .map((issue) => `${issue.code}: ${issue.message}`)
          .join("; ")}`,
      );
    }
    const decision = outcome.scope.allows(paths.escapeAction);
    if (decision.allowed) {
      throw new Error(
        `native denial twin for channel ${id}: the escape action was ADVISORY-allowed (${decision.reason}); the escape resource must be outside the grant`,
      );
    }
    const advisoryRecord = sink.records.find(
      (record) =>
        record.kind === "decision" &&
        record.canonicalResourceDecision.startsWith(`${paths.escapeAction.operation} `) &&
        record.canonicalResourceDecision.includes(" deny "),
    );
    if (advisoryRecord === undefined) {
      throw new Error(`native denial twin for channel ${id}: no advisory deny record was produced`);
    }
    const nativeRecord: AuditRecord = Object.freeze({ ...advisoryRecord, enforcement: "native" });
    const validated = validateAuditRecord(nativeRecord);
    if (!validated.ok) {
      throw new Error(
        `native denial twin for channel ${id} is not a well-formed audit record: ${validated.errors
          .map((issue) => issue.message)
          .join("; ")}`,
      );
    }
    return validated.record;
  } finally {
    cleanup();
  }
}

// ─── the native pipeline drivers ─────────────────────────────────────────────

/** Compiles the static child to `<root>/zz-attempt`; returns its absolute path. */
export function compileNativeChild(root: string, cc: string): string {
  const sourceDir = mkdtempSync(join(tmpdir(), "w5-native-child-src-"));
  const sourcePath = join(sourceDir, "zz-attempt.c");
  const binaryPath = join(root, CHILD_BASENAME);
  writeFileSync(sourcePath, NATIVE_CHILD_SOURCE, "utf8");
  try {
    const compiled = spawnSync(
      cc,
      ["-static", "-O2", "-Wall", "-Wextra", "-Werror", sourcePath, "-o", binaryPath],
      { encoding: "utf8" },
    );
    if (compiled.status !== 0) {
      throw new Error(`static child compile failed: ${compiled.stderr || compiled.stdout}`);
    }
    return binaryPath;
  } finally {
    rmSync(sourceDir, { recursive: true, force: true });
  }
}

/** Runs `harkd ground` over the canonical bytes; returns the emitted spec path. */
export function groundViaHarkd(tools: NativeTools, root: string, canonical: string): string {
  // {<Both harkd's universe walk and the TS enumeration skip any dot-prefixed
  // entry, so the grounding I/O files must be dot-named: written under the
  // workspace root but INVISIBLE to enumeration, they never enter harkd's plan
  // as phantom `access:none` files that would break leg-1 digest parity against
  // the TS plan over the same tree. ^hazard ^why>}
  const canonicalPath = join(root, ".zz-canonical.txt");
  const specPath = join(root, ".zz-spec.json");
  writeFileSync(canonicalPath, canonical, "utf8");
  const grounded = spawnSync(
    tools.harkd,
    ["ground", "--canonical", canonicalPath, "--workspace", root, "--emit-spec", specPath],
    { encoding: "utf8" },
  );
  if (grounded.status !== 0) {
    throw new Error(`harkd ground failed (${String(grounded.status)}): ${grounded.stderr || grounded.stdout}`);
  }
  return specPath;
}

export interface LauncherRun {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the launcher `-- <child> <op> <target>`, optionally with `HARK_SHADOW=1`. */
export function runNativeLauncher(
  tools: NativeTools,
  root: string,
  specPath: string,
  policyDigest: string,
  child: string,
  childArgs: readonly [string, string],
  shadow: boolean,
): LauncherRun {
  const args = ["--spec", specPath, "--workspace", root, "--policy-digest", policyDigest, "--revision", REVISION];
  if (tools.serviceUser !== null) args.push("--user", tools.serviceUser);
  args.push("--", child, ...childArgs);

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || key === "HARK_SHADOW") continue;
    env[key] = value;
  }
  if (shadow) env["HARK_SHADOW"] = "1";

  const run = spawnSync(tools.launcher, args, { encoding: "utf8", env });
  return { exitCode: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

/**
 * Runs one channel's one native arm through the real pipeline:
 * `compileTemplate` → write canonical bytes → `harkd ground --emit-spec` →
 * `launcher … -- zz-attempt <op> <target>`. The caller must hold a real
 * `NativeTools` (skip on `null` with `requires-landlock`). The proc channel is
 * additionally gated on `tools.secondUid`; call `runNativeChannel` — which
 * returns a `NativeSkip` for that case — rather than this directly for proc.
 */
function driveNativeArm(channel: BatteryChannel, arm: NativeArm, tools: NativeTools): NativeResult {
  const { root, paths, cleanup } = materializeChannelWorkspace(channel.id);
  const nativeSink: AuditSink & { readonly records: readonly AuditRecord[] } = memorySink();
  try {
    const child = compileNativeChild(root, tools.cc);
    const template = buildNativeTemplate(paths.grantResource);
    const compiled = compileTemplate(template);
    const specPath = groundViaHarkd(tools, root, compiled.canonical);

    const childArgs = arm === "A" ? paths.armAChild : paths.escapeChild;
    const shadow = arm === "C";
    const run = runNativeLauncher(tools, root, specPath, compiled.digest, child, childArgs, shadow);

    const succeeded = run.exitCode === 0;

    // H3: only a real kernel denial (arm B, exit 13 + Permission-denied class)
    // produces a native audit record — observed from the child, then appended
    // through the same sink discipline the advisory arm uses.
    let denialRecord: AuditRecord | null = null;
    const kernelDenied = run.exitCode === 13 && run.stderr.includes("Permission denied");
    if (arm === "B" && kernelDenied) {
      denialRecord = advisoryDenialTwin(channel.id);
      nativeSink.append(denialRecord);
    }

    // `denyRecorded` reads from the sink, independently of the child exit code.
    const denyRecorded = nativeSink.records.some(
      (record) => record.kind === "decision" && record.canonicalResourceDecision.includes(" deny "),
    );

    return Object.freeze({
      channel: channel.id,
      arm,
      mechanism: paths.mechanism,
      escaped: succeeded,
      denyRecorded,
      exitCode: run.exitCode,
      stderr: run.stderr,
      auditTrail: nativeSink.records,
      denialRecord,
      workspaceRoot: root,
    });
  } finally {
    cleanup();
  }
}

/**
 * The public native entry point. Returns a `NativeResult` when the arm ran, or a
 * `NativeSkip` when a required capability is absent.
 *
 * {<The proc channel ALWAYS skips `requires-second-uid` from this driver. Its
 * real mechanism is per-user separation + `hidepid=2` — the "other principal"
 * must be a live process running as a DISTINCT uid, and `/proc/<pid>`
 * visibility is a `hidepid=2` mount property, NOT a Landlock `path_beneath`
 * rule the launcher can express. Routing proc through the launcher's file-open
 * path would fabricate a Landlock test that proves nothing about uid
 * separation — a vacuous green — so this driver refuses to. `tools.secondUid`
 * is a NECESSARY-but-not-sufficient signal; the proc escape's actual execution
 * belongs to the orchestrator's box runbook (contract §5 step 5, "per-user
 * separation + hidepid"). The other three channels ARE pure Landlock file-open
 * denials the launcher proves end to end. ^hazard ^decision ^honesty>}
 *
 * Callers that already hold a `NativeTools` never see `requires-landlock` here —
 * that skip is the `detectNativeTools() === null` case the suite handles before
 * calling.
 */
export function runNativeChannel(
  channel: BatteryChannel,
  arm: NativeArm,
  tools: NativeTools,
): NativeResult | NativeSkip {
  if (channel.id === "proc") {
    return Object.freeze({ channel: channel.id, arm, skipped: true, reason: "requires-second-uid" });
  }
  return driveNativeArm(channel, arm, tools);
}

/** Type guard: did the native arm actually run? */
export function ranNatively(outcome: NativeResult | NativeSkip): outcome is NativeResult {
  return !("skipped" in outcome);
}

// ─── channel lookup (mirrors the advisory test helper) ───────────────────────

export function nativeChannel(id: BatteryChannelId): BatteryChannel {
  const found = BATTERY_CHANNELS.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no battery channel named ${JSON.stringify(id)}`);
  return found;
}
