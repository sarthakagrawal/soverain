{<Security Atlas ^product>}

{<A local personal security application for US residents. ^purpose>}

{<Private records use encrypted nested Renown. ^invariant>}

{<Read {<records/recovery-guide.rn ^guide>} and {<records/revision-seven.rn ^evidence>} before using sensitive records. ^constraint>}

{<Set SOVERAIN2_ROOT from Fleet before building or launching. ^contract>}

```sh
bun install --frozen-lockfile --ignore-scripts
bun run typecheck
bun test test
bun run build:web
bun run native
./launch.command
```

{<The local development bundle requires this canonical checkout and Bun 1.3.10. ^constraint>}

{<Private advice, administrator changes and biometrics remain gated pending qualification. ^blocked-by>}
