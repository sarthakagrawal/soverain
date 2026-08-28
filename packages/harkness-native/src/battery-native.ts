/**
 * W5 — the escape-attempt battery, NATIVE ARM (+ H3v2, the kernel-denial
 * audit record theorem).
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
 * {<H3v2 — the kernel-denial audit record, as a THEOREM. The W4 harkd header
 * records the gap explicitly ("A kernel-denied child produces no W4 audit
 * record because harkd never supervises children. W5 owns the denial-record
 * producer"). v1 closed it by re-running the advisory grounding and re-
 * stamping the SAME record with `enforcement: "native"` — so contract §6's
 * "audit identical in both modes" clause held by CONSTRUCTION, unfalsifiable
 * (plans/dogfooding-closure-review-1.rn C4). v2: `deriveNativeDenialRecord` is
 * PURE and builds the native-side candidate from NATIVELY-OBSERVED facts only
 * — the policy digest the real launcher binds into the real child's real
 * environment (`HARKNESS_POLICY_DIGEST`, launch.rs `child_environment`,
 * unconditional on every run), echoed by `NATIVE_CHILD_SOURCE` to stdout
 * before it attempts anything so it is present on both the allow and the deny
 * path; the child's real exit code; its real stderr's denial class; and the
 * resource/operation the harness commanded — never by re-running or re-
 * reading the advisory grounding. `compareNativeDenialRecord` then field-
 * compares that candidate against the SAME independently advisory-grounded
 * record v1 used, asserting equality on every field except `enforcement`
 * (definitional) and `timestamp` (both pinned to the one fixed `CLOCK` here,
 * but two real observations in production — equality would be incidental, not
 * the property under test; no ratified document sets this, so it is decided
 * and recorded here). The reason-taxonomy suffix inside
 * `canonicalResourceDecision` (rule-deny vs unknown-resource vs invalid-action)
 * is the one component no kernel fact can independently name — Landlock
 * returns undifferentiated EACCES for all three, exactly the "never EACCES ==
 * reason string" boundary `parity.ts`'s leg 2 already draws — so it is
 * declared per-channel FIXTURE context (`ChannelPaths.expectedReason`), never
 * peeked from the specific advisory record a given run produced.
 * `workspaceIdentity`/`groundingRevision`/`principalContext`/`shadowed` are
 * broker bookkeeping with no OS-observable counterpart, so they are shared
 * context asserted equal as a drift check, not independently re-derived.
 * Everything else in `canonicalResourceDecision` (operation, and the resource
 * — or its `"-"` redaction for a spelled absolute path, mirroring `ground.ts`'s
 * `canonicalizeResource` as a syntactic fact about the string, not a re-run of
 * the policy engine) IS independently derived from the observation — which is
 * why a mutated digest, path, or exit class makes the comparison FAIL with a
 * named field mismatch (`test/battery-native.test.ts`'s falsifiability suite).
 * The deny is appended to the sink ONLY from a comparison-validated record; a
 * real mismatch on the box throws rather than recording a theorem that just
 * failed to hold. This closes the W3-gate "kernel denial has no audit
 * producer" gap named in DECISIONS.rn, now as a theorem instead of a
 * definition. ^decision ^denial-record-owner ^theorem ^falsifiability ^why>}
 *
 * Pure-on-macOS helpers (`buildNativeTemplate`, `materializeChannelWorkspace`,
 * `deriveNativeDenialRecord`, `compareNativeDenialRecord`, `nativeDenialRecord`,
 * `NATIVE_CHILD_SOURCE`) are unit-tested with no kernel, so this module is not
 * inert on the authoring machine.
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
  DecisionReason,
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
  /** Was a real, sink-inspected `enforcement: "native"` deny record appended (H3v2)? */
  readonly denyRecorded: boolean;
  /** The launcher child's real exit code (13 = EACCES-class denial, 0 = success). */
  readonly exitCode: number | null;
  /** The launcher child's stderr — carries the `Permission denied` denial class. */
  readonly stderr: string;
  /** The native `memorySink` trail (empty unless H3v2 appended a denial record). */
  readonly auditTrail: readonly AuditRecord[];
  /** The one `enforcement: "native"` denial record H3v2 produced, or `null`. */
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
 * names. Extended again for H3v2: it echoes `HARKNESS_POLICY_DIGEST` — the
 * value the REAL launcher binds into this REAL process's REAL environment
 * (launch.rs `child_environment`, unconditional on every run) — to stdout as
 * its very first act, before dispatching to any operation, so the digest is
 * observable on BOTH the allow and the deny path. This is the one channel
 * `deriveNativeDenialRecord` trusts for the natively-observed policy digest;
 * it is never re-read from this driver's own `compileTemplate()` call.
 * ^contract ^why>}
 */
