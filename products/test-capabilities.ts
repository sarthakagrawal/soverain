import { createServer } from "node:net";
import { resolve } from "node:path";
import {
  WINNOW_SETUP_COMMAND,
  inspectWinnowSourceAdapter,
} from "./winnow/src/adapter-capability.ts";

export {
  WINNOW_SETUP_COMMAND,
  WINNOW_SOURCE_ADAPTER,
  inspectWinnowSourceAdapter,
  winnowSourceAdapterPresent,
  type SourceAdapterProbeRunner,
} from "./winnow/src/adapter-capability.ts";

export interface TestCapability {
  readonly available: boolean;
  readonly detail: string;
}

const repositoryRoot = resolve(import.meta.dir, "..");
const configuredWinnowPython = process.env.WINNOW_PYTHON;
export const winnowSourceAdapterCapability: TestCapability = inspectWinnowSourceAdapter(repositoryRoot, configuredWinnowPython);

export function winnowSourceAdapterSkipReason(subject: string): string {
  return `{<${subject} skipped because the Winnow source adapter is unavailable (${winnowSourceAdapterCapability.detail}); run \`${WINNOW_SETUP_COMMAND}\`. ^skip ^reason ^build-prerequisite>}`;
}

/** {<A product integration test may bind loopback only after this real listener probe succeeds. Refusal is a lane capability result, never evidence that the product boundary passed. ^contract ^test-capability ^loopback>} */
async function probeLoopback(): Promise<TestCapability> {
  return await new Promise<TestCapability>((resolve) => {
    const server = createServer();
    let settled = false;
    const finish = (result: TestCapability): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const timeout = setTimeout(() => {
      if (server.listening) server.close();
      finish({ available: false, detail: "listener probe timed out" });
    }, 2_000);
    server.unref();
    server.once("error", (error: NodeJS.ErrnoException) => {
      finish({ available: false, detail: error.code ?? error.message });
    });
    server.listen(0, "127.0.0.1", () => {
      server.close((error) => {
        finish(error === undefined
          ? { available: true, detail: "available" }
          : { available: false, detail: error.message });
      });
    });
  });
}

export const loopbackCapability = await probeLoopback();

export function loopbackSkipReason(subject: string): string {
  return `{<${subject} skipped because this test lane cannot bind a loopback listener (${loopbackCapability.detail}); rerun in a lane that permits 127.0.0.1 listeners. ^skip ^reason ^loopback-capability>}`;
}
