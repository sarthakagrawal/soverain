## reading notes
cromag and inpaste are below, bundled into a single proposal from which they can be factored out and composed to make "cromagic"

## overview
cromag is a version of chromatic that optimizes for a developer's ability to convert by being extremely accessible/built for individuals. built on renown -- you can allow people to bring their personal cromag set ups, or build your own in. cromag is a renown-native build on top of CSS and HTML.

inpaste — INP (interaction to next paste) and AST (abstract syntax tree). inpaste reconceptualizes what a web document is into an AST that has different representations per user, as opposed to a single thing that is provided. this will make user interactions way faster. building in this way also makes accessibility easier, since it makes the abstract syntax tree first class and representations can be generated off of it
* composes with cromag and beats JavaScript as the way you can create interactive representations on the internet. 
* name? In painting, the standard modern form _impaste_ refers to applying oil paint or pigment heavily and thickly onto a canvas so the brush or palette-knife marks remain visible and raised in relief.

cromagic ——> cromag, but people are constantly creating their own palettes (color palettes, but also tasting palettes, visual palettes, ideological palettes) so that cromag "just works" immediately for any user. makes inpaste native of course.


## proposal
Technical Specification: Decoupled Semantic-Projection Architecture (Cromag / Cromagic)  
1. Problem Statement  
Modern client-side data presentations and interfaces face an irreconcilable tension between representational clarity and runtime latency:  

2. The Object Model & GC Tax: Standard web architectures treat data as rich JavaScript objects and UI as a direct tree projection of state (‭

$\text{UI} = f(\text{state})$

‬‭‬‭‬‭‬‭‬). Operating on 10,000–500,000 entities requires allocating transform arrays, intermediate filtering slices, and DOM/VNode instances. Under continuous user input (drags, scrubs, zooms), heap allocation churn triggers Garbage Collection (GC) pauses (50–150ms), blocking the main thread and destroying Interaction to Next Paint (INP).  
2. The AST-to-Runtime Semantic Disconnect: Compilers (Babel, SWC) reduce source code to an Abstract Syntax Tree (AST), but this static understanding is lost at runtime. The browser must continuously re-evaluate, layout, and repaint components without preserving the underlying mathematical structure of the data pipeline.  
    
3. Cognitive Overhead in Presentation: Existing styling mechanisms (CSS) are purely decorative; they lack semantic awareness of user cognitive load, conversion intent (CRO), and perceptual hierarchy.  
    

4. The Solution Architecture  
We decouple the application into two strictly separated systems communicating through zero-allocation byte vectors:  

```
┌────────────────────────────────────────────────────────────────────────┐│                        CROMAG (The Primitive)                          ││                                                                        ││   Semantic Layer (Continuous Memory DAG)                               ││   • TypedArray Ring Buffers (Zero GC churn)                            ││   • Reverse-mode propagation of small deltas (1–256 bytes)             ││   • Spatial Index / Bounding Volume Hierarchy in Linear Wasm Memory    │└───────────────────────────────────┬────────────────────────────────────┘                                    │ (Spatial/Visual Bridge: 4ms budget)                                    ▼┌────────────────────────────────────────────────────────────────────────┐│                       CROMAGIC (The Toolchain)                         ││                                                                        ││   Projection Layer (Static DOM Pool & CSS Compositor)                  ││   • Fixed pool of N DOM slots (N = visual capacity, e.g., 500 nodes)   ││   • Dynamic binding via CSS Typed OM / GPU Transforms / Compositor     ││   • Native Attention & Conversion Rate Optimization (CRO) primitives   │└────────────────────────────────────────────────────────────────────────┘
```

  

- Cromag (The Semantic Primitive): A deterministic, flat-memory computational dataflow graph (DAG). It caches intermediate pipeline states as continuous buffers, updating visual representations through local gradient-like backward-propagated deltas.  
    
- Cromagic (The Projection Toolchain): A compiler and runtime that enforces an unchanging, static DOM projection pool. It bypasses the standard CSS/layout engine by driving spatial changes, visibility, and attention weights directly on the GPU compositor thread using CSS Custom Properties and hardware-accelerated transforms.  
    