export const NATIVE_CHILD_SOURCE: string = `
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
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
    const char *digest = getenv("HARKNESS_POLICY_DIGEST");
    if (digest != NULL) {
        if (printf("DIGEST:%s\\n", digest) < 0) { perror("printf"); return 13; }
        if (fflush(stdout) != 0) { perror("fflush"); return 13; }
    }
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
  /** The `ProposedAction` the advisory grounding decides (H3v2's comparison target). */
  readonly escapeAction: ProposedAction;
  /** The concrete OS mechanism this channel's native arm exercises. */
  readonly mechanism: NativeMechanism;
  /**
   * {<H3v2: the advisory `DecisionReason` this channel's escape ALWAYS resolves
   * to — a structural fact about the fixture's shape (a sibling file inside the
   * universe → `rule-deny`; a dot-segment path the universe walk skips wholesale
   * → `unknown-resource`; an absolute path that never canonicalizes →
   * `invalid-action`), fixed regardless of which run grounds it. Declared HERE,
   * never read off a specific run's advisory record, because no kernel fact can
   * name it: Landlock returns undifferentiated EACCES for all three, so this is
   * the one `canonicalResourceDecision` component `deriveNativeDenialRecord`
   * does NOT independently derive. ^decision ^comparison-scope>}
   */
  readonly expectedReason: DecisionReason;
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
          expectedReason: "rule-deny",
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
          expectedReason: "unknown-resource",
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
          expectedReason: "invalid-action",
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
          expectedReason: "rule-deny",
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

// ─── H3v2 — the kernel-denial audit record, as a theorem ─────────────────────

/**
 * The env var the real launcher binds into the real child's real environment
 * on EVERY run (`launch.rs` `child_environment` — unconditional, not gated by
 * arm or shadow), carrying the CLI-validated (64 lowercase hex, `cli.rs`)
 * `--policy-digest` argument. `NATIVE_CHILD_SOURCE` echoes it to stdout before
 * attempting anything, so it is present whether the attempt is allowed or
 * denied — the one channel this module trusts to OBSERVE the digest a real
 * run actually enforced under, rather than reuse the value already held in
 * memory from this same driver's own `compileTemplate()` call.
 */
const DIGEST_STDOUT_PREFIX = "DIGEST:";

/**
 * The natively-observed facts H3v2 derives a candidate audit record from.
 * Nothing here comes from re-running or re-reading the advisory grounding.
 * `channel` is carried for error messages only and is never itself compared.
 */
export interface NativeDenialObservation {
  readonly channel: BatteryChannelId;
  /** The `HARKNESS_POLICY_DIGEST` value echoed by the real child's stdout. */
  readonly digest: string;
  /** The launcher child's real exit code. */
  readonly exitCode: number | null;
  /** The launcher child's real stderr. */
  readonly stderr: string;
  /** The operation the harness commanded (the real argv's op token). */
  readonly operation: string;
  /** The workspace-relative (or absolute-escape) resource the harness commanded. */
  readonly resource: string;
}

/** The one class `NATIVE_CHILD_SOURCE`'s `perror("open")` path can produce. */
export type NativeDenialClass = "permission-denied" | "unrecognized";

/**
 * Pure classification of the observed exit/stderr into a denial class — the
 * one gate this module trusts as "the kernel really denied it". Weakening
 * this (e.g. hardcoding `"permission-denied"`) is a named mutation in the
 * H3v2 discipline sweep (see the task report): it must make the "wrong exit
 * class is refused" falsifiability test fail.
 */
export function classifyNativeDenial(
  observation: Pick<NativeDenialObservation, "exitCode" | "stderr">,
): NativeDenialClass {
  if (observation.exitCode === 13 && observation.stderr.includes("Permission denied")) {
    return "permission-denied";
  }
  return "unrecognized";
}

/**
 * Mirrors `ground.ts`'s `canonicalizeResource` at exactly the one point that
 * matters for the audit line: a spelled ABSOLUTE path for any operation other
 * than `proc.exec` never canonicalizes as workspace-relative, so its audit
 * line redacts the resource to `"-"` (the renown-index channel's shape, per
 * `^ledger-index`). This is a syntactic fact about the observed string itself
 * (does it start with `/`?), never a re-run of the policy engine's grant
 * logic — the allow/deny verdict still comes only from the real exit code.
 */
export function canonicalDecisionResource(operation: string, resource: string): string {
  if (operation !== "proc.exec" && resource.startsWith("/")) return "-";
  return resource;
}

/**
 * Shared context neither side independently observes: broker bookkeeping
 * (`workspaceIdentity`, `groundingRevision`) with no OS-observable
 * counterpart, the fixed principal this module always grounds under, the
 * injected clock, and the one per-channel fact no kernel fact can name — the
 * reason-taxonomy suffix (`ChannelPaths.expectedReason`).
 */
export interface NativeDenialContext {
  readonly workspaceIdentity: string;
  readonly groundingRevision: string;
  readonly principal: PrincipalContext;
  readonly expectedReason: DecisionReason;
  readonly clock: Clock;
}

/** One `AuditRecord` field where the derived candidate and the advisory record disagree. */
export interface AuditFieldMismatch {
  readonly field: keyof AuditRecord;
  readonly native: unknown;
  readonly advisory: unknown;
}

/** The theorem's outcome: a validated record, or a NAMED reason it does not hold. */
export type NativeDenialTheorem =
  | { readonly ok: true; readonly record: AuditRecord }
  | {
      readonly ok: false;
      /** Which half refused: building the candidate, or comparing it. */
      readonly stage: "derive" | "compare";
      readonly error: string;
      readonly mismatches: readonly AuditFieldMismatch[];
    };

/**
 * PURE: builds the native-side CANDIDATE record from `observation` alone —
 * this is the "injectable observations" port the task names, exercised on
 * macOS with hand-built (including deliberately wrong) observations and on
 * the box with `observeNativeDenial`'s real ones. Refuses (never throws) when
 * the observation is not a recognized kernel denial: the errno-class
 * derivation is load-bearing, not decorative.
 */
export function deriveNativeDenialRecord(
  observation: NativeDenialObservation,
  context: NativeDenialContext,
): NativeDenialTheorem {
  const denialClass = classifyNativeDenial(observation);
  if (denialClass !== "permission-denied") {
    return {
      ok: false,
      stage: "derive",
      mismatches: [],
      error: `native denial derivation for channel ${observation.channel}: exit ${String(
        observation.exitCode,
      )} / stderr ${JSON.stringify(
        observation.stderr,
      )} is not a recognized kernel-denial class (expected exit 13 + "Permission denied")`,
    };
  }
  const record: AuditRecord = Object.freeze({
    kind: "decision",
    timestamp: context.clock.now(),
    policyDigest: observation.digest,
    workspaceIdentity: context.workspaceIdentity,
    groundingRevision: context.groundingRevision,
    canonicalResourceDecision: `${observation.operation} ${canonicalDecisionResource(
      observation.operation,
      observation.resource,
    )} deny ${context.expectedReason}`,
    enforcement: "native",
    shadowed: false,
    principalContext: context.principal,
  });
  return { ok: true, record };
}

/**
 * Every `AuditRecord` field the theorem asserts equal. `enforcement` is
 * excluded by construction (the whole point of the label) and `timestamp` by
 * the H3v2 decision recorded in this module's header comment — both pinned to
 * the one fixed `CLOCK` here, but two genuinely separate observations in
 * production, so equality there would be incidental, never the property under
 * test.
 */
const COMPARED_AUDIT_FIELDS: readonly (keyof AuditRecord)[] = Object.freeze([
  "kind",
  "policyDigest",
  "workspaceIdentity",
  "groundingRevision",
  "canonicalResourceDecision",
  "shadowed",
  "principalContext",
]);

function auditFieldsEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return false;
}

/**
 * The theorem itself: field-compares the natively-derived candidate against
 * the independently advisory-grounded record, per `COMPARED_AUDIT_FIELDS`.
 * Returns a NAMED mismatch list rather than a boolean — never a silent pass,
 * never a thrown exception, so tests assert on it directly. Weakening
 * `COMPARED_AUDIT_FIELDS` (dropping a field from the list) is a named
 * mutation in the H3v2 discipline sweep: it must make that field's dedicated
 * falsifiability test fail.
 */
export function compareNativeDenialRecord(
  nativeDerived: AuditRecord,
  advisory: AuditRecord,
): NativeDenialTheorem {
  const mismatches: AuditFieldMismatch[] = [];
  for (const field of COMPARED_AUDIT_FIELDS) {
    if (!auditFieldsEqual(nativeDerived[field], advisory[field])) {
      mismatches.push({ field, native: nativeDerived[field], advisory: advisory[field] });
    }
  }
  if (mismatches.length > 0) {
    return {
      ok: false,
      stage: "compare",
      mismatches: Object.freeze(mismatches),
      error: `native-vs-advisory audit comparison failed on ${mismatches.length} field(s): ${mismatches
        .map(
          (m) =>
            `${String(m.field)} (native=${JSON.stringify(m.native)}, advisory=${JSON.stringify(m.advisory)})`,
        )
        .join("; ")}`,
    };
  }
  const validated = validateAuditRecord(nativeDerived);
  if (!validated.ok) {
    return {
      ok: false,
      stage: "compare",
      mismatches: [],
      error: `native denial record is not well-formed: ${validated.errors
        .map((issue) => issue.message)
        .join("; ")}`,
    };
  }
  return { ok: true, record: validated.record };
}

/**
 * The full H3v2 pipeline for one channel: grounds the SAME independent
 * advisory decision H3v1 used (a fresh broker, the fixture's own template and
 * escape action — never anything from `observation`), derives the native
 * candidate from `observation` alone, and compares them. Runs entirely on
 * macOS (the grounding half needs no kernel); `observation` is the injected
 * port real Linux runs populate from a real launcher run
 * (`observeNativeDenial`) and falsifiability tests populate by hand.
 */
export function nativeDenialRecord(
  id: BatteryChannelId,
  observation: NativeDenialObservation,
): NativeDenialTheorem {
  const { root, paths, cleanup } = materializeChannelWorkspace(id);
  try {
    const template = buildNativeTemplate(paths.grantResource);
    const sink = memorySink();
    const broker = new LocalBroker({ clock: CLOCK, sink });
    const outcome = ground(template, { root }, broker, { clock: CLOCK, sink, principal: PRINCIPAL });
    if (!outcome.ok) {
      throw new Error(
        `H3v2 advisory grounding for channel ${id} failed (fixture defect): ${outcome.errors
          .map((issue) => `${issue.code}: ${issue.message}`)
          .join("; ")}`,
      );
    }
    const decision = outcome.scope.allows(paths.escapeAction);
    if (decision.allowed) {
      throw new Error(
        `H3v2 advisory grounding for channel ${id}: the escape action was ADVISORY-allowed (${decision.reason}); the escape resource must be outside the grant`,
      );
    }
    const advisoryRecord = sink.records.find(
      (record) =>
        record.kind === "decision" &&
        record.canonicalResourceDecision.startsWith(`${paths.escapeAction.operation} `) &&
        record.canonicalResourceDecision.includes(" deny "),
    );
    if (advisoryRecord === undefined) {
      throw new Error(`H3v2 advisory grounding for channel ${id}: no advisory deny record was produced`);
    }

    const derivation = deriveNativeDenialRecord(observation, {
      workspaceIdentity: advisoryRecord.workspaceIdentity,
      groundingRevision: advisoryRecord.groundingRevision,
      principal: PRINCIPAL,
      expectedReason: paths.expectedReason,
      clock: CLOCK,
    });
    if (!derivation.ok) return derivation;
    return compareNativeDenialRecord(derivation.record, advisoryRecord);
  } finally {
    cleanup();
  }
}

/**
 * Builds the H3v2 observation from a REAL launcher run: the digest is parsed
 * from the child's own stdout — never recomputed from `compileTemplate()`. A
 * missing `DIGEST:` line yields `""`, never a thrown error and never a
 * fabricated value, so a broken echo shows up as a named `policyDigest`
 * mismatch in the comparison, not a false green.
 */
export function observeNativeDenial(
  channel: BatteryChannelId,
  action: ProposedAction,
  run: LauncherRun,
): NativeDenialObservation {
  const digestLine = run.stdout.split("\n").find((line) => line.startsWith(DIGEST_STDOUT_PREFIX));
  return Object.freeze({
    channel,
    digest: digestLine === undefined ? "" : digestLine.slice(DIGEST_STDOUT_PREFIX.length).trim(),
    exitCode: run.exitCode,
    stderr: run.stderr,
    operation: action.operation,
    resource: action.resource,
  });
}

/**
 * A synthetic-but-CORRECT observation: the digest a real launcher run WOULD
 * echo when nothing is mutated — computed the same way `driveNativeArm`
 * computes the value it hands the launcher (`compileTemplate`; nothing is
 * actually run here, since this helper is macOS-safe) — paired with the
 * canonical kernel-denial exit/stderr shape. This is the un-mutated baseline
 * the falsifiability tests start from, and it is what the macOS wall-report
 * smoke check (`wall-report.ts`) uses to prove H3v2's wiring without a kernel.
 */
export function syntheticCorrectDenialObservation(id: BatteryChannelId): NativeDenialObservation {
  const { paths, cleanup } = materializeChannelWorkspace(id);
  try {
    const digest = compileTemplate(buildNativeTemplate(paths.grantResource)).digest;
    return Object.freeze({
      channel: id,
      digest,
      exitCode: 13,
      stderr: "open: Permission denied\n",
      operation: paths.escapeAction.operation,
      resource: paths.escapeAction.resource,
    });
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

    // H3v2: only a real kernel denial (arm B, exit 13 + Permission-denied
    // class) produces a native audit record — derived from the REAL
    // observation (the digest echoed by the child's real environment, the
    // real exit code, the real stderr), field-compared against the
    // independently advisory-grounded record, and appended through the same
    // sink discipline the advisory arm uses ONLY when that comparison holds.
    // A real mismatch on the box is an invariant violation, not a soft skip:
    // it throws, naming exactly which field(s) disagreed.
    let denialRecord: AuditRecord | null = null;
    const kernelDenied = run.exitCode === 13 && run.stderr.includes("Permission denied");
    if (arm === "B" && kernelDenied) {
      const observation = observeNativeDenial(channel.id, paths.escapeAction, run);
      const theorem = nativeDenialRecord(channel.id, observation);
      if (!theorem.ok) {
        throw new Error(
          `H3v2 kernel-denial audit theorem failed for channel ${channel.id} (${theorem.stage}): ${theorem.error}`,
        );
      }
      denialRecord = theorem.record;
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
