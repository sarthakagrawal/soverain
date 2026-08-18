/**
 * Single extension-host seam for the external LSP client runtime.
 *
 * Keeping the re-export local lets hermetic claim suites replace this one
 * dependency without loading vscode-languageclient's complete VS Code API
 * adapter. Production and the packaged bundle still receive the exact same
 * LanguageClient and TransportKind exports.
 */
export { LanguageClient, TransportKind } from "vscode-languageclient/node";
