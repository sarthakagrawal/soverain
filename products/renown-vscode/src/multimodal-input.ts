import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import type * as vscode from "vscode";

import {
  MultimodalArchive,
  archiveKeyFromSecret,
  newArchiveKey,
  type ArchiveEvent,
  type CapturedSignEvent,
  type RecordingSession,
} from "./multimodal-archive.js";
import {
  LandmarkSignModelProvider,
  SIGNREP_CHECKPOINT_SHA256,
  SIGNREP_CHECKPOINT_URL,
  SIGNREP_COMMIT,
  SIGNREP_LICENSE_URL,
  SIGNREP_MODEL_ID,
  SignRepModelProvider,
  rankEmbedding,
  requiresTopFive,
  sha256File,
  validSignRepInstall,
  type ModelManifest,
  type LabelProvenance,
  type RagPrototype,
  type RankedRagCandidate,
  type SignModelProvider,
  type SignSample,
} from "./multimodal-model.js";
import { calibratePersonalHead, evaluateHead, headPrototypes, maximumRecallLoss, splitExamplesBySession, trainCentroidHead, type PersonalHead, type PersonalTrainingExample } from "./personal-training.js";

const PROFILE_STORAGE_KEY = "renown.multimodal.profiles.v2";
const DIGIT_STORAGE_KEY = "renown.multimodal.digits.v1";
const ARCHIVE_ROOT_KEY = "renown.multimodal.archive-root.v1";
const ARCHIVE_SECRET_KEY = "renown.multimodal.archive-key.v1";
const THEME_LEASE_KEY = "renown.multimodal.theme-lease.v1";
const MODEL_LICENSE_KEY = "renown.multimodal.signrep-license.v1";
const ACTIVE_PERSONAL_HEAD_KEY = "renown.multimodal.active-personal-head.v1";
const HELPER_BUILD_VERSION = "3";
const SUPPORTED_PROSE_LANGUAGES = new Set(["renown", "markdown", "plaintext"]);
const SAFE_RAG_TOKEN = /^[A-Za-z]+(?:[-_](?:[A-Za-z]+|[0-9]+))*$/;
const PURPLE_COLORS: Readonly<Record<string, string>> = {
  "activityBar.background": "#3e175c",
  "activityBar.foreground": "#ffffff",
  "editor.background": "#21102d",
  "editor.foreground": "#f7efff",
  "editorGroupHeader.tabsBackground": "#321346",
  "panel.background": "#291038",
  "sideBar.background": "#2c103e",
  "statusBar.background": "#641f91",
  "statusBar.foreground": "#ffffff",
  "titleBar.activeBackground": "#4a176a",
  "titleBar.activeForeground": "#ffffff",
};

export type MultimodalEditKind = "open-sequence" | "close-sequence" | "insert-rag";

export interface MultimodalEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly cursor: number;
  readonly kind: MultimodalEditKind;
}

export interface TeachingTake {
  readonly eventId: string;
  readonly rag: string;
  readonly take: number;
  readonly accepted: boolean;
  readonly verification: boolean;
  readonly quality: number;
  readonly media?: string;
}

export interface PendingChoice {
  readonly eventId: string;
  readonly documentUri: string;
  anchorOffset: number;
  readonly candidates: readonly RankedRagCandidate[];
  readonly embedding: readonly number[];
  readonly modelId: string;
  readonly quality: number;
}

export type MultimodalPhase = "stopped" | "starting" | "recording" | "teaching-waiting" | "teaching-recording" | "recognizing" | "awaiting-number" | "recovering";

export interface MultimodalViewState {
  readonly active: boolean;
  readonly phase: MultimodalPhase;
  readonly message: string;
  readonly target?: string;
  readonly previewDataUrl?: string;
  readonly teaching?: { readonly label: string; readonly accepted: number; readonly required: number; readonly maximum: number };
  readonly candidates?: readonly RankedRagCandidate[];
  readonly modelId: string;
  readonly modelInstalled: boolean;
  readonly archiveRoot?: string;
}

interface NativeSpeechEvent { readonly type: "speech"; readonly segment: number; readonly text: string; readonly final: boolean }
interface NativeSnapEvent { readonly type: "snap"; readonly eventId: string }
interface NativeSignStartEvent { readonly type: "sign-start"; readonly eventId: string }
interface NativePreviewEvent { readonly type: "preview"; readonly jpegBase64: string }
interface NativeMediaEvent { readonly type: "media"; readonly kind: "session-chunk"; readonly mediaPath: string }
interface NativeSignSegmentEvent {
  readonly type: "sign-segment";
  readonly eventId: string;
  readonly kind: "sign" | "snap" | "teaching";
  readonly mediaPath: string;
  readonly features: readonly (readonly number[])[];
  readonly quality: number;
  readonly rag?: string;
  readonly take?: number;
}
interface NativeTeachingStateEvent {
  readonly type: "teaching-state";
  readonly state: "waiting" | "recording";
  readonly rag: string;
  readonly take: number;
  readonly message: string;
}
interface NativeStatusEvent { readonly type: "ready" | "status" | "error" | "session-started" | "session-stopped"; readonly message?: string; readonly sessionId?: string }
type NativeEvent = NativeSpeechEvent | NativeSnapEvent | NativeSignStartEvent | NativePreviewEvent | NativeMediaEvent | NativeSignSegmentEvent | NativeTeachingStateEvent | NativeStatusEvent;

interface SpeechDraft { readonly segment: number; startOffset: number; endOffset: number; readonly prefix: string }
interface InputTarget { readonly uri: string; readonly viewColumn: number | undefined; offset: number }
interface SignAnchor { readonly documentUri: string; offset: number }
interface StoredExample { readonly embedding: readonly number[]; readonly sessionId: string; readonly provenance: LabelProvenance; readonly occurredAt: string }
interface StoredProfile extends RagPrototype { readonly sessionIds: readonly string[]; readonly modelId: string; readonly verificationHistory: readonly boolean[]; readonly examples: readonly StoredExample[] }
interface TeachingProgress { readonly kind: "rag" | "digits"; readonly labels: readonly string[]; labelIndex: number; take: number }

export type MultimodalAction =
  | "start" | "stop" | "teach" | "forget" | "calibrate-numbers" | "install-model" | "train-model"
  | "export-archive" | "backup-archive" | "move-archive" | "purge-archive"
  | "choose-1" | "choose-2" | "choose-3" | "choose-4" | "choose-5";

export interface MultimodalHostOptions {
  readonly corpusForDocument: (document: vscode.TextDocument) => string | null;
  readonly onStateChanged?: (state: MultimodalViewState) => void;
}

export interface MultimodalInput extends vscode.Disposable {
  perform(action: MultimodalAction): Promise<void>;
  state(): MultimodalViewState;
  shutdown(): Promise<void>;
}

function vscodeApi(): typeof import("vscode") { return require("vscode") as typeof import("vscode"); }

export function sequenceDepthAt(text: string, offset: number, _languageId = "renown"): number {
  const end = Math.max(0, Math.min(offset, text.length));
  let depth = 0;
  for (let index = 0; index < end;) {
    if (text[index] === "\\" && (text.startsWith("\\{<", index) || text.startsWith("\\>}", index))) { index += 3; continue; }
    if (text.startsWith("{<", index)) { depth++; index += 2; continue; }
    if (text.startsWith(">}", index)) { depth = Math.max(0, depth - 1); index += 2; continue; }
    index++;
  }
  return depth;
}

export function sequenceEditForSnap(text: string, offset: number, languageId = "renown"): MultimodalEdit {
  const at = Math.max(0, Math.min(offset, text.length));
  const inside = sequenceDepthAt(text, at, languageId) > 0;
  const inserted = inside ? ">}" : "{<";
  return { start: at, end: at, text: inserted, cursor: at + inserted.length, kind: inside ? "close-sequence" : "open-sequence" };
}

export function ragEditForSign(text: string, offset: number, rag: string, languageId = "renown"): MultimodalEdit | null {
  const at = Math.max(0, Math.min(offset, text.length));
  if (!SAFE_RAG_TOKEN.test(rag) || sequenceDepthAt(text, at, languageId) === 0) return null;
  const prefix = at === 0 || /\s/.test(text[at - 1] ?? "") || text.slice(Math.max(0, at - 2), at) === "{<" ? "" : " ";
  const inserted = `${prefix}^${rag}`;
  return { start: at, end: at, text: inserted, cursor: at + inserted.length, kind: "insert-rag" };
}