3. Necessary and Sufficient Subproblems & Solutions  
To achieve instant sub-8ms INP and radical rendering efficiency over large datasets, the following set of subproblems is strictly necessary and sufficient.  
Subproblem A: Zero-Allocation Intermediate State Caching  

- Requirement: Must update arbitrary transform pipelines without triggering V8 heap allocations during interaction loops (maintaining stable memory during 60–120fps input events).  
    
- Current Solution:  
    ⚬ Storage of tabular/relational entities inside contiguous `ArrayBuffers` (struct-of-arrays memory layout).  
    ⚬ Delta updates limited to 1–256 byte control payloads (e.g., filter ranges, bitmasks, scale floats).  
    ⚬ Intermediate transform nodes retain pre-allocated typed arrays (e.g., `Float32Array`, `Uint32Array`).  
    
- Competitive Comparison:  
    ⚬ _Status Quo (D3.js / Redux / Plain JS):_ Chains `.filter()`, `.map()`, and `.reduce()`, creating temporary array instances at each stage that trigger GC sweeps.  
    ⚬ _Why Cromag is Better:_ Transforms operate entirely in-place over pre-allocated memory pools. Memory consumption remains completely flat during live interactions.  
    

Subproblem B: Backward-Propagated Dependency Evaluation (Dataflow DAG)  

- Requirement: Changing an upstream parameter (e.g., a filter slider) must only re-evaluate the direct downstream lineage without rebuilding the global visualization state.  
    
- Current Solution:  
    ⚬ A directed acyclic dependency graph that stores intermediate execution activations (analogous to forward passes in neural networks).  
    ⚬ On input change, the engine identifies the closest upstream cached intermediate node and applies a localized update pass, propagating only the delta rather than recalculating the base dataset.  
    
- Competitive Comparison:  
    ⚬ _Status Quo (Vega / Observable Plot):_ While Vega implements a reactive dataflow graph, it runs on standard JavaScript objects and dynamic event pulses, which suffer from object encapsulation overhead and thread contention under heavy datasets.  
    ⚬ _Why Cromag is Better:_ Intermediate states are treated as raw memory buffers; lineage invalidation is evaluated using fast bitmask operations rather than dynamic object dispatch.  
    

Subproblem C: Constant-Size DOM Pool Projection  

- Requirement: The DOM size must be ‭

$O(1)$

‬‭‬‭‬‭‬ relative to dataset size ‭

$M$

‬, bound strictly by the visual resolution ‭

$N$

‬ of the human eye's viewport (‭

$N \ll M$

‬‭‬).  
- Current Solution:  
    ⚬ HTML Immutability: A static pool of ‭

$N$

‬ DOM elements (e.g., 500 nodes) is created at mount time. Nodes are never created, destroyed, or appended.  
⚬ Compositor Projection: Data values from the semantic layer map directly to hardware-accelerated CSS primitives (`transform: translate3d(...)`, `opacity`, `scale`).  
- Competitive Comparison:  
    ⚬ _Status Quo (React / Vue / Svelte 5 Virtual DOM or Hydration):_ Maintain component lifecycles, mounting/unmounting elements or toggling conditional DOM nodes, causing DOM mutations and triggering browser Style/Layout recalculations.  
    ⚬ _Why Cromagic is Better:_ HTML nodes act purely as unmanaged display registers. Style updates bypass layout and trigger the browser's GPU compositor pipeline directly.  
    

Subproblem D: Sub-4ms Spatial Index Mapping  

- Requirement: When filtering 500,000 semantic rows down to 500 visible slots, the selection of _which_ entries occupy the projection slots must complete within a 4ms compute budget to stay under the 16ms frame deadline.  
    
- Current Solution:  
    ⚬ Linear memory Linear Quadtree / Bounding Volume Hierarchy (BVH) built inside WebAssembly.  
    ⚬ Fast bitfield filtering across integer buffers using SIMD instructions.  
    
