import { readdirSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";

import { existingFileWithin } from "./path-policy.js";
import { DarksightRequestError } from "./protocol.js";
import { loadPublicPackage } from "./public-package.js";

// `md`/`mdx` are authorable here because the workbench prohibition is about
// who owns RENOWN semantics, not about writing: `writable` below excludes only
// "rn". Markdown has no Renown semantics to fork, so it needs no ceremony.
export type CorpusDocumentKind = "rn" | "rnd" | "legacy-rnd" | "md" | "mdx";
export type CorpusDocumentRole = "research" | "entity-card" | "proposition-card";

export interface CorpusDocument {
  readonly path: string;
  readonly kind: CorpusDocumentKind;
  readonly role: CorpusDocumentRole;
  readonly title: string;
  readonly writable: boolean;
}

export interface CorpusIssue {
  readonly code: string;
  readonly severity: "warning" | "error";
  readonly message: string;
  readonly path?: string;
}

export interface RegistrySummary {
  readonly status: "ready" | "invalid" | "unavailable";
  readonly digest: string | null;
  readonly entities: number;
  readonly propositions: number;
  readonly tags: number;
  readonly dimensions: number;
}

export interface CorpusEntryPoint {
  readonly path: string;
  readonly label: string;
  readonly kind: CorpusDocumentRole;
}

export interface CorpusSnapshot {
  readonly corpusRoot: string;
  readonly documents: readonly CorpusDocument[];
  readonly registry: RegistrySummary;
  readonly counts: {
    readonly rn: number;
    readonly rnd: number;
    readonly entities: number;
    readonly propositions: number;
    readonly issues: number;
  };
  readonly entryPoints: readonly CorpusEntryPoint[];
  readonly issues: readonly CorpusIssue[];
  readonly authoring: {
    readonly rn: "available" | "untrusted" | "workbench-required";
    readonly rnd: "available" | "untrusted";
  };
}

interface RegistryDeclaration {
  readonly handle: string;
  readonly card: string | null;
}

interface RegistryEnvironmentLike {
  readonly digest: string;
  readonly entities: ReadonlyMap<string, RegistryDeclaration>;
  readonly propositions: ReadonlyMap<string, RegistryDeclaration>;
  readonly tags: ReadonlyMap<string, unknown>;
  readonly dimensions: ReadonlyMap<string, unknown>;
}

type EnvironmentOutcome =
  | { readonly ok: true; readonly environment: RegistryEnvironmentLike }
  | { readonly ok: false; readonly errors: readonly { readonly code: string; readonly path: string; readonly message: string }[] };

interface IndexModule {
  loadRegistryEnvironment(root: string, env: Readonly<Record<string, string | undefined>>): EnvironmentOutcome;
}

interface WalkedDocument {
  readonly path: string;
  readonly kind: CorpusDocumentKind;
}

const SKIPPED_DIRECTORIES = new Set([".git", "node_modules", "dist", "target"]);

function slashPath(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function filesystemReason(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

function walkCorpus(root: string): { readonly documents: readonly WalkedDocument[]; readonly issues: readonly CorpusIssue[] } {
  const documents: WalkedDocument[] = [];
  const issues: CorpusIssue[] = [];
  const visit = (directory: string): void => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      throw new DarksightRequestError(-32001, "Corpus directory cannot be read", {
        path: directory,
        ...(filesystemReason(error) === undefined ? {} : { reason: filesystemReason(error) }),
      });
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const child = join(directory, entry.name);
      const path = slashPath(root, child);
      if (entry.isSymbolicLink()) {
        issues.push({ code: "symbolic-path-skipped", severity: "warning", message: "Symbolic paths are not inventoried.", path });
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name.endsWith(".rnd")) documents.push({ path, kind: "legacy-rnd" });
        else if (!SKIPPED_DIRECTORIES.has(entry.name)) visit(child);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = extname(entry.name);
      if (extension === ".rn") documents.push({ path, kind: "rn" });
      else if (extension === ".rnd") documents.push({ path, kind: "rnd" });
      else if (extension === ".md") documents.push({ path, kind: "md" });
      else if (extension === ".mdx") documents.push({ path, kind: "mdx" });
    }
  };
  visit(root);
  return {
    documents: documents.sort((left, right) => left.path.localeCompare(right.path)),
    issues: issues.sort((left, right) => (left.path ?? "").localeCompare(right.path ?? "")),
  };
}

function defaultTitle(path: string, kind: CorpusDocumentKind): string {
  return basename(path, kind === "legacy-rnd" ? ".rnd" : `.${kind}`);
}

function registryFailure(errors: readonly { readonly code: string; readonly path: string; readonly message: string }[]): readonly CorpusIssue[] {
  return errors.map((error) => ({
    code: error.code,
    severity: "error" as const,
    message: error.message,
    ...(error.path.length === 0 ? {} : { path: error.path }),
  }));
}

function declaredCards(root: string, declarations: Iterable<RegistryDeclaration>, role: Exclude<CorpusDocumentRole, "research">, issues: CorpusIssue[]): Map<string, { readonly role: Exclude<CorpusDocumentRole, "research">; readonly title: string }> {
  const cards = new Map<string, { readonly role: Exclude<CorpusDocumentRole, "research">; readonly title: string }>();
  for (const declaration of declarations) {
    if (declaration.card === null) continue;
    try {
      const absolute = existingFileWithin(root, declaration.card);
      cards.set(slashPath(root, absolute), { role, title: declaration.handle });
    } catch (error) {
      issues.push({
        code: "registry-card-unavailable",
        severity: "error",
        message: error instanceof Error ? error.message : "Registry card is unavailable.",
        path: declaration.card,
      });
    }
  }
  return cards;
}

export async function inventoryCorpus(root: string, trusted: boolean): Promise<CorpusSnapshot> {
  const walked = walkCorpus(root);
  const issues = [...walked.issues];
  let registry: RegistrySummary = { status: "unavailable", digest: null, entities: 0, propositions: 0, tags: 0, dimensions: 0 };
  let cards = new Map<string, { readonly role: Exclude<CorpusDocumentRole, "research">; readonly title: string }>();
  try {
    const index = await loadPublicPackage<IndexModule>("@soverain/renown-index");
    const loaded = index.loadRegistryEnvironment(root, process.env);
    if (!loaded.ok) {
      issues.push(...registryFailure(loaded.errors));
      registry = { ...registry, status: "invalid" };
    } else {
      const entityCards = declaredCards(root, loaded.environment.entities.values(), "entity-card", issues);
      const propositionCards = declaredCards(root, loaded.environment.propositions.values(), "proposition-card", issues);
      cards = new Map([...entityCards, ...propositionCards]);
      registry = {
        status: "ready",
        digest: loaded.environment.digest,
        entities: loaded.environment.entities.size,
        propositions: loaded.environment.propositions.size,
        tags: loaded.environment.tags.size,
        dimensions: loaded.environment.dimensions.size,
      };
    }
  } catch (error) {
    issues.push({
      code: "registry-runtime-unavailable",
      severity: "error",
      message: `The public Renown registry runtime could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  const documents = walked.documents.map((document): CorpusDocument => {
    const card = cards.get(document.path);
    return {
      ...document,
      role: card?.role ?? "research",
      title: card?.title ?? defaultTitle(document.path, document.kind),
      writable: trusted && document.kind !== "rn",
    };
  });
  const entryPoints = documents
    .filter((document) => document.role === "research")
    .slice(0, 8)
    .map((document): CorpusEntryPoint => ({ path: document.path, label: document.title, kind: document.role }));
  return {
    corpusRoot: root,
    documents,
    registry,
    counts: {
      rn: documents.filter((document) => document.kind === "rn").length,
      rnd: documents.filter((document) => document.kind !== "rn").length,
      entities: registry.entities,
      propositions: registry.propositions,
      issues: issues.length,
    },
    entryPoints,
    issues,
    authoring: { rn: "workbench-required", rnd: trusted ? "available" : "untrusted" },
  };
}