export function speechPrefixAt(text: string, offset: number): string {
  const at = Math.max(0, Math.min(offset, text.length));
  return at === 0 || /\s/.test(text[at - 1] ?? "") || text.slice(Math.max(0, at - 2), at) === "{<" ? "" : " ";
}

export function normalizeTranscript(text: string): string { return text.replace(/\s+/g, " ").trim(); }

export function transformOffset(offset: number, changes: readonly { readonly rangeOffset: number; readonly rangeLength: number; readonly text: string }[], affinity: "before" | "after" = "after"): number {
  let next = offset;
  for (const change of [...changes].sort((left, right) => left.rangeOffset - right.rangeOffset)) {
    const start = change.rangeOffset;
    const end = start + change.rangeLength;
    if (next < start || (next === start && affinity === "before")) continue;
    if (next <= end) next = start + (affinity === "after" ? change.text.length : 0);
    else next += change.text.length - change.rangeLength;
  }
  return Math.max(0, next);
}

function validFrames(value: unknown): value is readonly (readonly number[])[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 128) return false;
  const width = Array.isArray(value[0]) ? value[0].length : 0;
  return width > 0 && width <= 256 && value.every((frame) => Array.isArray(frame) && frame.length === width && frame.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate)));
}

export function parseNativeEvent(line: string): NativeEvent | null {
  let parsed: unknown;
  try { parsed = JSON.parse(line); } catch { return null; }
  if (typeof parsed !== "object" || parsed === null || !("type" in parsed) || typeof parsed.type !== "string") return null;
  const value = parsed as Record<string, unknown>;
  if (value.type === "speech" && typeof value.segment === "number" && typeof value.text === "string" && typeof value.final === "boolean") return { type: "speech", segment: value.segment, text: value.text, final: value.final };
  if (value.type === "snap" && typeof value.eventId === "string") return { type: "snap", eventId: value.eventId };
  if (value.type === "sign-start" && typeof value.eventId === "string") return { type: "sign-start", eventId: value.eventId };
  if (value.type === "preview" && typeof value.jpegBase64 === "string") return { type: "preview", jpegBase64: value.jpegBase64 };
  if (value.type === "media" && value.kind === "session-chunk" && typeof value.mediaPath === "string") return { type: "media", kind: "session-chunk", mediaPath: value.mediaPath };
  if (value.type === "sign-segment" && typeof value.eventId === "string" && (value.kind === "sign" || value.kind === "snap" || value.kind === "teaching") && typeof value.mediaPath === "string" && validFrames(value.features) && typeof value.quality === "number") {
    return { type: "sign-segment", eventId: value.eventId, kind: value.kind, mediaPath: value.mediaPath, features: value.features, quality: value.quality, ...(typeof value.rag === "string" ? { rag: value.rag } : {}), ...(typeof value.take === "number" ? { take: value.take } : {}) };
  }
  if (value.type === "teaching-state" && (value.state === "waiting" || value.state === "recording") && typeof value.rag === "string" && typeof value.take === "number" && typeof value.message === "string") return { type: "teaching-state", state: value.state, rag: value.rag, take: value.take, message: value.message };
  if ((value.type === "ready" || value.type === "status" || value.type === "error") && typeof value.message === "string") return { type: value.type, message: value.message };
  if (value.type === "session-started" && typeof value.sessionId === "string") return { type: "session-started", sessionId: value.sessionId };
  if (value.type === "session-stopped") return { type: "session-stopped" };
  return null;
}

function sanitizeProfiles(value: unknown): StoredProfile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): StoredProfile[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.rag !== "string" || !Array.isArray(candidate.embeddings)) return [];
    const embeddings = candidate.embeddings.filter((embedding): embedding is number[] => Array.isArray(embedding) && embedding.length > 0 && embedding.every((number) => typeof number === "number" && Number.isFinite(number)));
    if (embeddings.length === 0) return [];
    const sessionIds = Array.isArray(candidate.sessionIds) ? candidate.sessionIds.filter((id): id is string => typeof id === "string") : [];
    const examples = Array.isArray(candidate.examples) ? candidate.examples.flatMap((entry): StoredExample[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const example = entry as Record<string, unknown>;
      if (!Array.isArray(example.embedding) || example.embedding.length === 0 || !example.embedding.every((number) => typeof number === "number" && Number.isFinite(number)) || typeof example.sessionId !== "string") return [];
      const provenance: LabelProvenance = example.provenance === "confirmed" || example.provenance === "corrected" || example.provenance === "weak" || example.provenance === "unlabeled" ? example.provenance : "teaching";
      return [{ embedding: example.embedding as number[], sessionId: example.sessionId, provenance, occurredAt: typeof example.occurredAt === "string" ? example.occurredAt : new Date(0).toISOString() }];
    }) : embeddings.map((embedding) => ({ embedding, sessionId: sessionIds[0] ?? "legacy", provenance: "teaching" as const, occurredAt: new Date(0).toISOString() }));
    return [{
      rag: candidate.rag,
      embeddings,
      acceptedTakes: typeof candidate.acceptedTakes === "number" ? candidate.acceptedTakes : embeddings.length,
      verificationPasses: typeof candidate.verificationPasses === "number" ? candidate.verificationPasses : 0,
      verificationHistory: Array.isArray(candidate.verificationHistory) ? candidate.verificationHistory.filter((passed): passed is boolean => typeof passed === "boolean").slice(-3) : [],
      alwaysConfirm: candidate.alwaysConfirm === true,
      sessionIds,
      modelId: typeof candidate.modelId === "string" ? candidate.modelId : "renown-landmark-fallback-v2",
      examples,
    }];
  });
}

function editorAcceptsInput(editor: vscode.TextEditor | undefined): editor is vscode.TextEditor {
  return editor !== undefined && SUPPORTED_PROSE_LANGUAGES.has(editor.document.languageId);
}

class MultimodalController implements MultimodalInput {
  private child: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = "";
  private editQueue: Promise<void> = Promise.resolve();
  private ready = false;
  private pendingCommands: Record<string, unknown>[] = [];
  private target: InputTarget | null = null;
  private draft: SpeechDraft | null = null;
  private pendingChoice: PendingChoice | null = null;
  private readonly signAnchors = new Map<string, SignAnchor>();
  private session: RecordingSession | null = null;
  private archiveValue: MultimodalArchive | null = null;
  private provider: SignModelProvider = new LandmarkSignModelProvider();
  private personalHead: PersonalHead | null = null;
  private profiles: StoredProfile[];
  private digitProfiles: StoredProfile[];
  private teaching: TeachingProgress | null = null;
  private currentPhase: MultimodalPhase = "stopped";
  private currentMessage = "Ready to start voice and ASL input.";
  private previewDataUrl: string | undefined;
  private originalColors: unknown;
  private readonly themeRecovery: Promise<void>;
  private shutdownWaiters: Array<() => void> = [];
  private readonly status: vscode.StatusBarItem;
  private readonly output: vscode.OutputChannel;

  constructor(private readonly context: vscode.ExtensionContext, private readonly options: MultimodalHostOptions) {
    const api = vscodeApi();
    this.profiles = sanitizeProfiles(context.globalState.get<unknown>(PROFILE_STORAGE_KEY));
    this.digitProfiles = sanitizeProfiles(context.globalState.get<unknown>(DIGIT_STORAGE_KEY));
    this.status = api.window.createStatusBarItem(api.StatusBarAlignment.Right, 90);
    this.status.name = "Renown multimodal input";
    this.status.command = "renown.showDefinitionViewer";
    this.output = api.window.createOutputChannel("Renown Multimodal Input");
    this.setStatus("$(mic-off) Renown input", this.currentMessage);
    context.subscriptions.push(this.status, this.output, this);
    if (typeof api.workspace.onDidChangeTextDocument === "function") context.subscriptions.push(api.workspace.onDidChangeTextDocument((event) => this.trackDocumentChanges(event)));
    this.themeRecovery = this.recoverTheme();
    this.selectInstalledProvider();
    this.loadPersonalHead();
  }

