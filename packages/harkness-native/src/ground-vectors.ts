/**
 * {<Regenerate with `bun packages/harkness-native/src/ground-vectors.ts` from
 * the repository root. The live TypeScript compiler and broker enumeration
 * produce the frozen reconciliation bytes; Rust only consumes them. ^contract
 * ^regeneration>}
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  andScope,
  compileTemplate,
  neutralScope,
  orScope,
  scope,
} from "../../harkness-core/src/index.ts";
import type { Rule, ScopeTemplate } from "../../harkness-core/src/index.ts";
import { LocalBroker, planFromUniverse } from "../../harkness-run/src/index.ts";

interface SkeletonFile {
  readonly path: string;
  readonly contents: string;
}

interface SkeletonLink {
  readonly path: string;
  readonly target: string;
}

interface Skeleton {
  readonly directories: readonly string[];
  readonly files: readonly SkeletonFile[];
  readonly symlinks: readonly SkeletonLink[];
}

interface TemplateAtom {
  readonly noun: string;
  readonly guidance: string;
  readonly operations: readonly string[];
  readonly resources: Rule;
}

interface TemplateDescriptor {
  readonly atoms: readonly TemplateAtom[];
  readonly andNeutral: boolean;
  readonly expect: { readonly representable: boolean };
}

interface Templates {
  readonly templates: Readonly<Record<string, TemplateDescriptor>>;
}

const repo = new URL("../../../", import.meta.url);
const templatesPath = fileURLToPath(
  new URL("conformance/fixtures/harkness/templates.json", repo),
);
const skeletonPath = fileURLToPath(
  new URL("conformance/fixtures/harkness/workspace-skeleton.json", repo),
);
const outputDir = fileURLToPath(new URL("packages/harkness-native/vectors/ground/", repo));

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function buildTemplate(descriptor: TemplateDescriptor): ScopeTemplate {
  const atoms = descriptor.atoms.map((atom) =>
    scope({
      noun: atom.noun,
      guidance: atom.guidance,
      operations: atom.operations,
      resources: atom.resources,
    }),
  );
  const first = atoms[0];
  if (first === undefined) throw new Error("template descriptor has no atoms");
  const folded = atoms.slice(1).reduce((left, right) => orScope(left, right), first);
  return descriptor.andNeutral ? andScope(folded, neutralScope) : folded;
}

function materialize(skeleton: Skeleton): string {
  const root = mkdtempSync(join(tmpdir(), "harkness-ground-vectors-"));
  for (const directory of skeleton.directories) mkdirSync(join(root, directory), { recursive: true });
  for (const file of skeleton.files) {
    const target = join(root, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.contents, "utf8");
  }
  for (const link of skeleton.symlinks) symlinkSync(link.target, join(root, link.path));
  return root;
}

const fixtures = readJson<Templates>(templatesPath);
const skeleton = readJson<Skeleton>(skeletonPath);
mkdirSync(outputDir, { recursive: true });

for (const [templateName, descriptor] of Object.entries(fixtures.templates)) {
  if (!descriptor.expect.representable) continue;
  const template = buildTemplate(descriptor);
  const compiled = compileTemplate(template);
  const root = materialize(skeleton);
  try {
    const broker = new LocalBroker({
      clock: { now: () => "2026-07-27T00:00:00Z" },
      sink: { append: () => undefined },
    });
    const authenticated = broker.authenticateWorkspace({ root });
    if (!authenticated.ok) throw new Error(`workspace authentication failed for ${templateName}`);
    const enumerated = broker.enumerateUniverse(authenticated.workspace);
    if (!enumerated.ok) throw new Error(`universe enumeration failed for ${templateName}`);
    const plan = planFromUniverse(template.paper, enumerated.universe);
    const vector = {
      templateName,
      canonical: compiled.canonical,
      policyDigest: compiled.digest,
      workspaceSkeleton: "workspace-skeleton.json",
      planDigest: plan.planDigest,
    };
    writeFileSync(join(outputDir, `${templateName}.json`), `${JSON.stringify(vector, null, 2)}\n`, "utf8");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
