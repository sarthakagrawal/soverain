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
Harkness extends the TypeScript validator "ArkType" to transform file access control into a type assignment. The goal of Harkness is to provide the interface to define "agents" in terms of what they can see and do on a computer or individual workspace, and infrastructure to enforce those definitions.

A Harkness "agent" is a vanilla TypeScript file.

### Quickstart 
Create your first agent:
```typescript
import { agent } from "harkness"

// Builder is repo-agnostic — paths are relative to whatever workspace it runs in
const Builder = agent({
	// what the agent can see — globs compose with ArkType's union syntax
	see: "src/**/*.{ts,tsx} | test/** | package.json | tsconfig.json",
	// what it can modify
	write: "src/**/*.{ts,tsx}",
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
	write: "never",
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
Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.

Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.

### Quickstart
Track your first few writings:
```bash
writ "my_personal_essay.txt" # track a single personal essay
writ "~/poetry" # track an old folder named "poetry" at the home directory as a 'desk'
writ "~/dev/new_search_engine" # track the entire folder named "new-search-engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new-search-engine".
# no other sibling folders adjacent to "new-search-engine" contained in dev will be tracked
```
Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 

You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
```bash
writ desk -today # show all writings modified today
# ~/creative_writing/essays/my-personal-essay.txt
# ~/dev/new_search_engine/README.md
# ~/dev/new_search_engine/dist/index.html
# ~/dev/new_search_engine/src/index.ts
# ~/dev/new_search_engine/package.json
# ~/dev/new_search_engine/tsconfig.json
writ desk -0102003 # show all writings from January 02, 2003
#
writ desk poetry # show all writings in the desk poetry
# ~/poetry/how_much_wood_really.scriv
# ~/poetry/is_the_bird_still_singing.docx
writ desk dev # show all writings in dev
# ~/dev/new_search_engine/README.md
# ~/dev/new_search_engine/dist/index.html
# ~/dev/new_search_engine/src/index.ts
# ~/dev/new_search_engine/package.json
# ~/dev/new_search_engine/tsconfig.json
# NOTE: dev may have other directories beyond new_search_engine, but they are not tracked.
```
You can pass in commands that must be compiled as flags, like a specific date into a unix timestamp that can be run in the machine, or a natural language date that must be calculated against your local timezone. You can also pass in the name of any desk as a variable. Folder names automatically become desks.

You can also define your own desks as TypeScript types through the writ package:
```TypeScript 
import { desk } from "writ"

// define a desk that contains only files that have not been looked at in 24 hours
const Cold = desk({
	writings: "**/*",
	// natural language dates compile against your local timezone, same as flags
	lastOpened: "before '24 hours ago'",
})

// define a desk that contains only TypeScript files failing tests also tracked by writ  
const RedTests = desk({
	writings: "**/*.{ts,tsx}",
	tests: "'failing'",
})
```

Desks are more than just views. Desks define how a set of files should be measured and tracked.
```TypeScript
// require git commits in a desk to define the nature of change (feature addition, bug fix, documentation change).
const Accountable = desk({
	writings: "~/dev/**",
	commit: {
		change: "'feature' | 'fix' | 'docs'",
	},
})

// require git commits in a desk that make a feature addition or bug fix as describe above to always include a documentation change
const Documented = Accountable.narrow((commit) =>
	commit.change === "docs" || commit.touches("docs/** | **/*.md")
)
```

If desks are ArkType types defining a collection of arbitrary text-based files managed through Writ, and agents are ArkType types definining arbitrary permissions for arbitrary computer and human users managed through Harkness, do they compose?

This isn't amateur hour:
```TypeScript
import { agent } from "harkness"
// writ codegens the "writ/desks" module from your library — every desk,
// whether auto-created from a folder name or defined in TypeScript,
// becomes an importable, typechecked identifier, regenerated as desks change
import { poetry, RedTests } from "writ/desks"

// define a Harkness agent's workspace as the poetry folder
// a bare desk is shorthand for { workspace: desk }
const Poet = agent(poetry)

Poet.allows("~/poetry/is_the_bird_still_singing.docx")  // true
Poet.allows("~/dev/new_search_engine/src/index.ts")     // false — outside the desk

// any desk type works as a workspace — here an agent whose entire world
// is TypeScript files currently failing tests. agent(desk, config) scopes
// the config's permissions to the desk
const Fixer = agent(RedTests, {
	see: "**/*.{ts,tsx}",
	write: "**/*.{ts,tsx}",
})
```

Because writ runs git under the hood, you can use standard git commands in any folder you run Writ on.
```bash
cd ~/dev/new_search_engine
git status
# On branch main
# nothing to commit, working tree clean

# set upstream remote to be at GitHub
git remote add origin git@github.com:you/new_search_engine.git
# push local git repo to GitHub
git push -u origin main
``` 

Writ defaults to several best practices to make accountability painless. But no pain no gain, and defaults are just rules. Rules are made in anticipation of non-compliance, and we provide the following:
```bash
# modify writ to never track .txt files
writ config track --never "**/*.txt"
# modify writ to always ask before tracking .md files
writ config track --ask "**/*.md"
# modify writ to never track files in the directory about your secret crush
writ config track --never "~/journal/do_not_open/**"
# modify writ to track all environment and secret files in a desk called "!danger_secrets", regardless of other requirements
writ config track --always --desk '!danger_secrets' "**/.env* | **/secrets/** | **/*.pem"
```