  state(): MultimodalViewState {
    return {
      active: this.child !== null,
      phase: this.currentPhase,
      message: this.currentMessage,
      ...(this.target === null ? {} : { target: this.target.uri }),
      ...(this.previewDataUrl === undefined ? {} : { previewDataUrl: this.previewDataUrl }),
      ...(this.teaching === null ? {} : { teaching: { label: this.teaching.labels[this.teaching.labelIndex] ?? "", accepted: this.teaching.take - 1, required: 6, maximum: 10 } }),
      ...(this.pendingChoice === null ? {} : { candidates: this.pendingChoice.candidates }),
      modelId: this.provider.manifest.modelId,
      modelInstalled: this.provider.manifest.provider === "signrep",
      ...(this.archiveValue === null ? {} : { archiveRoot: this.archiveValue.root }),
    };
  }

  private publishState(): void { this.options.onStateChanged?.(this.state()); }

  private setStatus(text: string, message: string, phase?: MultimodalPhase): void {
    this.status.text = text;
    this.status.tooltip = message;
    this.status.show();
    this.currentMessage = message;
    if (phase !== undefined) this.currentPhase = phase;
    this.publishState();
  }

  private enqueue(operation: () => Promise<void>): void {
    this.editQueue = this.editQueue.then(operation, operation).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(error instanceof Error ? error.stack ?? message : message);
      this.setStatus("$(warning) Renown input", message);
    });
  }

  async perform(action: MultimodalAction): Promise<void> {
    const api = vscodeApi();
    if (api.workspace.isTrusted === false && action !== "stop") { void api.window.showErrorMessage("Trust this workspace before enabling Renown voice and sign authoring."); return; }
    if (action === "start") await this.start();
    else if (action === "stop") this.stop();
    else if (action === "teach") await this.beginRagTeaching();
    else if (action === "forget") await this.forget();
    else if (action === "calibrate-numbers") await this.beginDigitTeaching();
    else if (action === "install-model") await this.installSignRep();
    else if (action === "train-model") await this.trainPersonalModel();
    else if (action === "export-archive") await this.exportArchive(false);
    else if (action === "backup-archive") await this.exportArchive(true);
    else if (action === "move-archive") await this.moveArchive();
    else if (action === "purge-archive") await this.purgeArchive();
    else if (action.startsWith("choose-")) await this.resolveChoice(Number(action.slice("choose-".length)));
  }

  private archiveRoot(): string {
    return this.context.globalState.get<string>(ARCHIVE_ROOT_KEY) ?? join(this.context.globalStorageUri.fsPath, "sign-archive-v1");
  }

  private async archive(): Promise<MultimodalArchive> {
    if (this.archiveValue !== null) return this.archiveValue;
    let secret = await this.context.secrets.get(ARCHIVE_SECRET_KEY);
    if (secret === undefined) { secret = newArchiveKey(); await this.context.secrets.store(ARCHIVE_SECRET_KEY, secret); }
    this.archiveValue = new MultimodalArchive(this.archiveRoot(), archiveKeyFromSecret(secret));
    const recovered = await this.archiveValue.recoverPlaintextMedia();
    if (recovered.length > 0) this.output.appendLine(`Recovered and encrypted ${String(recovered.length)} media file(s) left by an interrupted capture.`);
    this.publishState();
    return this.archiveValue;
  }

  private helperExecutable(): string | null {
    if (process.platform !== "darwin") return null;
    const source = this.context.asAbsolutePath("media/renown-multimodal.swift");
    const plist = this.context.asAbsolutePath("media/renown-multimodal-info.plist");
    if (!existsSync(source) || !existsSync(plist)) return null;
    const helperRoot = join(this.context.globalStorageUri.fsPath, "native-helper");
    const app = join(helperRoot, "Renown Multimodal Input.app");
    const contents = join(app, "Contents");
    const macos = join(contents, "MacOS");
    const executable = join(macos, "renown-multimodal");
    const digestPath = join(helperRoot, "source.sha256");
    const moduleCache = join(helperRoot, "swift-module-cache");
    const configuredIdentity = vscodeApi().workspace.getConfiguration("renown").get<string>("multimodal.codesignIdentity", "-").trim();
    const signingIdentity = configuredIdentity === "" ? "-" : configuredIdentity;
    const digest = createHash("sha256").update(HELPER_BUILD_VERSION).update(signingIdentity).update(readFileSync(source)).update(readFileSync(plist)).digest("hex");
    if (existsSync(executable) && existsSync(digestPath) && readFileSync(digestPath, "utf8").trim() === digest) return executable;
    mkdirSync(macos, { recursive: true });
    mkdirSync(moduleCache, { recursive: true });
    copyFileSync(plist, join(contents, "Info.plist"));
    const temporary = `${executable}.building`;
    const compiled = spawnSync("/usr/bin/xcrun", ["swiftc", source, "-O", "-module-cache-path", moduleCache, "-o", temporary, "-framework", "Foundation", "-framework", "Speech", "-framework", "AVFoundation", "-framework", "Vision", "-framework", "CoreImage"], { encoding: "utf8", env: { ...process.env, CLANG_MODULE_CACHE_PATH: moduleCache, SWIFT_MODULE_CACHE_PATH: moduleCache } });
    if (compiled.status !== 0) { this.output.appendLine(compiled.stderr || compiled.stdout || "The native helper did not compile."); return null; }
    chmodSync(temporary, 0o755);
    renameSync(temporary, executable);
    const signed = spawnSync("/usr/bin/codesign", ["--force", "--deep", "--sign", signingIdentity, app], { encoding: "utf8" });
    if (signed.status !== 0) { this.output.appendLine(signed.stderr || signed.stdout || "The native helper app could not be signed."); return null; }
    const checked = spawnSync(executable, ["--self-test"], { encoding: "utf8" });
    if (checked.status !== 0 || !checked.stdout.includes("\"ok\":true")) { this.output.appendLine(checked.stderr || checked.stdout || "The native helper self-test failed."); return null; }
    writeFileSync(digestPath, `${digest}\n`, "utf8");
    return executable;
  }

  private async pinTarget(): Promise<InputTarget | null> {
    const api = vscodeApi();
    const editor = api.window.activeTextEditor;
    if (!editorAcceptsInput(editor)) { void api.window.showErrorMessage("Open the essay document that should receive dictation, then start Renown input."); return null; }
    await api.commands.executeCommand("workbench.action.keepEditor");
    return { uri: editor.document.uri.toString(), viewColumn: editor.viewColumn, offset: editor.document.offsetAt(editor.selection.active) };
  }

  async start(): Promise<void> {
    const api = vscodeApi();
    await this.themeRecovery;
    if (this.child !== null) return;
    const target = await this.pinTarget();
    if (target === null) return;
    let archive: MultimodalArchive;
    try { archive = await this.archive(); } catch (error) { void api.window.showErrorMessage(`Renown: ${error instanceof Error ? error.message : String(error)}`); return; }
    const executable = this.helperExecutable();
    if (executable === null) { this.setStatus("$(error) Renown unavailable", "The local macOS capture app could not be prepared."); void api.window.showErrorMessage("Renown: local voice and ASL input could not start. Open the Renown Multimodal Input output for details."); return; }
    this.target = target;
    this.session = archive.beginSession(target.uri);
    this.ready = false;
    this.lineBuffer = "";
    this.setStatus("$(loading~spin) Starting Renown", "Requesting camera, microphone, and speech access.", "starting");
    await this.applyRecordingTheme();
    const child = spawn(executable, [], { stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.consume(chunk));
    child.stderr.on("data", (chunk: string) => this.output.append(chunk));
    child.on("error", (error) => { this.output.appendLine(error.message); if (this.child === child) this.enqueue(async () => this.stopped("The local input app stopped unexpectedly.")); });
    child.on("exit", (code) => { if (this.child === child) this.enqueue(async () => this.stopped(code === 0 ? null : "The local input app stopped unexpectedly.")); });
    this.send({ command: "start-session", sessionId: this.session.sessionId, directory: this.session.archiveDirectory });
  }

  stop(): void {
    if (this.child !== null) {
      this.writeNow({ command: "stop" });
      const child = this.child;
      setTimeout(() => { if (this.child === child) child.kill("SIGTERM"); }, 4_000);
    } else {
      void this.restoreRecordingTheme();
      this.stopped(null);
    }
  }

  private stopped(message: string | null): void {
    const api = vscodeApi();
    const child = this.child;
    this.child = null;
    if (child !== null && child.exitCode === null) child.kill("SIGTERM");
    this.ready = false;
    this.pendingCommands = [];
    this.draft = null;
    this.pendingChoice = null;
    this.signAnchors.clear();
    this.teaching = null;
    this.previewDataUrl = undefined;
    if (this.session !== null && this.archiveValue !== null) this.archiveValue.stopSession(this.session, message === null ? "stopped" : "helper-failed");
    this.session = null;
    this.target = null;
    void this.restoreRecordingTheme();
    this.setStatus("$(mic-off) Renown input", message ?? "Ready to start voice and ASL input.", "stopped");
    for (const resolveWaiter of this.shutdownWaiters.splice(0)) resolveWaiter();
    if (message !== null) void api.window.showWarningMessage(`Renown: ${message}`);
  }

  private consume(chunk: string): void {
    this.lineBuffer += chunk;
    for (;;) {
      const newline = this.lineBuffer.indexOf("\n");
      if (newline < 0) return;
      const line = this.lineBuffer.slice(0, newline).trim();
      this.lineBuffer = this.lineBuffer.slice(newline + 1);
      if (line === "") continue;
      const event = parseNativeEvent(line);
      if (event === null) { this.output.appendLine(`Ignored helper output: ${line}`); continue; }
      this.handle(event);
    }
  }

  private handle(event: NativeEvent): void {
    const api = vscodeApi();
    if (event.type === "ready") {
      this.ready = true;
      this.setStatus("$(record) Voice + ASL", event.message ?? "Recording locally.", "recording");
      for (const command of this.pendingCommands.splice(0)) this.writeNow(command);
    } else if (event.type === "status") {
      this.setStatus("$(record) Voice + ASL", event.message ?? "Recording locally.");
    } else if (event.type === "error") {
      this.output.appendLine(event.message ?? "Unknown helper error");
      void api.window.showWarningMessage(`Renown input: ${event.message ?? "Unknown helper error"}`);
      this.archiveEvent("error", { message: event.message });
    } else if (event.type === "preview") {
      this.previewDataUrl = `data:image/jpeg;base64,${event.jpegBase64}`;
      this.publishState();
    } else if (event.type === "speech") this.enqueue(() => this.applySpeech(event));
    else if (event.type === "sign-start") this.enqueue(async () => {
      this.commitDraftAndResetSpeech();
      if (this.target !== null) this.signAnchors.set(event.eventId, { documentUri: this.target.uri, offset: this.target.offset });
    });
    else if (event.type === "snap") this.enqueue(() => this.applySnap(event));
    else if (event.type === "sign-segment") this.enqueue(() => this.handleSignSegment(event));
    else if (event.type === "media") this.enqueue(() => this.archiveMedia(event));
    else if (event.type === "teaching-state") {
      this.setStatus("$(record) Teaching ASL", event.message, event.state === "waiting" ? "teaching-waiting" : "teaching-recording");
    } else if (event.type === "session-stopped") this.enqueue(async () => this.stopped(null));
  }

  private async targetDocument(): Promise<vscode.TextDocument | null> {
    if (this.target === null) return null;
    const api = vscodeApi();
    const open = api.workspace.textDocuments.find((document) => document.uri.toString() === this.target!.uri);
    try { return open ?? await api.workspace.openTextDocument(api.Uri.parse(this.target.uri)); } catch { return null; }
  }

  private async replaceTarget(startOffset: number, endOffset: number, text: string, moveCaret = true): Promise<boolean> {
    const api = vscodeApi();
    const document = await this.targetDocument();
    if (document === null) return false;
    const edit = new api.WorkspaceEdit();
    edit.replace(document.uri, new api.Range(document.positionAt(startOffset), document.positionAt(endOffset)), text);
    const applied = await api.workspace.applyEdit(edit);
    if (applied && moveCaret) {
      const offset = startOffset + text.length;
      if (this.target !== null) this.target.offset = offset;
      const visible = api.window.visibleTextEditors.find((editor) => editor.document.uri.toString() === document.uri.toString());
      if (visible !== undefined) {
        const position = document.positionAt(offset);
        visible.selection = new api.Selection(position, position);
      }
    }
    return applied;
  }

  private async applySpeech(event: NativeSpeechEvent): Promise<void> {
    const document = await this.targetDocument();
    if (document === null || this.target === null) return;
    const text = normalizeTranscript(event.text);
    if (text === "") return;
    if (this.draft === null || this.draft.segment !== event.segment) {
      const at = this.target.offset;
      this.draft = { segment: event.segment, startOffset: at, endOffset: at, prefix: speechPrefixAt(document.getText(), at) };
    }
    const draft = this.draft;
    const inserted = `${draft.prefix}${text}`;
    if (await this.replaceTarget(draft.startOffset, draft.endOffset, inserted)) draft.endOffset = draft.startOffset + inserted.length;
    if (event.final) this.draft = null;
    this.archiveEvent("speech", { segment: event.segment, text, final: event.final });
  }

  private commitDraftAndResetSpeech(): void { this.draft = null; this.send({ command: "reset-speech" }); }

  private async applySnap(event: NativeSnapEvent): Promise<void> {
    const api = vscodeApi();
    const document = await this.targetDocument();
    if (document === null || this.target === null) return;
    this.commitDraftAndResetSpeech();
    if (document.languageId !== "renown") { void api.window.showWarningMessage("Renown: snap boundaries are available in native .rn documents; dictation remains active here."); return; }
    const edit = sequenceEditForSnap(document.getText(), this.target.offset, document.languageId);
    if (await this.replaceTarget(edit.start, edit.end, edit.text)) this.setStatus("$(record) Voice + ASL", edit.kind === "open-sequence" ? "Sequence opened by snap." : "Sequence closed by snap.", "recording");
    this.archiveEvent("snap", { sourceEventId: event.eventId, edit: edit.kind });
  }

  private async applyRag(rag: string, anchor?: number): Promise<boolean> {
    const api = vscodeApi();
    const document = await this.targetDocument();
    if (document === null || this.target === null) return false;
    if (document.languageId !== "renown") { void api.window.showWarningMessage(`Renown: ^${rag} was recognized, but signed rags are inserted only in native .rn documents.`); return false; }
    this.commitDraftAndResetSpeech();
    const at = anchor ?? this.target.offset;
    const edit = ragEditForSign(document.getText(), at, rag, document.languageId);
    if (edit === null) { void api.window.showWarningMessage(`Renown: ^${rag} was recognized, but a rag can only be inserted inside an open sequence.`); return false; }
    const anchored = anchor !== undefined && anchor !== this.target.offset;
    const priorTargetOffset = this.target.offset;
    const applied = await this.replaceTarget(edit.start, edit.end, edit.text, !anchored);
    if (applied && anchored && this.target !== null) {
      this.target.offset = priorTargetOffset + (edit.start <= priorTargetOffset ? edit.text.length : 0);
    }
    if (applied) this.setStatus("$(record) Voice + ASL", `Inserted ^${rag} from ASL.`, "recording");
    return applied;
  }

  private async handleSignSegment(event: NativeSignSegmentEvent): Promise<void> {
    const session = this.session;
    if (session === null) return;
    const signAnchor = this.signAnchors.get(event.eventId);
    this.signAnchors.delete(event.eventId);
    const sample: SignSample = { eventId: event.eventId, mediaPath: event.mediaPath === "" ? null : event.mediaPath, features: event.features, quality: event.quality };
    if (event.kind === "teaching") { await this.handleTeachingTake(event, sample); return; }
    if (event.kind === "snap") { await this.recordCapturedEvent(event, { labelProvenance: "unlabeled" }); return; }
    if (this.pendingChoice !== null) { await this.handleDigitResponse(event, sample); return; }
    this.setStatus("$(loading~spin) Recognizing ASL", "Ranking the captured sign locally.", "recognizing");
    let result;
    try { result = await this.rankRags(sample); }
    catch (error) {
      this.output.appendLine(`SignRep failed; used landmark fallback: ${error instanceof Error ? error.message : String(error)}`);
      result = await new LandmarkSignModelProvider().rank(sample, this.compatibleProfiles(this.profiles, "renown-landmark-fallback-v2"));
    }
    const forced = result.candidates[0] === undefined || this.profiles.find((profile) => profile.rag === result.candidates[0]?.rag)?.alwaysConfirm === true;
    if (!forced && !result.requiresConfirmation) {
      const rag = result.candidates[0]!.rag;
      const inserted = await this.applyRag(rag, signAnchor?.offset);
      await this.recordCapturedEvent(event, { rag, labelProvenance: "weak", candidates: result.candidates, modelId: result.modelId, quality: result.quality, accepted: inserted });
      return;
    }
    if (result.candidates.length === 0 || this.target === null) {
      await this.recordCapturedEvent(event, { labelProvenance: "unlabeled", candidates: result.candidates, modelId: result.modelId, quality: result.quality, reason: "no-trained-candidate" });
      this.setStatus("$(record) Voice + ASL", "The sign was saved but no trained rag matched it.", "recording");
      return;
    }
    this.pendingChoice = { eventId: event.eventId, documentUri: signAnchor?.documentUri ?? this.target.uri, anchorOffset: signAnchor?.offset ?? this.target.offset, candidates: result.candidates.slice(0, 5), embedding: result.embedding, modelId: result.modelId, quality: result.quality };
    await this.recordCapturedEvent(event, { labelProvenance: "unlabeled", candidates: result.candidates, modelId: result.modelId, quality: result.quality, reason: "awaiting-asl-number" });
    this.setStatus("$(list-ordered) Choose ASL 1–5", "Sign the number beside the intended rag.", "awaiting-number");
  }

  private compatibleProfiles(profiles: readonly StoredProfile[], modelId = this.provider.manifest.modelId): StoredProfile[] { return profiles.filter((profile) => profile.modelId === modelId); }

  private async rankRags(sample: SignSample): Promise<Awaited<ReturnType<SignModelProvider["rank"]>>> {
    const profiles = this.compatibleProfiles(this.profiles);
    const result = await this.provider.rank(sample, profiles);
    const head = this.personalHead;
    if (head === null || head.baseModelId !== result.modelId || head.weights.length === 0) return result;
    const headed = new Set(head.weights.map((weight) => weight.rag));
    const candidates = rankEmbedding(result.embedding, [...headPrototypes(head), ...profiles.filter((profile) => !headed.has(profile.rag))]);
    const first = candidates[0];
    const second = candidates[1];
    const requiresConfirmation = first === undefined
      || result.quality < 0.65
      || first.confidence < (head.confidenceThreshold ?? 0.9)
      || (second !== undefined && first.confidence - second.confidence < (head.marginThreshold ?? 0.15));
    return { ...result, candidates, requiresConfirmation };
  }

  private async handleDigitResponse(event: NativeSignSegmentEvent, sample: SignSample): Promise<void> {
    let result;
    try { result = await this.provider.rank(sample, this.compatibleProfiles(this.digitProfiles)); }
    catch { result = await new LandmarkSignModelProvider().rank(sample, this.compatibleProfiles(this.digitProfiles, "renown-landmark-fallback-v2")); }
    const digit = Number(result.candidates[0]?.rag);
    const confident = Number.isInteger(digit) && digit >= 1 && digit <= 5 && result.candidates[0]!.confidence >= 0.90 && !requiresTopFive(result.candidates, result.quality);
    await this.recordCapturedEvent(event, { ...(confident ? { digit } : {}), labelProvenance: confident ? "weak" : "unlabeled", candidates: result.candidates, modelId: result.modelId, quality: result.quality, accepted: confident, reason: confident ? "resolved-choice" : "digit-uncertain" }, "digit");
    if (!confident) { this.setStatus("$(list-ordered) Choose ASL 1–5", "I could not confidently read that number. Sign it again or click a choice.", "awaiting-number"); return; }
    await this.resolveChoice(digit);
  }

  private async resolveChoice(number: number): Promise<void> {
    const pending = this.pendingChoice;
    const candidate = pending?.candidates[number - 1];
    if (pending === null || candidate === undefined) return;
    this.pendingChoice = null;
    const inserted = await this.applyRag(candidate.rag, pending.anchorOffset);
    await this.addConfirmedPrototype(candidate.rag, pending.embedding, pending.modelId);
    this.archiveEvent("sign", { sourceEventId: pending.eventId, action: "confirmed", rag: candidate.rag, choice: number, labelProvenance: "confirmed", modelId: pending.modelId, quality: pending.quality, inserted });
    this.setStatus("$(record) Voice + ASL", inserted ? `Inserted ^${candidate.rag} at the original sign position.` : `^${candidate.rag} was selected but could not be inserted.`, "recording");
  }

  private async addConfirmedPrototype(rag: string, embedding: readonly number[], modelId: string): Promise<void> {
    if (embedding.length === 0) return;
    const existing = this.profiles.find((profile) => profile.rag === rag && profile.modelId === modelId);
    if (existing === undefined) return;
    const sessionIds = this.session === null || existing.sessionIds.includes(this.session.sessionId) ? existing.sessionIds : [...existing.sessionIds, this.session.sessionId];
    const updated: StoredProfile = {
      ...existing,
      embeddings: [...existing.embeddings, embedding],
      acceptedTakes: existing.acceptedTakes + 1,
      sessionIds,
      examples: [...existing.examples, { embedding, sessionId: this.session?.sessionId ?? "unknown", provenance: "confirmed", occurredAt: new Date().toISOString() }],
    };
    this.profiles = [...this.profiles.filter((profile) => !(profile.rag === rag && profile.modelId === modelId)), updated];
    await this.persistProfiles();
  }

  private async handleTeachingTake(event: NativeSignSegmentEvent, sample: SignSample): Promise<void> {
    const progress = this.teaching;
    if (progress === null) { await this.recordCapturedEvent(event, { labelProvenance: "unlabeled", reason: "unexpected-teaching-clip" }); return; }
    const label = progress.labels[progress.labelIndex];
    if (label === undefined || event.rag !== label) { await this.recordCapturedEvent(event, { labelProvenance: "unlabeled", reason: "teaching-label-mismatch" }); return; }
    let embedding: readonly number[] = [];
    let modelId = this.provider.manifest.modelId;
    try { embedding = await this.provider.embed(sample); }
    catch { embedding = await new LandmarkSignModelProvider().embed(sample); modelId = "renown-landmark-fallback-v2"; }
    const collection = progress.kind === "digits" ? this.digitProfiles : this.profiles;
    const existing = collection.find((profile) => profile.rag === label && profile.modelId === modelId);
    const prior: StoredProfile = existing ?? { rag: label, embeddings: [], acceptedTakes: 0, verificationPasses: 0, verificationHistory: [], alwaysConfirm: false, sessionIds: [], modelId, examples: [] };
    const verification = progress.take > 3;
    let verificationPass = !verification;
    if (verification && prior.embeddings.length > 0) {
      const candidates = rankEmbedding(embedding, [prior, ...collection.filter((profile) => profile.rag !== label && profile.modelId === modelId)]);
      verificationPass = candidates[0]?.rag === label && (candidates[0]?.similarity ?? -1) >= 0.75 && !requiresTopFive(candidates, event.quality);
    }
    const accepted = event.quality >= 0.65 && embedding.length > 0;
    const verificationHistory = verification && accepted ? [...prior.verificationHistory, verificationPass].slice(-3) : prior.verificationHistory;
    const nextProfile: StoredProfile = {
      ...prior,
      embeddings: accepted ? [...prior.embeddings, embedding] : prior.embeddings,
      acceptedTakes: prior.acceptedTakes + (accepted ? 1 : 0),
      verificationPasses: prior.verificationPasses + (accepted && verificationPass ? 1 : 0),
      verificationHistory,
      examples: accepted && this.session !== null ? [...prior.examples, { embedding, sessionId: this.session.sessionId, provenance: "teaching", occurredAt: new Date().toISOString() }] : prior.examples,
      alwaysConfirm: false,
      sessionIds: this.session === null || prior.sessionIds.includes(this.session.sessionId) ? prior.sessionIds : [...prior.sessionIds, this.session.sessionId],
    };
    const updated = [...collection.filter((profile) => !(profile.rag === label && profile.modelId === modelId)), nextProfile];
    if (progress.kind === "digits") this.digitProfiles = updated; else this.profiles = updated;
    await this.persistProfiles();
    await this.recordCapturedEvent(event, { ...(progress.kind === "rag" ? { rag: label } : { digit: Number(label) }), labelProvenance: accepted ? "teaching" : "unlabeled", modelId, quality: event.quality, accepted, reason: accepted ? (verification ? "verification" : "enrollment") : "quality-failed" });
    if (!accepted) { this.setStatus("$(warning) Teaching ASL", "That take was saved, but it did not count because the signer was not visible clearly enough. Snap to try again.", "teaching-waiting"); this.send({ command: "begin-teaching", rag: label, take: progress.take }); return; }
    progress.take++;
    const enough = nextProfile.acceptedTakes >= 6 && nextProfile.verificationHistory.length === 3 && nextProfile.verificationHistory.every(Boolean);
    const maximum = nextProfile.acceptedTakes >= 10;
    if (enough || maximum) {
      if (maximum && !enough) {
        const replacement = { ...nextProfile, alwaysConfirm: true };
        if (progress.kind === "digits") this.digitProfiles = [...this.digitProfiles.filter((item) => !(item.rag === label && item.modelId === modelId)), replacement];
        else this.profiles = [...this.profiles.filter((item) => !(item.rag === label && item.modelId === modelId)), replacement];
        await this.persistProfiles();
      }
      if (progress.kind === "digits" && progress.labelIndex < progress.labels.length - 1) { progress.labelIndex++; progress.take = 1; this.send({ command: "begin-teaching", rag: progress.labels[progress.labelIndex], take: 1 }); this.setStatus("$(record) Teaching ASL", `Now calibrating ASL ${progress.labels[progress.labelIndex]}. Snap, sign the number, then snap.`, "teaching-waiting"); return; }
      this.teaching = null;
      this.setStatus("$(record) Voice + ASL", maximum && !enough ? `Saved ${label}; it will always ask for confirmation.` : `${progress.kind === "digits" ? "ASL numbers 1–5 are calibrated" : `^${label} is ready`}.`, "recording");
      return;
    }
    this.send({ command: "begin-teaching", rag: label, take: progress.take });
    this.setStatus("$(record) Teaching ASL", `Saved take ${String(progress.take - 1)} of at least 6 for ${progress.kind === "digits" ? `ASL ${label}` : `^${label}`}. Snap to start the next take.`, "teaching-waiting");
  }

  private knownRags(): string[] {
    const api = vscodeApi();
    const targetDocument = this.target === null ? undefined : api.workspace.textDocuments.find((document) => document.uri.toString() === this.target!.uri);
    const document = targetDocument ?? api.window.activeTextEditor?.document;
    if (document === undefined) return [];
    const root = this.options.corpusForDocument(document);
    if (root === null) return [];
    try {
      const raw = JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")) as Record<string, unknown>;
      return [...new Set(["tags", "entities", "propositions"].flatMap((field) => typeof raw[field] === "object" && raw[field] !== null && !Array.isArray(raw[field]) ? Object.keys(raw[field]) : []).filter((name) => SAFE_RAG_TOKEN.test(name)))].sort((a, b) => a.localeCompare(b));
    } catch { return []; }
  }

  private async beginRagTeaching(): Promise<void> {
    const api = vscodeApi();
    if (this.child === null) await this.start();
    if (this.child === null) return;
    const known = this.knownRags();
    if (known.length === 0) { void api.window.showWarningMessage("Renown: no registered rags are available to teach."); return; }
    const picked = await api.window.showQuickPick(known, { placeHolder: "Choose the rag this ASL sign will insert" });
    if (picked === undefined) return;
    this.teaching = { kind: "rag", labels: [picked], labelIndex: 0, take: 1 };
    this.send({ command: "begin-teaching", rag: picked, take: 1 });
    this.setStatus("$(record) Teaching ASL", `Snap once, sign ^${picked}, then snap again. Six accepted takes are required; difficult signs may need up to ten.`, "teaching-waiting");
  }

  private async beginDigitTeaching(): Promise<void> {
    if (this.child === null) await this.start();
    if (this.child === null) return;
    this.teaching = { kind: "digits", labels: ["1", "2", "3", "4", "5"], labelIndex: 0, take: 1 };
    this.send({ command: "begin-teaching", rag: "1", take: 1 });
    this.setStatus("$(record) Teaching ASL", "Calibrating ASL 1. Snap once, sign 1, then snap again.", "teaching-waiting");
  }

  private async persistProfiles(): Promise<void> {
    await this.context.globalState.update(PROFILE_STORAGE_KEY, this.profiles);
    await this.context.globalState.update(DIGIT_STORAGE_KEY, this.digitProfiles);
  }

  private async forget(): Promise<void> {
    const api = vscodeApi();
    if (this.profiles.length === 0) { void api.window.showInformationMessage("Renown: no rag signs have been taught yet."); return; }
    const picked = await api.window.showQuickPick([...new Set(this.profiles.map((profile) => profile.rag))].sort(), { placeHolder: "Forget which active sign association? Historical recordings will remain." });
    if (picked === undefined) return;
    this.profiles = this.profiles.filter((profile) => profile.rag !== picked);
    await this.persistProfiles();
    this.archiveEvent("model", { action: "forgot-association", rag: picked, mediaRetained: true });
    void api.window.showInformationMessage(`Renown: forgot the active sign for ^${picked}. Its recordings remain in the archive.`);
  }

  private async recordCapturedEvent(event: NativeSignSegmentEvent, details: Omit<CapturedSignEvent, "schemaVersion" | "eventId" | "sessionId" | "kind" | "occurredAt" | "media" | "mediaSha256" | "features" | "featuresSha256">, eventKind: CapturedSignEvent["kind"] = event.kind): Promise<void> {
    if (this.session === null) return;
    let media: string | undefined;
    let mediaSha256: string | undefined;
    let features: string | undefined;
    let featuresSha256: string | undefined;
    if (event.mediaPath !== "") {
      try { const encrypted = await (await this.archive()).encryptMedia(event.mediaPath); media = encrypted.relativePath; mediaSha256 = encrypted.sha256; }
      catch (error) { this.output.appendLine(`Media encryption failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    try {
      const featurePath = join(this.session.archiveDirectory, "features", `${event.eventId}.features.json`);
      writeFileSync(featurePath, `${JSON.stringify({ schemaVersion: 1, eventId: event.eventId, frames: event.features })}\n`, { encoding: "utf8", mode: 0o600 });
      const encrypted = await (await this.archive()).encryptMedia(featurePath);
      features = encrypted.relativePath;
      featuresSha256 = encrypted.sha256;
    } catch (error) { this.output.appendLine(`Feature encryption failed: ${error instanceof Error ? error.message : String(error)}`); }
    (await this.archive()).append({ schemaVersion: 1, eventId: event.eventId, sessionId: this.session.sessionId, kind: eventKind, occurredAt: new Date().toISOString(), ...(media === undefined ? {} : { media, mediaSha256 }), ...(features === undefined ? {} : { features, featuresSha256 }), ...details });
  }

  private async archiveMedia(event: NativeMediaEvent): Promise<void> {
    if (this.session === null) return;
    const encrypted = await (await this.archive()).encryptMedia(event.mediaPath);
    this.archiveEvent("media", { mediaKind: event.kind, media: encrypted.relativePath, mediaSha256: encrypted.sha256 });
  }

  private archiveEvent(kind: ArchiveEvent["kind"], fields: Readonly<Record<string, unknown>>): void {
    if (this.session === null || this.archiveValue === null) return;
    this.archiveValue.append({ schemaVersion: 1, eventId: randomUUID(), sessionId: this.session.sessionId, kind, occurredAt: new Date().toISOString(), ...fields });
  }

  private trackDocumentChanges(event: vscode.TextDocumentChangeEvent): void {
    if (this.target === null || event.document.uri.toString() !== this.target.uri) return;
    const changes = event.contentChanges.map((change) => ({ rangeOffset: change.rangeOffset, rangeLength: change.rangeLength, text: change.text }));
    this.target.offset = transformOffset(this.target.offset, changes, "after");
    if (this.draft !== null) { this.draft.startOffset = transformOffset(this.draft.startOffset, changes, "before"); this.draft.endOffset = transformOffset(this.draft.endOffset, changes, "after"); }
    if (this.pendingChoice !== null) this.pendingChoice.anchorOffset = transformOffset(this.pendingChoice.anchorOffset, changes, "before");
    for (const anchor of this.signAnchors.values()) anchor.offset = transformOffset(anchor.offset, changes, "before");
  }

  private async applyRecordingTheme(): Promise<void> {
    const api = vscodeApi();
    const configuration = api.workspace.getConfiguration("workbench");
    this.originalColors = configuration.inspect<unknown>("colorCustomizations")?.globalValue;
    await this.context.globalState.update(THEME_LEASE_KEY, { active: true, original: this.originalColors });
    const current = (configuration.get<Record<string, string>>("colorCustomizations") ?? {});
    await configuration.update("colorCustomizations", { ...current, ...PURPLE_COLORS }, api.ConfigurationTarget.Global);
  }

  private async restoreRecordingTheme(): Promise<void> {
    const api = vscodeApi();
    const configuration = api.workspace.getConfiguration("workbench");
    const lease = this.context.globalState.get<{ active?: boolean; original?: unknown }>(THEME_LEASE_KEY);
    if (lease?.active === true) await configuration.update("colorCustomizations", lease.original, api.ConfigurationTarget.Global);
    await this.context.globalState.update(THEME_LEASE_KEY, undefined);
    this.originalColors = undefined;
  }

  private async recoverTheme(): Promise<void> {
    const lease = this.context.globalState.get<{ active?: boolean }>(THEME_LEASE_KEY);
    if (lease?.active === true) { this.currentPhase = "recovering"; await this.restoreRecordingTheme(); this.currentPhase = "stopped"; }
  }

  private loadPersonalHead(): void {
    const path = this.context.globalState.get<string>(ACTIVE_PERSONAL_HEAD_KEY);
    if (path === undefined || !existsSync(path)) { this.personalHead = null; return; }
    try {
      const head = JSON.parse(readFileSync(path, "utf8")) as PersonalHead;
      this.personalHead = head.schemaVersion === 1 && Array.isArray(head.weights) ? head : null;
    } catch { this.personalHead = null; }
  }

  private modelRoot(): string { return join(this.context.globalStorageUri.fsPath, "models", SIGNREP_MODEL_ID); }

  private selectInstalledProvider(): void {
    const root = this.modelRoot();
    if (!validSignRepInstall(root)) return;
    const python = join(root, "venv", "bin", "python3");
    const worker = this.context.asAbsolutePath("media/signrep-worker.py");
    if (!existsSync(python) || !existsSync(worker)) return;
    this.provider.dispose();
    this.provider = new SignRepModelProvider(python, worker, root);
  }

  private async installSignRep(): Promise<void> {
    const api = vscodeApi();
    const accepted = await api.window.showWarningMessage(
      "SignRep is for private, noncommercial research/education use under CC BY-NC-SA 4.0. Prohibited uses include biometric identification, surveillance, synthetic media generation, and commercial exploitation. The 223 MB checkpoint and its dependencies will be installed only on this Mac.",
      { modal: true, detail: SIGNREP_LICENSE_URL },
      "Accept and install privately",
    );
    if (accepted !== "Accept and install privately") return;
    await this.context.globalState.update(MODEL_LICENSE_KEY, { acceptedAt: new Date().toISOString(), version: "CC-BY-NC-SA-4.0" });
    const root = this.modelRoot();
    const sourceArchive = join(root, "source.tar.gz");
    const checkpoint = join(root, "ckpt.pt");
    mkdirSync(root, { recursive: true });
    try {
      await api.window.withProgress({ location: api.ProgressLocation.Notification, title: "Installing private SignRep model", cancellable: false }, async (progress) => {
        progress.report({ message: "Downloading the pinned checkpoint…" });
        await this.download(SIGNREP_CHECKPOINT_URL, checkpoint);
        if (sha256File(checkpoint) !== SIGNREP_CHECKPOINT_SHA256) throw new Error("SignRep checkpoint digest did not match the pinned release");
        progress.report({ message: "Downloading the pinned model source…" });
        await this.download(`https://codeload.github.com/ryanwongsa/SignRep/tar.gz/${SIGNREP_COMMIT}`, sourceArchive);
        const source = join(root, "source");
        rmSync(source, { recursive: true, force: true });
        mkdirSync(source, { recursive: true });
        await this.run("/usr/bin/tar", ["-xzf", sourceArchive, "-C", source]);
        unlinkSync(sourceArchive);
        const python = this.findPython();
        if (python === null) throw new Error("Python 3 is required to provision SignRep");
        progress.report({ message: "Creating the private model runtime…" });
        await this.run(python, ["-m", "venv", join(root, "venv")]);
        await this.run(join(root, "venv", "bin", "python3"), ["-m", "pip", "install", "--disable-pip-version-check", "torch", "torchvision", "numpy", "opencv-python", "tqdm", "albumentations"]);
        const manifest: ModelManifest = { schemaVersion: 1, modelId: SIGNREP_MODEL_ID, provider: "signrep", baseCommit: SIGNREP_COMMIT, checkpointSha256: SIGNREP_CHECKPOINT_SHA256, installedAt: new Date().toISOString(), license: "CC-BY-NC-SA-4.0", privateNonCommercial: true };
        writeFileSync(join(root, "model-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
        (await this.archive()).appendModel(manifest, this.session?.sessionId);
      });
      this.selectInstalledProvider();
      this.publishState();
      void api.window.showInformationMessage("Renown: the private SignRep model is installed. Existing landmark profiles remain available; re-teach signs to create SignRep profiles.");
    } catch (error) {
      this.output.appendLine(error instanceof Error ? error.stack ?? error.message : String(error));
      void api.window.showErrorMessage(`Renown: SignRep installation failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private findPython(): string | null {
    const candidates = [process.env.CONDA_PREFIX === undefined ? "" : join(process.env.CONDA_PREFIX, "bin", "python3"), "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"].filter(Boolean);
    return candidates.find((candidate) => existsSync(candidate)) ?? null;
  }

  private async download(url: string, destination: string): Promise<void> {
    mkdirSync(dirname(destination), { recursive: true });
    const temporary = `${destination}.partial`;
    await this.run("/usr/bin/curl", ["-L", "--fail", "--silent", "--show-error", "-o", temporary, url]);
    renameSync(temporary, destination);
  }

  private async run(command: string, args: readonly string[]): Promise<void> {
    await new Promise<void>((resolvePromise, reject) => {
      const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "pipe"] });
      child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk: string) => this.output.append(chunk));
      child.stderr.setEncoding("utf8"); child.stderr.on("data", (chunk: string) => this.output.append(chunk));
      child.on("error", reject);
      child.on("exit", (code) => code === 0 ? resolvePromise() : reject(new Error(`${command} exited with status ${String(code)}`)));
    });
  }

  private async trainPersonalModel(): Promise<void> {
    const api = vscodeApi();
    const acceptedExamples = (profile: StoredProfile): StoredExample[] => profile.examples.filter((example) => example.provenance === "teaching" || example.provenance === "confirmed" || example.provenance === "corrected");
    const compatible = this.profiles.filter((profile) => profile.modelId === this.provider.manifest.modelId);
    const eligibleHead = compatible.filter((profile) => {
      const examples = acceptedExamples(profile);
      return examples.length >= 20 && new Set(examples.map((example) => example.sessionId)).size >= 3;
    });
    const eligibleLora = compatible.filter((profile) => {
      const examples = acceptedExamples(profile);
      return examples.length >= 50 && new Set(examples.map((example) => example.sessionId)).size >= 5 && profile.modelId === SIGNREP_MODEL_ID;
    });
    if (eligibleHead.length === 0) { void api.window.showInformationMessage("Renown: keep using and confirming signs. A personal head becomes eligible at 20 confirmed clips per rag across three sessions."); return; }
    const examples: PersonalTrainingExample[] = eligibleHead.flatMap((profile) => acceptedExamples(profile).map((example) => ({ rag: profile.rag, embedding: example.embedding, sessionId: example.sessionId, occurredAt: example.occurredAt })));
    const split = splitExamplesBySession(examples);
    if (split.train.length === 0 || split.validation.length === 0 || split.test.length === 0) { void api.window.showInformationMessage("Renown: at least three complete recording sessions are needed so training, validation, and test data never leak across sessions."); return; }
    const modelId = `${this.provider.manifest.modelId}-personal-${Date.now()}`;
    const head = calibratePersonalHead(trainCentroidHead(this.provider.manifest.modelId, split.train, modelId), split.validation);
    if (head.weights.length !== eligibleHead.length) { void api.window.showInformationMessage("Renown: every eligible rag needs at least one example in the older training sessions before a personal head can be evaluated."); return; }
    const validation = evaluateHead(head, split.validation);
    const test = evaluateHead(head, split.test);
    const previous = this.personalHead?.baseModelId === head.baseModelId ? this.personalHead : null;
    const previousTest = previous === null ? null : evaluateHead(previous, split.test);
    const digitAccuracy = leaveOneOutMetrics(this.compatibleProfiles(this.digitProfiles)).top1;
    const archive = await this.archive();
    const observedErrorRate = archive.automaticInsertionErrorsPer30Minutes();
    const recallLoss = maximumRecallLoss(test, previousTest);
    const promoted = test.top1 > (previousTest?.top1 ?? 0)
      && test.top5 >= 0.99
      && digitAccuracy >= 0.98
      && recallLoss <= 0.05
      && observedErrorRate < 1;
    const modelDirectory = join(this.context.globalStorageUri.fsPath, "models", "personal", modelId);
    mkdirSync(modelDirectory, { recursive: true, mode: 0o700 });
    const headPath = join(modelDirectory, "head.json");
    writeFileSync(headPath, `${JSON.stringify(head)}\n`, { encoding: "utf8", mode: 0o600 });
    const manifest: ModelManifest = {
      ...this.provider.manifest,
      modelId,
      installedAt: new Date().toISOString(),
      trainingSnapshot: head.datasetSnapshot,
      metrics: {
        validationTop1: validation.top1,
        validationTop5: validation.top5,
        testTop1: test.top1,
        testTop5: test.top5,
        digitAccuracy,
        maximumRagRecallLoss: recallLoss,
        falseAutomaticInsertionsPer30Minutes: Number.isFinite(observedErrorRate) ? observedErrorRate : Number.MAX_SAFE_INTEGER,
        eligibleRags: eligibleHead.length,
        loraEligibleRags: eligibleLora.length,
        promoted: promoted ? 1 : 0,
      },
      priorModelId: previous?.modelId ?? this.provider.manifest.modelId,
    };
    writeFileSync(join(modelDirectory, "model-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    archive.appendModel(manifest, this.session?.sessionId);
    if (promoted) { await this.context.globalState.update(ACTIVE_PERSONAL_HEAD_KEY, headPath); this.personalHead = head; }
    void api.window.showInformationMessage(`Renown: trained and evaluated a session-separated personal head for ${String(eligibleHead.length)} rag(s); it was ${promoted ? "promoted" : "kept as a candidate because a promotion gate did not pass"}. ${eligibleLora.length > 0 ? `${String(eligibleLora.length)} rag(s) meet the data threshold for local LoRA fine-tuning.` : "More cross-session confirmations are needed before LoRA fine-tuning."}`);
  }

  private async exportArchive(encryptedBackup: boolean): Promise<void> {
    const api = vscodeApi();
    const selected = await api.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: encryptedBackup ? "Back up encrypted archive here" : "Export dataset manifest here" });
    const destination = selected?.[0]?.fsPath;
    if (destination === undefined) return;
    const archive = await this.archive();
    if (encryptedBackup) {
      const passphrase = await api.window.showInputBox({ prompt: "Create a recovery passphrase for this encrypted backup", password: true, ignoreFocusOut: true, validateInput: (value) => value.length < 12 ? "Use at least 12 characters." : undefined });
      if (passphrase === undefined) return;
      archive.backupEncrypted(join(destination, `renown-asl-backup-${Date.now()}`), passphrase);
    } else await archive.exportDecryptedDataset(join(destination, `renown-asl-dataset-${Date.now()}`));
    void api.window.showInformationMessage(`Renown: ${encryptedBackup ? "encrypted backup" : "decrypted private dataset"} exported.`);
  }

  private async moveArchive(): Promise<void> {
    const api = vscodeApi();
    if (this.child !== null) { void api.window.showWarningMessage("Stop Renown input before moving its archive."); return; }
    const selected = await api.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: "Move the Renown archive here" });
    const parent = selected?.[0]?.fsPath;
    if (parent === undefined) return;
    const current = await this.archive();
    const destination = resolve(parent, "renown-sign-archive");
    if (existsSync(destination)) { void api.window.showErrorMessage("Renown: that destination already contains a renown-sign-archive folder."); return; }
    cpSync(current.root, destination, { recursive: true, force: false });
    await this.context.globalState.update(ARCHIVE_ROOT_KEY, destination);
    this.archiveValue = null;
    void api.window.showInformationMessage("Renown: future recordings will use the relocated archive. The original was retained as a safety backup.");
  }

  private async purgeArchive(): Promise<void> {
    const api = vscodeApi();
    if (this.child !== null) { void api.window.showWarningMessage("Stop Renown input before purging recordings."); return; }
    const confirmed = await api.window.showWarningMessage("Permanently delete every Renown camera and microphone recording? This cannot be undone.", { modal: true }, "Purge all recordings");
    if (confirmed !== "Purge all recordings") return;
    (await this.archive()).purge();
    void api.window.showInformationMessage("Renown: all archived recordings and event history were permanently removed. Taught sign profiles were retained.");
  }

  private send(command: Record<string, unknown>): void { if (!this.ready) this.pendingCommands.push(command); else this.writeNow(command); }
  private writeNow(command: Record<string, unknown>): void { if (this.child?.stdin.writable === true) this.child.stdin.write(`${JSON.stringify(command)}\n`); }

  async shutdown(): Promise<void> {
    if (this.child === null) { await this.restoreRecordingTheme(); return; }
    await new Promise<void>((resolvePromise) => {
      let settled = false;
      const resolveOnce = () => { if (!settled) { settled = true; resolvePromise(); } };
      this.shutdownWaiters.push(resolveOnce);
      this.stop();
      setTimeout(resolveOnce, 8_000);
    });
  }

  dispose(): void {
    this.provider.dispose();
    void this.shutdown();
  }
}

function cosineForTeaching(embedding: readonly number[], prior: readonly (readonly number[])[]): number {
  if (prior.length === 0 || embedding.length === 0) return -1;
  return Math.max(...prior.map((candidate) => {
    if (candidate.length !== embedding.length) return -1;
    const leftNorm = Math.sqrt(embedding.reduce((sum, value) => sum + value * value, 0));
    const rightNorm = Math.sqrt(candidate.reduce((sum, value) => sum + value * value, 0));
    return leftNorm === 0 || rightNorm === 0 ? -1 : embedding.reduce((sum, value, index) => sum + value * (candidate[index] ?? 0), 0) / (leftNorm * rightNorm);
  }));
}

export function leaveOneOutMetrics(profiles: readonly RagPrototype[]): { readonly top1: number; readonly top5: number } {
  let total = 0;
  let top1 = 0;
  let top5 = 0;
  for (const profile of profiles) {
    for (const embedding of profile.embeddings) {
      const candidates = profiles.map((candidate) => ({ rag: candidate.rag, score: cosineForTeaching(embedding, candidate.rag === profile.rag ? candidate.embeddings.filter((item) => item !== embedding) : candidate.embeddings) })).sort((left, right) => right.score - left.score);
      if (candidates.length === 0) continue;
      total++;
      if (candidates[0]?.rag === profile.rag) top1++;
      if (candidates.slice(0, 5).some((candidate) => candidate.rag === profile.rag)) top5++;
    }
  }
  return { top1: total === 0 ? 0 : top1 / total, top5: total === 0 ? 0 : top5 / total };
}

export function installMultimodalInput(context: vscode.ExtensionContext, options: MultimodalHostOptions): MultimodalInput | null {
  const api = vscodeApi();
  if (process.platform !== "darwin" || typeof api.window.showQuickPick !== "function" || context.globalStorageUri === undefined || context.globalState === undefined || context.secrets === undefined) return null;
  return new MultimodalController(context, options);
}
