# Shore clean-checkout demo

From the repository root in a dependency-installed clean checkout:

```sh
bunx tsc -b packages/writ-core packages/sprint-core products/shore --pretty false
bun products/shore/demos/all.ts
```

The executable runs the five builds in order and prints one `PASS` line for each:

1. Shoreline — consent, desk isolation, and packet privacy.
2. Soundings — exact-span joins and coverage limits.
3. Sealed Reading — Sprint verification, scoring, bets, and sealing.
4. Hearing — immutable correction, evidence challenge, and trusted-reader exchange.
5. Tide Table — version lineage, review causes, and compatible calibration.

It uses only temporary Writ libraries and removes them after the run. A final
`SHORE END-TO-END DEMO: PASS` line is the executable acceptance marker.
