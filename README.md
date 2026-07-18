# Soverain
## Overview
Soverain is an open source stack of 5 composable primitives that attempt to generalize best-practices from traditional software engineering to computer based knowledge work. The system can be used with or without modern LLM systems, including frontier AI providers and local AI setups. All data stays local by default. 

The 5 primitives can be called as libraries into individual pieces of software, run as individual background services to enforce invariants for computer based knowledge work, or used as a single composed application to create higher levels of control and oversight over your work. 

## Motivation
As of July 2, 2026, the rate of progress of frontier AI models has rapidly eclipsed the world's expectations of what machines can do. Soverain takes as given that the potential capability of machines is unbounded and trivially exceeds the capacity of the present day global economy. While many ask: "what can machines do?", we ask a better question: "what should machines do?" In the words of arguably the greatest writer of the 20th century — with great power comes great responsibility.

These primitives are a first-pass attempt to democratize the institutionalize knowledge of 80th percentile software product teams: isolation & containment (harkness), provenance & history (writ), synchronizaton & collaboration (taro), agent memory and standard operating procedures (memore), automation & refactoring (sprint).

## Quickstart
Soverain is built for Linux in Rust and TypeScript. All user interaction is through TypeScript files. Install Soverain through the package manager of your choice. All work with Soverain is done in TypeScript. Low level utilities are built in Rust.

On Linux only, to install Soverain and run the 5 primitives on your system as 24/7 background daemons:
```bash 
npm install soverain
sudo soverain
```

On Mac, Windows, and Linux, to install Soverain and set up a folder where you can customize your personal setup:
```bash 
npm install soverain
soverain init <target-directory>
```

By default, Soverain init will name your personal settings folder "sva" and create it with standard defaults at your root folder "~/sva". "soverain init" and "sudo soverain" both install the soverain system at ~/.soverain.

**Note:** Linux users seeking to run the harkness daemon, you can only control file visibility and access to users (AI models, automated services, or human users) when their access excludes both the .soverain install folder and the "sva" folder. Otherwise, the user can modify the access controls established in sva or the background system in .soverain.

## Harkness
Harkness extends the TypeScript validator "ArkType" to transform file access control into a type assignment. The goal of Harkness is to provide the interface to define "agents" in terms of what they can see and do on a computer or individual workspace, and infrastructure to enforce those definitions. A Harkness "agent" is a vanilla TypeScript file.

### Quickstart 
Create your first agent:
```typescript
import { agent } from "harkness"

// Builder is repo-agnostic — paths are relative to whatever workspace it runs in
const Builder = agent({
	// what the agent can see — globs compose with ArkType's union syntax
	see: "src/**/*.{ts,tsx} | test/** | package.json | tsconfig.json",
	// what it can modify
	edit: "src/**/*.{ts,tsx}",
	// what it can create
	create: "test/**/*.test.ts",
	// what it can execute
	exec: "'bun test' | 'bun run build'",
})
```

Like any ArkType type, Harkness agents follow normal set operations — agents can be the unions, intersections, or exclusions of other agents. A workspace is just another agent, so scoping is intersection:
```typescript
// an agent whose entire definition is "may operate inside ~/sva"
const Sva = agent({ workspace: "~/sva" })

// Builder, scoped to the sva workspace
const SvaBuilder = Builder.and(Sva)

const Reviewer = agent({
	see: "src/** | docs/**",
	edit: "never",
})

const Maintainer = Builder.or(Reviewer)      // union: everything either agent may do
const Auditor = Builder.and(Reviewer)        // intersection: only what both allow
const Sandboxed = SvaBuilder.exclude(        // exclusion: SvaBuilder, minus secrets
	agent({ see: ".env* | secrets/**" })
)
```

Harkness is built to be safe-by-default. 
```typescript
// Builder declares globs but no workspace, so every check fails closed
Builder.allows("src/index.ts")     // false — no workspace in scope
SvaBuilder.allows("src/index.ts")  // true — resolved against ~/sva
```
But, defaults can be changed.
```typescript
import { AgentType } from "harkness"

// AgentType is an ordinary type definition — override one default, keep the rest
export const agent = AgentType.merge({ workspace: "~" })
```

## Writ
Writ extends the version control system "git" to apply to computer based knowledge work that can be expressed as text.