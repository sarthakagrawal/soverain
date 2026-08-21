The communication system of collaborating agents in Soverain is built on Renown. Renown is a typed superset of Markdown that allows tagging any sequence of characters in the underlying markdown document. 

1. A sequence can range from a single character to an entire document.
2. A tag is a series of words connected by hyphens (including a single word). It may reflect semantic content (tone, context), epistemological status (confidence level, source of knowledge, methodology), agent-assessment of value (criticality, centrality, uniqueness), or anything else.
3. Each tag may be modified by a single positive integer.
4. Tags are automatically considered to be sequences.
4. Sequences can be searched by assigned tags or first-level inherited tags. A sequence can be found by a tag it inherits from a sub-sequence, but it cannot be found from a tag modifying a tag that is assigned to or inherited by that sequence.

Renown does not conceive of a markdown document as a vector space, nor a collection of documents a user has a vector space. Our mathematical assumptions are (more) limited, our definitions deterministic, our power far greater (pun incoming).

A Renown file is a collection of sequences within human readable text. You can think of the non-sequence text in a Renown file as providing context for the sequences, like comments help contextualize functions. Sequences can be modified by tags, just like how functions can be modified by variables. Tags can be modified by their own tags, similar to how functions can accept functions as arguments.

**Renown is a functional programming language built from the ground-up in Markdown.** The Renown compiler (a first class citizen in a Soverain environment) maintains the definitions of tags and scalars for given tags outside any given Renown file. These definitions can be shared across a given directory, a given workspace, or your entire machine (for example, with a single Writ library). Any set of sequences in a Renown workspace, including sets of Renown files and any single sequence, can be evaluated 

Type theory has worked pretty well for us so far, so here we go:
2. Each tag defines an equivalence class —> two sequences are tag-equivalent if they belong to the same tag.
2. Each equivalence class can be stratified into an ordinal set on the basis of scalars (the positive integers that modify a sequence), such that all tag1 and tag2 sequences are all members of the tag equivalence class, and tag1 and tag2 sequences form their own equivalence classes as well. Scalars can be designed to be distributive for a given tag. This would mean that (tag4 - tag3) = tag1. For example, a sequence tagged with 80% confidence and another sequence tagged with 90% confidence supporting the same thesis could be structured to mean that the author is 10% more confident of accuracy of the second sequence.
3. Each tag can be conceived of as its own space, where the tag and its corresponding scalar are the origin for that space. Tags that tag that tag add dimensions to the vector space, and so on for tags on those tags.
4. Tags are shared across documents in a space where Renown is run. If you compile Renown through a system-wide Soverain install, you can have a unified base of tags and a collection of sequences for everything you write in Renown. You can also limit

Note1: Files have .rn extensions by convention, and compile to vanilla Markdown (.md) files, maintaining human readability of the underlying prose.
Note2: Renown does not try to calculate vectors to represent words or documents. Renown requires no machine learning, computer science, or statistics to use, although becomes more powerful with their respective tools.
Note3: If you want to structure your entire Renown corpus as vector space with an embedding model, you can. It's 2026. Ain't nobody got time to hold your hand.

### Quickstart
