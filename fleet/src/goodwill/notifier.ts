import { spawnSync } from "node:child_process";
import type { FleetDecisionPacket } from "./decisions.ts";

export interface GoodwillNotifier { notify(packet: FleetDecisionPacket, inboxUrl: string): void; }

function appleScriptString(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/[\r\n]+/g, " ")}"`;
}

export class SystemGoodwillNotifier implements GoodwillNotifier {
  notify(packet: FleetDecisionPacket, inboxUrl: string): void {
    if (process.platform !== "darwin") return;
    const script = `display notification ${appleScriptString(`${packet.question} Open ${inboxUrl}`)} with title ${appleScriptString("Soverain Fleet decision")}`;
    spawnSync("/usr/bin/osascript", ["-e", script], { encoding: "utf8", timeout: 5_000 });
  }
}
