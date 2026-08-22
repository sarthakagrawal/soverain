import { realHost, type HostApi } from "./host.js";

export interface SvrnExtension {
  queue(): readonly unknown[];
  propagate(dryRun: boolean): Promise<unknown>;
  config(): unknown;
}

export async function activate(_context: { subscriptions: { push(...items: unknown[]): unknown } }, _host: HostApi = realHost()): Promise<SvrnExtension> {
  throw new Error("not implemented: activate");
}
