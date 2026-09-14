import type { AuthorizedDisk, libraryView } from "./catalog.js";
import type { DocumentProjection } from "./projection.js";
import type { PeerCard } from "./mesh-node.js";
import type { LensDefinition } from "./lens.js";
import type { MeshWillEvaluation } from "./will-view.js";
import type { chromaticView } from "@soverain/chromatic";
import type { ReadingLink } from "./links.js";
import type { PublicArtifact } from "./publication.js";
import type { AliasAuthority, AliasBinding } from "./names.js";

export interface MeshBrowserSettings { readonly home: string; readonly newTab: string; readonly view: "map" | "files"; readonly theme: "light" | "dark"; readonly excludedDisks: readonly string[]; }
export interface MeshResourceSummary { readonly id: string; readonly kind: "documents" | "collections" | "lenses" | "hues" | "scopes" | "will"; readonly title: string; readonly address: string; }
export interface MeshGrantSummary { readonly digest: string; readonly issuer: string; readonly recipient: string; readonly mode: string; readonly expiresAt: string; readonly resource: string; readonly revoked: boolean; readonly pendingRevocations: number; }
export interface MeshBrowserReply {
  readonly settings: MeshBrowserSettings;
  readonly house: string;
  readonly library?: ReturnType<typeof libraryView>;
  readonly disks?: readonly AuthorizedDisk[];
  readonly resource?: { readonly address: string; readonly kind: MeshResourceSummary["kind"]; readonly title: string; readonly source: string; readonly projection: DocumentProjection | null; readonly lens: LensDefinition | null; readonly will: readonly MeshWillEvaluation[]; readonly scope: string; readonly presentation: ReturnType<typeof chromaticView>; readonly links: readonly ReadingLink[] };
  readonly resources?: readonly MeshResourceSummary[];
  readonly peers?: readonly PeerCard[];
  readonly grants?: readonly MeshGrantSummary[];
  readonly exported?: string;
  readonly scan?: { readonly running: boolean; readonly found: number; readonly error: string | null };
  readonly willStore?: string | null;
  readonly willEvaluations?: readonly MeshWillEvaluation[];
  readonly preview?: { readonly id: string; readonly source: string; readonly edition: string; readonly expiresAt: string };
  readonly publications?: readonly { readonly id: string; readonly title: string; readonly edition: string; readonly address: string | null }[];
  readonly publication?: PublicArtifact;
  readonly publicOrigin?: string | null;
  readonly aliases?: readonly AliasBinding[];
  readonly aliasAuthorities?: readonly AliasAuthority[];
  readonly remoteHouse?: string;
  readonly relay?: { readonly origin: string; readonly error: string | null } | null;
  readonly diagnostics?: readonly string[];
  readonly ordering?: string;
}
export type MeshBrowserRequest =
  | { readonly method: "library"; readonly query?: string; readonly tags?: readonly string[]; readonly offset?: number; readonly folder?: string; readonly lens?: string; readonly address?: string }
  | { readonly method: "scan" }
  | { readonly method: "cancel-scan" }
  | { readonly method: "resolve"; readonly address: string; readonly query?: string; readonly tags?: readonly string[]; readonly offset?: number; readonly folder?: string }
  | { readonly method: "validate-address"; readonly address: string }
  | { readonly method: "settings"; readonly settings?: Partial<MeshBrowserSettings> }
  | { readonly method: "resources"; readonly kind: MeshResourceSummary["kind"] }
  | { readonly method: "save-resource"; readonly kind: "lenses" | "hues" | "collections" | "scopes"; readonly id: string; readonly source: string }
  | { readonly method: "save-lens"; readonly definition: Omit<LensDefinition, "schema" | "revision"> }
  | { readonly method: "mesh" }
  | { readonly method: "accept-peer"; readonly invitation: string }
  | { readonly method: "invitation"; readonly endpoint: string }
  | { readonly method: "entrust"; readonly address: string; readonly preview: string; readonly recipient: string; readonly mode: "hosted" | "owner-query"; readonly expiresAt: string; readonly deniedTags: readonly string[]; readonly remainingDepth: number; readonly allowPublication?: boolean }
  | { readonly method: "accept-grant"; readonly grant: string }
  | { readonly method: "revoke"; readonly digest: string }
  | { readonly method: "recovery"; readonly password: string }
  | { readonly method: "connect-will-store"; readonly path: string }
  | { readonly method: "import-will"; readonly address: string; readonly evaluatorHouse: string; readonly tide: string }
  | { readonly method: "preview-disclosure"; readonly address: string; readonly deniedTags: readonly string[] }
  | { readonly method: "publications"; readonly origin?: string }
  | { readonly method: "prepare-publication"; readonly preview: string; readonly title: string; readonly lenses: readonly string[]; readonly includeWill: boolean }
  | { readonly method: "publish"; readonly id: string }
  | { readonly method: "withdraw"; readonly id: string }
  | { readonly method: "aliases" }
  | { readonly method: "pin-alias-authority"; readonly authority: AliasAuthority }
  | { readonly method: "accept-alias"; readonly envelope: string }
  | { readonly method: "revoke-alias"; readonly alias: string }
  | { readonly method: "connect-relay"; readonly origin: string; readonly signingKey: string }
  | { readonly method: "disconnect-relay" }
  | { readonly method: "rotate-transport-key"; readonly endpoint: string };

export const DEFAULT_MESH_SETTINGS: MeshBrowserSettings = Object.freeze({ home: "trust://local/library", newTab: "trust://local/library", view: "map", theme: "light", excludedDisks: [] });
