# renown-agentd

`renown-agentd` is the external Node 24 broker for the optional Renown VS Code AI surface. It is deliberately not bundled into the extension host.

Local preview on the Mac:

```bash
export LM_STUDIO_API_KEY='…'
bun run renown-agent
```

The daemon listens on an owner-only Unix socket in the operating-system temporary directory. Set `RENOWN_AGENT_SOCKET` only when an operator needs a fixed socket path. It contacts only authenticated LM Studio at `127.0.0.1:1234`, requires both `local-math` and `local-writer` before every model call, and has no cloud or alternate-model fallback.

`local-preview` accepts explicit prompt, pasted, and approved selected text only. It has no corpus discovery, filesystem tool, identity persistence, or apply method.

`RENOWN_AGENT_MODE=certified-linux` is fail-closed. It reports unavailable until native Harkness, Writ mediation, Written enforcement, audit v2, checkpoints, revocation, and witness acknowledgement are all active.
