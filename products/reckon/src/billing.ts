/**
 * `@soverain/reckon` — which purse an agent run may spend from.
 *
 * {<reckon runs the Gemini and Codex CLIs, and both of them will bill an API
 * key if one is in the environment and a SUBSCRIPTION if one is not. That is a
 * silent fork: the same command, the same output, two different accounts, and
 * nothing on screen says which one paid. This module exists so the fork is not
 * silent and not reachable — the answer is a literal in source, and every
 * child process is launched through a scrub that makes the other path
 * unavailable rather than merely unchosen. ^decision ^one-purse-and-say-so>}
 */

/**
 * The ONLY billing path reckon may use. **Change this by hand, or not at all.**
 *
 * {<This is a `const` in a source file and deliberately NOT an environment
 * variable, a CLI flag, a config file, or anything reckon itself can write.
 * Every one of those can be set by a process, which means every one of them
 * can be set by an agent — and the whole point is that spending real API
 * credit is a decision a person makes in a diff that another person can read.
 * Flipping it turns `billing.test.ts` red on purpose: the test is not checking
 * that the constant is correct, it is making the flip IMPOSSIBLE TO DO
 * QUIETLY. ^invariant ^human-flips-this-or-nobody-does>}
 */
export const BILLING: "subscription" = "subscription";

/** Where a human goes to change it, quoted in every refusal. */
export const BILLING_SITE = "products/reckon/src/billing.ts";

/**
 * {<Names, not values — this list never reads a secret, it only refuses to pass
 * one on. It is a DENYLIST rather than an allowlist of what to keep, because an
 * allowlist would have to know every variable the CLIs need to find a browser,
 * a keychain, a proxy or a home directory, and getting that wrong breaks the
 * subscription path we are trying to protect. Getting a denylist wrong costs a
 * variable that should have been stripped, which is why it is broad and
 * pattern-based rather than an exact set. ^decision ^denylist-not-allowlist>}
 */
export const FORBIDDEN_ENV: readonly string[] = [
  // OpenAI / Codex
  "OPENAI_API_KEY",
  "OPENAI_API_BASE",
  "OPENAI_BASE_URL",
  "OPENAI_ORGANIZATION",
  "OPENAI_ORG_ID",
  "OPENAI_PROJECT",
  "CODEX_API_KEY",
  // Google / Gemini, including the Vertex path, which bills a cloud project
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GCLOUD_PROJECT",
  // Anything else that might route a CLI at a paid endpoint
  "ANTHROPIC_API_KEY",
  "AZURE_OPENAI_API_KEY",
  "AZURE_OPENAI_ENDPOINT",
];

/**
 * {<A pattern sweep on top of the named list, because a variable reckon has
 * never heard of can still carry a key — `FOO_API_KEY` for some provider added
 * next month. Anything whose NAME looks like a credential is stripped. A
 * subscription login lives in the CLI's own config directory, not in the
 * environment, so stripping credential-shaped variables cannot break it.
 * ^invariant ^strip-anything-key-shaped>}
 */
const KEY_SHAPED = /(^|_)(API_KEY|APIKEY|SECRET|CREDENTIALS|ACCESS_TOKEN|AUTH_TOKEN)(_|$)/i;

export function isForbiddenEnvName(name: string): boolean {
  return FORBIDDEN_ENV.includes(name) || KEY_SHAPED.test(name);
}

/**
 * The environment a runner's child process gets: the parent's, minus every
 * credential-shaped name. Never mutates the parent.
 */
export function subscriptionEnv(
  parent: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const child: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value === undefined) continue;
    if (isForbiddenEnvName(name)) continue;
    child[name] = value;
  }
  return child;
}

/** What was stripped, by name, so a run can record what it refused to pass on. */
export function strippedNames(
  parent: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  return Object.keys(parent).filter(isForbiddenEnvName).sort();
}

export class BillingRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BillingRefusal";
  }
}

/**
 * The gate every runner passes through immediately before it spawns.
 *
 * {<Two checks, and the second is the one that matters. The first re-reads the
 * constant, which catches a flip that skipped the test. The second inspects the
 * env that is ABOUT TO BE HANDED to the child and refuses if a credential
 * survived the scrub — because `subscriptionEnv` and the spawn call are two
 * different lines of code, and the failure mode this whole module exists to
 * prevent is exactly the one where somebody adds a third line between them.
 * The check is on the outgoing value, not on the intention. ^invariant ^check-what-you-are-about-to-hand-over>}
 */
export function assertSubscriptionOnly(childEnv: Readonly<Record<string, string>>): void {
  if (BILLING !== "subscription") {
    throw new BillingRefusal(
      `reckon is pinned to subscription billing; ${BILLING_SITE} says "${String(BILLING)}"`,
    );
  }
  const leaked = Object.keys(childEnv).filter(isForbiddenEnvName).sort();
  if (leaked.length > 0) {
    throw new BillingRefusal(
      `refusing to launch an agent with credential variables in its environment ` +
        `(${leaked.join(", ")}) — reckon spends a subscription, never API credit. ` +
        `See ${BILLING_SITE}.`,
    );
  }
}

/**
 * {<Flags are denied by NAME as well, because the environment is only half the
 * fork: `gemini --key …` or a `--config api_key=…` reaches the same paid
 * endpoint with a clean env. A runner assembles its argv from this module's
 * blessing rather than freehand. ^invariant ^the-argv-is-guarded-too>}
 */
const KEY_FLAG = /^--?(api[-_]?key|key|openai[-_]?api[-_]?key|auth[-_]?token)(=|$)/i;

export function assertNoCredentialFlags(argv: readonly string[]): void {
  const offending = argv.filter(
    (arg) => KEY_FLAG.test(arg) || /(^|[=\s])(sk-|AIza)[A-Za-z0-9_-]{8,}/.test(arg),
  );
  if (offending.length > 0) {
    throw new BillingRefusal(
      `refusing an agent command line that carries a credential: ${offending.join(" ")}. ` +
        `reckon spends a subscription, never API credit. See ${BILLING_SITE}.`,
    );
  }
}