- Competitive Comparison:  
    ⚬ _Status Quo (Deck.gl / Leaflet / Flatbush):_ WebGL-based visualization frameworks keep everything on the GPU, but sacrifice standard HTML accessibility (ARIA), CSS responsiveness, and native text rendering.  
    ⚬ _Why Cromagic is Better:_ Keeps the mathematical index hyper-efficient in Wasm memory while retaining the ability to target native, accessible HTML/CSS elements for the final projection.  
    

Subproblem E: Semantic Attention & CRO Styling Primitives  

- Requirement: The language must prevent cognitive clutter by dynamically controlling visual weight, readability, and conversion paths based on interaction state.  
    
- Current Solution:  
    ⚬ Cromagic introduces layout constraints based on cognitive load budgets (e.g., dynamic contrast adjustment, automated visual isolation tokens, and native variant declarations directly in the styling grammar).  
    
- Competitive Comparison:  
    ⚬ _Status Quo (Tailwind / Vanilla CSS):_ Completely agnostic to user comprehension or conversion intent; styling rules are purely cosmetic and cannot balance contrast or attention load dynamically based on data state.  
    ⚬ _Why Cromagic is Better:_ Merges CRO best practices directly into the presentation syntax, eliminating external A/B testing scripts that cause layout shifts (CLS).  
    

4. Emergent Subproblems (Intersections & New Challenges)  
When combining the sub-solutions above, several secondary architectural bottlenecks arise:  
5. The Dynamic Topology Problem  

- The Challenge: While continuous parameter adjustments (sliding a scalar) work seamlessly via reverse-mode deltas, discrete structural changes (e.g., transforming a Scatterplot into a Hierarchical Sunburst) fundamentally alter the DAG topology, invalidating the cached intermediate buffers.  
    
- Current State: _Unsolved / Incomplete._  
    
- Planned Resolution: A JIT topology re-compiler that builds pre-warmed buffer pools for each intended layout family and transitions between them via matrix interpolation.  
    

2. The DOM-to-Semantic Backpressure Bottleneck  

- The Challenge: When the projection layer contains only 500 slots, but the user performs a high-speed scrub, mapping events back to the semantic layer can create an event-queue backup on the JavaScript main thread.  
    
- Current State: _Partially solved_ using an off-main-thread Web Worker architecture; user inputs are piped directly via `SharedArrayBuffer` to avoid main-thread input delays.  
    

5. Architectural Accounting: Complete vs. Non-Existent  

|Component|Status|Implementation Details|
|---|---|---|
|TypedArray Buffer Storage|Complete|Contiguous struct-of-arrays memory management to avoid GC allocation during interaction loops.|
|Static HTML Pool Manager|Complete|O(1) fixed-node display slots mapped to viewport capacity.|
|CSS Compositor Binding|Complete|Hardware-accelerated transformation via CSS Custom Properties and translate3d.|
|DAG Intermediate Caching|In Progress|Continuous scalar-based backward propagation works; non-linear reductions (e.g., dynamic medians, clustering) require optimization.|
|Wasm SIMD Spatial Index|In Progress|Prototyped in WebAssembly; needs generalized integration with the Cromag semantic dataflow compiler.|
|Cromagic Language Parser & AST|Conceptual / Pre-Alpha|Grammars defining CRO tokens, cognitive load thresholds, and attention-weight constraints exist only as specifications; compiler pipeline is not yet finalized.|
|Dynamic Topology Re-compiler|Non-Existent|Switching arbitrary visualization archetypes at runtime currently requires cold teardown and re-initialization of memory buffers.|

  
6. Synthesis  
By structuring the semantic layer as an in-memory computational graph operating on contiguous byte buffers (Cromag) and the projection layer as an immutable pool of GPU-driven presentation slots (Cromagic), this specification eliminates the primary architectural bottlenecks that throttle high-scale data experiences on the modern web.  
It matches the raw speed and zero-allocation characteristics of machine learning compute graphs while preserving the composability, accessibility, and declarative style model native to the browser.