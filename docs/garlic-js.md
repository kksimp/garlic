# Garlic's JavaScript engine

> **Non-normative.** Design notes for the JavaScript engine of Garlic, the
> web browser written in AIL. The code is `tools/garlic/js/`. It is a tool,
> not part of the AIL language, so its choices are recorded here, not in
> ADRs. Designer's decision (2026-10-20): write an in-house engine now,
> in parallel with the browser's text-mode milestone.

## Goal

Run the scripts of real pages inside Garlic, written entirely in AIL and from
the ECMAScript specification (ECMA-262), with every change a script makes to
the page visible in Garlic's page model, so that an agent can see what scripts
did.

## Slices

1. **Lexer and parser** (done): scripts to an ESTree-shaped tree.
2. **Interpreter** (done): values, objects with prototype chains, closures,
   `this`, `new`, classes, exceptions, destructuring, and the core built-ins
   (`Object`, `Function`, `Array`, `String`, `Number`, `Boolean`, `Math`,
   `JSON`, the `Error` types, `Map`, `Set`, `Date`, `RegExp`, `console`).
   It has a step limit like `ail run --max-steps`.
3. **DOM bindings** (done): a copy of Garlic's tree with the same node ids,
   nodes, elements, text, selectors, events (capture, bubble, `on...`
   handlers), timers on a virtual clock, forms, `location`, cookies,
   storage, `URL` and `URLSearchParams`. Every change a script makes is
   logged in order, and Garlic replays the log into its own tree
   (`tools/garlic/jsdom`).
4. **Generators, async functions and promises** (in progress): symbols,
   iterators, `Promise` with a microtask queue, generators (`yield`,
   `yield*`, `return`, `throw`), `async` functions and arrows, `await`,
   async generators, `for await`, and `for-of` that steps its iterator and
   closes it on `break`. A bytecode compiler runs hot code (see The interpreter).
5. **ES modules** (done): `import`/`export`, `import.meta`, `import()`,
   top-level `await`, JSON modules (`with {type: "json"}`), and
   `<script type="module">` with defer order, `nomodule`, and a module map
   keyed by URL.
6. **Web Workers** (dedicated, done): `new Worker(url, {name})` runs the
   script in an engine of its own on a real thread
   (`js/vm/workers.ail`, `jsdom/workers.ail`). The browser starts a pool of
   8 threads; the page and a worker swap only strings (a structured clone
   encoded as JSON), through a `Mutex` list each way and a token channel
   that lets an idle worker sleep. The window is woken by an external
   `worker` event, so a message shows at once. A worker has timers (on the
   real clock), `postMessage`, `close`, `fetch` (made by the page for it)
   and the clone types: primitives, BigInt, Date, RegExp, Map, Set, Error,
   ArrayBuffer and views, Blob and File, plain objects with cycles. Not yet:
   module workers, `importScripts`, buffer transfer, nested workers,
   `MessageChannel`, `SharedWorker`, service workers. Pool threads are
   spawned in `main` because the native subset cannot `spawn` from inside
   the browser's structs; a page that wants a ninth worker gets an `error`
   event. Check by hand: `ail run garlic.ail testdata/worker.html` shows
   "worker said ..." after a moment.
7. **Later**: BigInt, import maps.

## Layout

```
tools/garlic/js/
  main.ail          command line: --tokens, --ast [--loc], --check, --run, --test, --test262, --test-run
  suite.ail         runs the packed test262 parser tests
  syntax/           module `syntax`: lexer, tree, parser, dumps
    lex.ail         ECMA-262 §12 (lexical grammar)
    unicode.ail     ID_Start and ID_Continue ranges (Unicode 16.0)
    ast.ail         the tree
    parse.ail       §13-§16 (expressions, statements, functions, classes, scripts)
    dump.ail        ESTree JSON
    module.ail      the specifiers a module imports (for prefetching)
    text.ail        Number::toString and JSON string quoting
  vm/               module `vm`: the interpreter
    value.ail       values, properties, scopes, conversions that need no calls
    object.ail      [[Get]], [[Set]], keys, arrays and strings as objects
    interp.ail      statements, expressions, functions, classes
    builtins.ail    the global object, Object, Function, Map, Set, Math, ...
    array.ail       Array.prototype
    string.ail      String.prototype and Number.prototype
    numfmt.ail      toFixed, toPrecision, toExponential, toString(radix)
    modules.ail     module records, linking, evaluation, namespaces, import()
    jsmath.ail      exp, log, sin, atan, pow, ... (AIL's float has none)
    json.ail        JSON.parse and JSON.stringify
    regexp.ail      RegExp on std.regex
    date.ail        Date, in UTC
    inspect.ail     console.log's layout, as Node's util.inspect
    dom.ail         the DOM: nodes, the change log, selectors, events, timers, forms, location
    markup.ail      innerHTML: the hook to the browser's HTML parser, a fallback parser, the serialiser
    shadow.ail      shadow trees: attachShadow, shadowRoot, slots and their assignment
    url.ail         URL and URLSearchParams
    docimpl.ail     document.implementation and DOMParser: detached documents
    collections.ail HTMLCollection and HTMLFormControlsCollection
    streams.ail     ReadableStream, WritableStream, TransformStream (a JavaScript prelude)
    preludes.ail    the JavaScript preludes and pages' scripts parsed once per process, and WebGL installed on first touch
    props.ail       objects' property tables with shared shapes, and scopes' binding tables
    segmenter.ail   Intl.Segmenter: UAX #29 from std.unicode
  testdata/
    syntax/         NAME.js with NAME.ast (tree) or NAME.err (SyntaxError)
    tokens/         a lexer sample and its tokens
    test262-parser/ the tc39 parser tests, packed, with their licences
    run/            NAME.js with NAME.out, what Node printed
    page/           NAME.html with NAME.out, what Chromium printed
```

`tools/garlic/js` is the package `garlicjs` (`ail.pkg`): Garlic declares it as a
dependency and imports `garlicjs.vm` from `tools/garlic/jsdom`.

In Garlic (`tools/garlic/jsdom`, `load_doc` in `garlic.ail`), a page's
scripts run after it is parsed, with external scripts fetched first, a
budget of 1 s of virtual time, 50,000,000 steps and 10 s of running time
(docs/garlic-browser.md, "Time limit"), and the real time as the clock (the
recorded time when a load is recorded or replayed, `tools/jsbench.sh`). Their changes are replayed into Garlic's tree. A classic script a
script inserts (`fetch-script`, `Outcome.missing`) is fetched by the browser
and run with `Session.script`, which fires `load` or `error` on its element;
up to 64 per round, not counted against the 256 `fetch` replies. Once the
page has loaded, its timers run once a second and the page is laid out
again only when they changed the tree. A navigation a
script asks for, or else a `<meta http-equiv=refresh>` outside `<noscript>`,
is followed, up to 5 hops. `std.net.jar` (ADR 0638) is the cookie jar: cookies
from `Set-Cookie` and `document.cookie` are sent back by domain, path and
`Secure` (`SameSite` is in the jar; Garlic does not pass the initiating page
yet). `--no-js` skips scripts, and then a
refresh inside `<noscript>` is followed too.

Starting an engine runs the web APIs written in JavaScript (the preludes of
`netapi`, `webapi`, `streams`, `canvas2d`, `platform`, `mediaapi`, `workers`,
`esnext`). Each is parsed once per process (`vm.Preludes`, shared through the
worker `Pool` by pages, workers and tabs; pool thread 0 parses them at start,
last-run first, while the first page loads) and every engine runs the shared
tree. WebGL (a third of the start-up steps) is installed on first touch: its
17 globals are enumerable accessors in its place in key order, and the
canvas's `getContext` is a stand-in, until a script reads or writes one of
them or calls `getContext` (any kind). `typeof`, `in`, `for-in` and key order
match an eager install; only `Object.getOwnPropertyDescriptor` shows the
accessor before then. The install's steps are not the page's. On example.com
`script.run` went from about 110 ms to about 10-30 ms and `js.steps` from
9,307 to 2,143.

Pages' classic scripts and modules of 512 bytes or more are parsed once per
process too (`Preludes.script`, keyed by source text, classic and module
apart, the oldest dropped past 32 MB of source): a bundle in two script
elements, a reload or another tab reuses the tree. Code the engine writes to
deliver events (`run_script_once`) is not kept. A page loading one 600 KB
bundle twice: `script.run` 150 to 95 ms, peak RSS 106 to 85 MB.

```sh
./ail run tools/garlic/js --ast page.js          # ESTree JSON, one line
./ail run tools/garlic/js --ast --loc page.js    # with "loc":"LINE:COL" on each node
./ail run tools/garlic/js --check a.js b.js      # "ok" or the SyntaxError, per file
./ail run tools/garlic/js --tokens page.js       # LINE:COL KIND TEXT per token
./ail run tools/garlic/js --run [--max-steps N] page.js   # run it; console.log to stdout
./ail run tools/garlic/js --page page.html       # load a page: console, the body's HTML, navigations
```

## Design choices

**The parser drives the lexer.** Whether `/` starts a regular expression and
whether `}` resumes a template depend on the grammar (§12, goal symbols). The
parser pulls tokens one at a time, with one token of lookahead (rarely two),
and rescans a `/`, `/=` or `}` when it is at that point in the grammar. This is
exact, unlike tokenising first with the "previous token" heuristic. The
standalone `--tokens` dump still uses that heuristic, with a paren stack so
that `if (a) /re/` is read correctly. It is for inspection only.

**Covers become patterns.** `[a, b] = c`, `({a = 1} = o)` and `(a, {b}) => a`
are parsed as expressions and converted, following the spec's cover grammars
(§13.2.5, §13.15.1, §15.3). A shorthand `{a = 1}` is valid only once its object
becomes a pattern. Pending ones are kept on a list and reported as "Invalid
shorthand property initializer" if no conversion claims them.

**Parentheses are kept internally** as a `Paren` node, so `(a) = 1` (valid)
and `({a}) = 1` (invalid) can be told apart. The ESTree dump drops them.

**The first error stops the parse.** Every JavaScript engine reports one
`SyntaxError` per script (§16.1.6), and pages expect that. Messages follow
V8's wording, so agents and people see the text they already know.

**Early errors that need scopes are checked while parsing.** Each block,
function, `for` head, `switch` and `catch` gets a scope of `var`, lexical and
function names. A clash such as `let a; var a` is reported where it happens,
with the Annex B allowances: sloppy duplicate block functions,
`catch (e) { var e }`, and `for (var x = 1 in o)`.

**ESTree for the tree's JSON.** Most JavaScript tools share ESTree, so an
agent can read `--ast` output without learning a new schema. That is also what
let the parser be checked node for node against a reference parser.

**Source is Unicode scalars, not UTF-16.** AIL strings are UTF-8 and `char` is
a Unicode scalar value. A lone surrogate written as an escape (`"\uD800"`)
becomes U+FFFD, and a surrogate pair written as two escapes becomes one code
point. JavaScript's `length` and indexing count UTF-16 code units, so the
interpreter will need a string representation that can hold lone surrogates
and count in code units. That choice is open for slice 2. Pages almost never
contain lone surrogates.

**Identifiers use generated Unicode tables.** AIL's `is_alpha` doesn't cover
ID_Continue (combining marks, connector punctuation). `unicode.ail` holds the
ranges of ID_Start and ID_Continue above ASCII, generated from the Unicode
Character Database (Unicode licence, compatible with Apache 2.0), and looks
them up by binary search.

**Numbers print as JavaScript prints them.** `number_to_string` implements
Number::toString (§6.1.6.1.20) on top of AIL's shortest round-trip float
printing. The interpreter will use it too.

## The interpreter

**It walks the tree, and compiles hot code to bytecode.** Walking the tree
first gave a correct reference to test the compiler against, the way the
Rust interpreter is AIL's oracle (ADR 0032).

**The bytecode** (`vm/bytecode.ail` compiles, `vm/exec.ail` runs; on by
default, `--no-bytecode` turns it off). A function is compiled on its first
call, a script before it runs; what the compiler refuses runs on the tree
walker as before, so correctness never depends on it.
- *Instructions* are a flat `List[int]` (opcode, then operands) in a
  `ref BCode`, with constants, property names and inline caches beside it.
  Operands are registers of a frame: one shared `List[Value]` per run, a
  frame owning `[base, base + nregs)`.
- *Scopes are resolved when compiling.* A binding no nested function and no
  fallback reads lives in a register. A captured one lives in a slot of a
  scope `Env` made with a fixed layout, so it is read by (depth, index) with
  no name search, while the tree walker still finds it by name (the `Vars`
  keep names). A function made by compiled code keeps the compile-time chain
  of the scopes around it (`SChain`), so its free names resolve to slots
  too; what is beyond the chain (the global scope, a tree-walked parent) is
  looked up by name, globals through a cache. A leaf function makes no
  `Env` at all.
- *Calls between compiled functions*, and `new` of a compiled constructor,
  push a frame in the same loop: no native recursion, no argument list.
  The loop's state (registers, frames, the running frame) lives in the
  `Vm`'s `lv_` fields, read through `self`, so the dispatch loop carries
  only `pc` and `base`; a run inside a run (a built-in calling back)
  stacks its frame on the same registers and restores the state after.
  A waiting frame is a row of ints (`lv_fi`) and an entry in four lists,
  reused by the next call at that depth, so a call allocates nothing; a
  code's places and sizes are a row of `bc_meta`, read through `self`.
  Natives and tree-walked functions are called through `Vm.call`.
- *Generators and async functions* compile like any function, with
  `YIELD`, `AWAIT` and (after a generator's parameters) `GENSTART`, which
  stop the loop. The frame's registers, place and `catch`es are kept in a
  `BcGen` inside gen.ail's `Frame`, so `next`, `return`, `throw`, `await`
  and the async generator queue treat both kinds alike. `return(v)`
  resumes on a return path compiled after each `YIELD` (through the
  `finally`s); `throw(v)` starts at the code's `RETHROW`. `yield*` is a
  `DELEGATE` loop. A `yield` or `await` inside a fallback node, `for
  await` and `yield*` in an async generator keep the function on the tree
  walker.
- *Class constructors* compile; a derived one reads `this` from its scope,
  which `super(...)` (`SUPERCALL`) binds; `super.x` and `super.m()` are
  `SUPERGET`. While a default value runs, the later parameters are in
  their dead zone (the arguments wait in temporaries). They are called through
  `Vm.construct` (`slow_call`), which runs the field initialisers.
- *Strings built with `+=`*: a `+=` on a register binding whose string
  passes 2 KB makes a rope (`APPEND`: the pieces in an internal object no
  script can reach); every read of that binding is compiled as `FLATTEN`
  first. A character-by-character loop is linear, not quadratic.
- *Property reads and writes* cache the object's shared `Shape` (props.ail)
  and the slot: an own data property, one on the prototype, and an added
  key (shape to shape) on a plain object whose prototype chain has no such
  key. An object literal of plain keys gets its final shape from its site.
  A read also hits on an object of another shape, or of a shape of its own
  (JSON's objects, prototypes), whose own data property of that key is at
  the cached place; a string's, number's or boolean's read caches the
  place on its prototype. Globals read and write through a cache on the
  global object. A compiled call of the built-in `charCodeAt` on ASCII text
  runs in place (string hashing loops: styled-components).
- *Numbers*: `& | ^ << >> >>>` on two numbers take an int32 path; whole
  numbers print without digit work. A `Num` is a heap object in AIL, so
  arithmetic results 0 to 1023 (not -0) share boxes made once (`bc_nums`).
- *Compiled natively*: optional chains, destructuring declarations and
  `for`-`of` heads (the pattern's names live in `Env` slots and the tree
  walker's `bind_pattern` binds them), `try`-`finally` (a `return`,
  `break` or `continue` inside sets a completion register and goes through
  the `finally`).
- *Fallbacks.* An expression or statement the compiler does not handle yet
  (class expressions, pattern assignment, tagged templates, ...) is one
  instruction that the tree walker runs in the current scope; the names in
  it are then kept in `Env` slots. Whole functions stay on the tree walker
  for `with`, direct `eval`, `break` or `continue` out of a fallback
  statement, a fallback statement inside `try`-`finally`, and the
  generator cases above.
- *Compiling is linear*: scopes and chains index their names, a big
  function's chain links are shared by its closures, and closures the tree
  walker makes share one code per source (`bc_slot_of`). base.js's main
  function (1.6M instructions) compiles in about 0.6 s.
- *Steps* count one per statement, as the tree walker does, so the step
  limit and the deadline mean the same. (The tree walker's generator
  machine also counts its own instructions, so a compiled generator counts
  a little fewer.)
- `GARLIC_BC_DEBUG=1` prints refused functions, compiles over 20 ms and
  each fallback node as it runs (`bcfallback KIND LINE:COL FUNCTION`).
Rejected: a stack machine (more instructions per statement, each a
dispatch); keeping names in compiled scopes and looking them up (the cost
being removed); compiling every function eagerly (most of a bundle never
runs).

**Objects are `ref` cells.** A `Value` is `Undef`, `Null`, `Bool`, `Num`
(a `float`), `Str` or `Obj(ref JsObject)`, so copies of a value share the
object and `==` on `Value` is JavaScript's `===`. An object keeps its named
properties in an insertion-ordered `Map` and an array's elements in a list.
Key order follows §10.1.11.1: indexes ascending, then strings in creation
order. Scopes are `ref Env` cells with a parent, so closures share them.

**Strings stay AIL strings.** `length`, indexes and `charCodeAt` count UTF-16
code units by converting on demand (`units`, `from_units`); a lone surrogate
becomes U+FFFD. ASCII text indexes in O(1) with `slice`; a long non-ASCII
string's units are kept in a small cache (`Vm.ucache`, 4 strings), so
`s[i]`, `s.length`, `charAt`, `charCodeAt`, `codePointAt` and `at` in a
loop are O(1) too. Pages almost never rely on lone surrogates, and keeping
AIL's `str` keeps every string operation in AIL's own (fast) library. This
closes the question left open in slice 1.

**A throw is an AIL error.** Every evaluation function returns
`T ! Thrown`, so a JavaScript exception unwinds with `?`, and `try` is an
`if ... else err`. A run limit is a `Thrown` with `limit` set, which no
`catch` or `finally` stops.

**Runs repeat exactly.** `Math.random` is a seeded xorshift (the browser
seeds it per load, except when recording or replaying), `Date.now()`
reads a clock the host sets (fixed at 2026-01-01T00:00:00Z when run alone),
and the local time zone is UTC. An agent replaying a page gets the same page.

**Messages and output match V8 and Node.** Error messages use V8's wording
(`Cannot read properties of null (reading 'x')`), and `console.log` lays out
values as Node's `util.inspect` does, including its column grouping of long
arrays, so tests compare against Node byte for byte.

**Numbers print exactly.** `toFixed`, `toPrecision` and `toExponential`
work from the double's exact decimal value (a big integer in base 10^9), so
`(1.005).toFixed(2)` is `"1.00"`, as in V8. `toString(radix)` follows V8's
algorithm. `Math`'s functions are written in AIL by range reduction and
series; they are within an ulp or two of V8, not always the same last bit.

**RegExp uses std.regex.** Patterns are translated to RE2 syntax
(`(?<name>` to `(?P<name>`, `\uXXXX`, `[^]`) with the flags as inline
groups; what RE2 can't run (backreferences, lookaround) runs on the
backtracker (`btregex.ail`). Each pattern is compiled once per engine and
kept by "flags/source" (`Vm.rx`, up to 2,000), and its matcher is passed by
`ref`, never copied; `lastIndex` stays on each RegExp object.

The backtracker also runs first on the patterns std.regex can run: a
std.regex search copies its compiled pattern, DFAs and all, which costs
more than a short search. It gets a budget of `2000 + 4n` steps for `n`
code units left; past it the search goes to std.regex, and a pattern that
passes it four times stays there. It is not tried for the `u` and `v`
flags, `\p`, or `i` on text beyond ASCII, where its case folding and
classes differ. It searches the whole subject, so `^`, `$`, `\b` and
lookbehind see what precedes `lastIndex` and `\r` ends a line under `m`;
std.regex is given the text from `lastIndex` on and knows only `\n`.

The backtracker keeps an undo trail of capture writes, not copies of the
captures, at each backtrack point, and tries only the start positions whose
code unit one of the program's leading instructions takes (`bt_leads`).
Sticky (`y`) searches are run as global ones.

**A script can't take the browser down.** A prototype cycle is a TypeError
("Cyclic __proto__ value"; `Reflect.setPrototypeOf` gives false). Calls in
progress are limited to 4,000 (`MAX_DEPTH`), a native that calls back into
script (`map`, `sort`, iterators, `call`) counting 2, so deep recursion is
a RangeError before the native stack ends (an exact limit needs the stack
pointer, which AIL does not expose). Strings longer than 2^29 - 24 bytes
(`repeat`, `padStart`, `+`) and arrays longer than 2^26 elements (no sparse
arrays yet) are a RangeError, not an out-of-memory trap.

## The DOM

- **One tree, two copies.** Garlic parses the page into `html.Doc`; the
  engine copies it into `Vm.dom` with the same ids. Scripts change the
  copy, and each change is appended to `Vm.mutations` as one of `create`,
  `create_text`, `create_comment`, `append`, `insert_before`, `detach`,
  `set_text`, `set_attr`, `remove_attr` and `set_value`. Garlic applies
  them in order with the matching `Doc` call, which gives new nodes the same
  ids, because both allocate at the end of the node list. Setting an
  element's `textContent` is logged as its parts (detaches, one new text
  node, an append), exactly as `Doc.set_text` does them. Rejected: sharing
  `html.Doc` itself, which would tie the engine to Garlic's parser module
  and make the engine's per-node script objects live in Garlic's types;
  and diffing the trees after scripts ran, which loses order and node
  identity.
- **`document.all`** is one `HTMLAllCollection` with [[IsHTMLDDA]]
  (ECMA-262 §B.3.6, an `ObjExtra.dda` flag read by `type_of`, `truthy`
  and `loose_eq`): `typeof` says `"undefined"`, it is falsy and `== null`,
  yet it is an object. Its `length`, `item` and `namedItem` read the tree
  when called; it has no index properties. Polymer-resin's sanitizer keeps
  a value as it is when `!v && v !== document.all`; with `document.all`
  undefined, every undefined binding was "sanitized" to `zClosurez`, and
  YouTube's side-menu icons stayed `hidden`.
- **Custom elements upgrade.** `customElements.define` upgrades the
  elements of that name already in the page; `createElement` and
  insertion upgrade new ones. An upgrade runs the class constructor with
  the element's own object as `this`: `HTMLElement`'s constructor, reached
  through `super()`, hands back the element being upgraded (or makes a new
  one for a plain `new`), and sets its prototype to the class's. Then
  `attributeChangedCallback` runs for each observed attribute present,
  `connectedCallback` when the element is in the document, and
  `disconnectedCallback` when it leaves (customelements.ail). Frameworks
  that hydrate through an island element (Astro) need this to start at all.
- **The browser decides.** Navigations (with method and body, so a script
  form submission can POST), external script fetches, `window.open`,
  cookies and dialogs are requests in `Vm.host_requests`; the engine does
  no I/O.
- **`fetch` and XMLHttpRequest** are JavaScript over one native hook
  (`vm/netapi.ail`). A request is a `fetch` host request with a number; the
  browser makes it (cookies for the page's own origin only, CORS by
  `Access-Control-Allow-Origin`, no preflight) and hands the JSON reply to
  the live engine (`Session.reply`), which runs the page's callback. No
  script runs twice. Pages restored by Back have no engine, so they make no
  requests. The request carries the headers the page set, less the
  forbidden names of Fetch §2.2.2; `Accept: */*` unless set; `Origin` to
  another origin, and to its own for methods other than GET and HEAD
  (Fetch §3.1.7); and the `Referer` of strict-origin-when-cross-origin.
  `fetch(request)` takes a Request's method, headers and body; a Request's
  members are read-only getters, as in Chrome. Bodies of bytes (buffers,
  Blobs) cross to the browser in base64: std.net sends text only, so bytes
  that are not UTF-8 go decompressed when `Content-Encoding` is gzip,
  deflate or br, and otherwise fail as a network error. A response body
  its decoded text does not give back (binary, or another charset) also
  comes in base64 (`b64` in the reply), so `arrayBuffer()` and XHR
  `responseType` `arraybuffer`/`blob` see its exact bytes (x.com's binary
  sign-in flow).
- **`matchMedia`** asks the browser's own media query evaluator
  (`css.media_matches_env`, set by jsdom as `Vm.media`) for the window
  (`innerWidth` x `innerHeight`) and colour scheme, so `(width >= 768px)`
  answers as the page's `@media` rules do. Without a browser (gjs) only
  `prefers-color-scheme` is known. `change` listeners never fire.
- **Blob and Response are binary-safe** (webapi.ail, netapi.ail). A `Blob`
  keeps its bytes (`_bytes`, a Uint8Array; `_text` decodes them as UTF-8), so
  `arrayBuffer`, `slice`, `FileReader` and `Response.blob/arrayBuffer/bytes`
  round-trip any byte. `fetch("data:...")` is answered in the engine
  (base64 or percent-encoded, RFC 2397) with no host request. A Blob's
  string, buffer and view parts and a base64 body become bytes in one
  native call each (`__partsBytes`, `__latin1Bytes`, taken by the preludes
  and deleted from `window`): YouTube makes Blobs of 34,000 one-character
  strings, which cost 750,000 steps a load in script.
  `createImageBitmap(blob)` asks `__imageDims` (`image.dims`, the header's
  size) and resolves an `ImageBitmap`; unknown bytes reject
  `InvalidStateError`. It reads sizes only, not pixels: PNG, JPEG, GIF and
  WebP (std.image); AVIF rejects.
- **WebSocket** is a JavaScript class over `__hostWs` (open, send, close).
  The browser (`ws/ws.ail`, RFC 6455 over `net.connect`/`net.connect_tls`)
  makes the connection with the page's origin and cookies, and delivers
  `open`, `message`, `error` and `close` to the live engine as the sockets
  are read. Sockets are read after every action the page takes and every
  host event (`Browser.pump`); with no host timer event, a message that
  arrives while the person does nothing waits for the next event. Text
  messages only.
- **Virtual time.** Timers run on the fixed clock in order of due time,
  then of creation, until the page's time budget (a second by default) or
  a task cap; `performance.now()` counts from the page's start. A page with
  an endless interval can't hang the browser, and runs repeat exactly.
- **Wrappers.** Each node has one script object (class `Node`, the id in
  its primitive slot), made on first use. Properties such as `id`,
  `className`, `href` and `value` are accessors on the prototypes that read
  and write the copy. `href`, `src` and `action` resolve against the
  page's address. `on...` handlers listen from where they were first set,
  as in HTML.
- Form controls' current values (`value`, `checked`) are kept apart from
  their attributes, as in HTML, and logged as `set_value`; Garlic stores
  them as the `value` and `checked` attributes, as its own form input does.
- Layout isn't known to scripts: sizes and rectangles are 0, and
  `getComputedStyle` reads only the `style` attribute.
- In Garlic, `getComputedStyle` gives the browser's resolved values
  (`gfx.Styler`), then the inline style. Custom properties are not named
  properties of the result, as in Chromium: `getPropertyValue("--x")`
  asks the browser for that one (`Session.custom_styles`).
- **Chrome's surface** (`vm/browser.ail`). Pages check that built-ins are
  real by calling them on the wrong object, reading their source, or
  comparing a frame's built-ins with the page's. So the window, document,
  each element tag and the host objects have Chrome's interface objects and
  `Symbol.toStringTag` (`[object HTMLDivElement]`), `new Navigator()` fails
  as in Chrome, navigator's values are enumerable getters on its prototype
  that throw "Illegal invocation" for any other receiver, and
  `navigator.permissions`, `canPlayType` and `window.chrome` exist. An
  attached iframe's `contentWindow` has its own copies of the built-ins,
  running the same natives, so `frame.String !== String` as with a separate
  realm; the DOM is shared. Rejected: a full second realm (a second
  `Vm` setup per frame), which no page we test needs yet.
- `Function.prototype.toString` returns a function's source text
  (§20.2.3.5): the parser keeps each function's and class's text, so code
  that rebuilds functions from their source with `eval` works.
- Selectors (Selectors L4, `vm/selectors.ail`): structural pseudo-classes
  (`:nth-child` family, `:first/last/only-of-type`), `:not`, `:is`, `:where`,
  `:has`, form states (`:checked`, `:disabled`, `:required`, ...), `:root`,
  `:empty`, `:scope`, `:link`, `:focus`, `:lang`.
- HTML parsing (`vm/markup.ail`): a browser hands the engine its parser
  as `Vm.html_parser` (`HtmlParser`; Garlic gives its WHATWG one,
  html/html.ail), which `innerHTML`, `outerHTML`, `insertAdjacentHTML`
  (the fragment parsing algorithm with the element, or its parent, as the
  context) and `DOMParser` use. The nodes are built apart and inserted
  whole; scripts in them are marked already started and never run, as in
  Chrome. Without a parser (the engine's CLI) a small fallback parser
  does the same; `document.write` still uses it.
- Shadow DOM (DOM §4.8, `vm/shadow.ail`): `attachShadow` (open and closed,
  the host-name and already-hosting checks), `shadowRoot`, `ShadowRoot`
  with `host`, `mode`, `activeElement`, `getElementById`, `innerHTML` and
  queries inside the root; `<slot>` `assignedNodes`/`assignedElements`
  (`flatten`), `assignedSlot`, `slot`. A root is a node named
  `#shadow-root` with no parent, linked to its host in `shadow_roots` and
  `shadow_hosts` and logged as an `attach_shadow` change; nodes in it are
  connected through the host, custom elements in it upgrade, `getRootNode`
  stops at it unless `composed`, and composed events (the browser's mouse
  and key events, or `composed: true`) leave it through the host, with
  `target` retargeted to the host outside. Declarative roots the parser
  attached are taken on at load (`Vm.adopt_shadow`). `slotchange` (DOM
  §4.2.2.5) fires, bubbling, at a slot whose assigned nodes changed: a
  change to a host's children, a shadow tree, or a `slot` or `name`
  attribute notes the root (`Vm.slot_note`), and a marker microtask
  compares its slots' assignments with the last signalled (`slot_check`;
  Reddit's feed observes the partial it slots into `load-after` this way).
  Not yet: manual slot assignment, `ShadowRoot.styleSheets`. `adoptedStyleSheets`
  is an accessor on `Document.prototype` and `ShadowRoot.prototype`, as in
  Chrome (so lit adopts one sheet per component instead of writing a
  `<style>` into each instance); it takes constructed sheets only, and each
  change to the list, or to a sheet in it, sends the sheets' text and a key
  naming them (sheet and version) to Garlic once per microtask
  (`__adoptSheets`, logged as an `adopt_sheets` change no MutationObserver
  sees).
- The window's named properties (HTML §7.2.2.3): a name no script declared
  finds the element with that id. Text and comments have
  `next/previousElementSibling` and `remove`/`before`/`after`/
  `replaceWith`; a DOMException has its legacy `code`.
- `MutationObserver` (DOM §4.3, `vm/mutation.ail`): every logged change is
  offered to the observers; records for `childList`, `attributes` (with
  `attributeFilter`) and `characterData`, with `subtree`, reach the callback
  through a marker microtask queued at the first record, so they run in
  queue order with promise jobs. `append(a, b)` makes one record. Not yet:
  `oldValue`, sibling links, `attributeOldValue`. `el.style.cssText`,
  `dataset` writes, `outerHTML=`, `replaceChildren`, `normalize`,
  `template.content` and `defaultValue` follow the DOM and HTML specs; the
  page tests `mutation` and `observer` match Chromium's output.
- `WeakMap`, `WeakSet`, `WeakRef` and `FinalizationRegistry` (`vm/weak.ail`)
  are a Map and Set that only take objects, a `deref` that always answers
  and a registry that never calls back: nothing is collected while scripts
  run. `IntersectionObserver` and `ResizeObserver` report each observed
  target a frame after `observe` (intersecting, ratio 1, with its layout
  box), so lazy pictures load; a `ResizeObserver` reports again when a
  layout changes a target's size (`Vm.resize_check`; BBC's navigation row
  fits once laid out). Before layout an element with text and a block
  `display` is as wide as its container (`Vm.rect_of`). `PerformanceObserver`
  delivers the `navigation` entry to a `buffered` observer (Wikipedia's
  Test Kitchen waits for it); `performance.getEntriesByType('navigation')`
  has it too. When the browser lays the page out as it loads
  (`Session.await_layout`: `--pixels-dump`), IntersectionObserver answers
  from those layouts instead (`Vm.intersect_check`, §3.2.8): a target's
  first report comes after the next layout, and another whenever a layout
  changes whether it meets the root (the viewport, or its `root`, grown by
  `rootMargin` in px or %); a target with no box meets nothing, and one the
  layout drew nothing for takes its place in the flow unless it or an
  ancestor is `display: none` (`Vm.shown`). The window's loads still use
  the report-everything rule above.
- `URL`'s attributes have setters (`href`, `protocol`, `host`, `hostname`,
  `port`, `pathname`, `search`, `hash`), and `searchParams` changes write
  back to the URL. `getAttribute`, `setAttribute`, `hasAttribute`,
  `removeAttribute` and `toggleAttribute` lowercase the name on HTML
  elements only (DOM §4.9), so an SVG's `viewBox` is found as the parser
  kept it. `getComputedStyle` sees elements and `<style>` sheets scripts
  added (the engine's mutations are replayed into the browser's
  `gfx.Styler`).
- `document.currentScript` is the classic script element running now
  (`Vm.cur_script`), null in modules and callbacks; `Vm.script_arrived`
  runs a script the browser fetched for a `fetch-script` request.
- The mutating `Array.prototype` methods (`push`, `splice`, `sort`, ...)
  are generic: on an array-like (`{length: 0}`, a jQuery object, a proxy)
  they work through `length` and the index properties (§23.1.3).
- `document.implementation` and `DOMParser` (`vm/docimpl.ail`) make
  detached documents, nodes of kind 9 in the same node list, so every
  node and document method works on them; they are never connected, so
  their scripts never run. `form.elements` and `document.forms` are
  collections with `item`, `namedItem` and named properties, snapshots
  whose prototype sits on `Array.prototype` (`vm/collections.ail`).
- Streams (`vm/streams.ail`): `ReadableStream`, `WritableStream`,
  `TransformStream`, `TextEncoderStream`, `TextDecoderStream`,
  `Response.body` and a `Response` made from a stream, written in
  JavaScript over promises. Byte streams act as default streams (no BYOB
  reader), and a strategy's `size` is not used.
- `Proxy` and `Reflect` (`vm/proxy.ail`, ECMA-262 §10.5, §28.1): a proxy is
  an object of class `Proxy` holding its target and handler; `get`, `set`,
  `has` (the `in` operator), `deleteProperty`, `apply` and `construct`
  traps run, and each falls through to the target without its trap. Own
  keys, descriptors, the prototype and `Object.keys` read the target
  without calling `ownKeys`, `getOwnPropertyDescriptor` or `getPrototypeOf`
  traps. No `Proxy.revocable`, and no invariant checks on trap results.
  `Reflect.set` follows OrdinarySet (§10.1.9.2, `Vm.reflect_set`): a
  data property is written to the receiver, never the target, and it returns
  false when refused. Until 2026-11-30 it wrote to the target, and core-js's
  feature test `Reflect.set(Object.prototype, "a", 1, t)` set
  `Object.prototype.a`; React then took every `<a>` for a void element and
  BBC News re-rendered on error 137 (48.7M statements, now 19.3M).
- `HTMLImageElement.complete` is true for a picture from the markup (Garlic
  fetches it to draw, outside the scripts), and false for one a script points
  elsewhere until it settles and fires `load` or `error` (`Vm.img_settle`).
- `AbortController` and `AbortSignal` (`vm/abort.ail`): `abort()` sets
  `aborted` and `reason` and runs the signal's `abort` listeners, then
  `onabort`. No `AbortSignal.abort()`/`timeout()`/`any()`, and nothing
  aborts a pending request yet (`fetch` belongs to lane 177).
- Focus and keys (`vm/focus.ail`): `el.focus()`/`blur()` and Tab in Garlic
  move `document.activeElement` and fire `focus`, `focusin`, `blur`,
  `focusout`. Typing into a field fires `keydown` (cancellable: that
  character is dropped), `input` and `keyup` per character, then `change`;
  Enter fires `keydown`/`keyup` first, and a cancelled `keydown` stops the
  form from submitting. A click in Garlic fires `mousedown`, focus on the
  control pressed, `mouseup` and `click` (a cancelled `mousedown` only keeps
  the focus). `KeyboardEvent` and `MouseEvent` start with empty
  `key`/`code` and zero coordinates, as in Chromium.
- Events (`vm/events.ail`): each interface (`KeyboardEvent`, `MouseEvent`,
  `PointerEvent`, `ErrorEvent`, `MessageEvent`, ... 22 of them) has its own
  prototype under its parent's and starts with its dictionary's defaults;
  `Event.NONE` and the phases exist; `new Event()` needs a type;
  `composedPath()` is the path while dispatching. An uncaught exception is
  reported to the window as a cancellable `ErrorEvent` first, and
  `window.onerror` gets `(message, source, line, column, error)` where
  `true` cancels; an unhandled rejection fires `unhandledrejection` the same
  way. `readystatechange` fires at `interactive` and `complete`. Handler
  properties (`onpointerdown`, ...) exist on elements and the window, but
  `ontouch...` ones don't, as on a desktop. Timers started by timers nest:
  from the 7th level a timer waits at least 4 ms (measured against
  Chromium; the HTML spec says after 5). `lineno`/`colno` of an
  `ErrorEvent` are 0.

## Generators and async functions

The tree-walker keeps its place on AIL's own stack, so it can't stop in the
middle of a function and go on later. A generator's or async function's
body is compiled instead (`vm/gen.ail`) to a list of instructions whose
place is kept in a `Frame`: a program counter, an operand stack, the
current scope and the scopes outside it, the `try` handlers, and the
completions of the `finally` blocks being run.

Only the parts that can stop are compiled. A statement or expression with
no `yield` or `await` in it (most of them) is one instruction that hands it
to the tree-walker; `break` and `continue` out of such a statement find
their target in a table made at compile time. A `try` pushes a handler
that records the scope and stack depth to unwind to, and `return`, `break`
and `continue` leave through the `finally` blocks in the way, as completion
records (§6.2.4). Each function object compiles once.

An async generator keeps a queue of `next`, `return` and `throw` requests,
each answered by a promise in order (§27.6.3); it runs while the front
request waits, and stops at each `yield` (after awaiting its value) or
`await`. `for await` over a sync iterable wraps it so each value is awaited
(§27.1.4).

A generator is an object of class `Generator` that holds its frame's id;
`next`, `return` and `throw` resume the frame. An async function returns a
promise at once and runs until its first `await`; each `await` resumes it
from a promise reaction, in the microtask queue. Frames that stop forever
stay in `Vm.frames`, as an unreachable generator would in an engine without
a collector of its own.

Rejected: a CPS rewrite of the tree (every expression would carry a
continuation, so the common code that never stops gets slower), and
running the whole interpreter on a compiled bytecode now (a larger change;
it comes later for speed, and these frames will move onto it).

## Not yet

- `yield*` in an async generator: a clear "not supported yet"
  SyntaxError. Leaving a `for-of` by `return` or a throw doesn't close
  its iterator yet (`break` does). Inside a generator or async function, `yield` and `await`
  can't yet appear in a destructuring target, a `class` body, a `with`
  statement, tagged templates, optional chains, `delete`, `++`/`--`
  operands, logical assignment, or a compound assignment to a computed
  member; each of these is a clear SyntaxError.
- Holes in arrays are `undefined`; property attributes on array elements
  only as a whole (`Object.freeze`).
- Recursion is limited to 350 JavaScript calls: each one takes about 25
  frames of the bootstrap interpreter, whose limit is 10,000. A bytecode
  compiler for the whole interpreter will remove this.
- Import maps and `<link rel=modulepreload>`; module workers.
- `Intl` knows one locale, en-US. `Intl.Segmenter` (`vm/segmenter.ail`)
  takes graphemes and words from std.unicode (UAX #29); words have no
  dictionary (each Han or kana character is a word) and sentences are an
  approximation. `String.prototype.normalize` is std.unicode's NFC, NFD,
  NFKC or NFKD. Local time is the system zone in the
  app (`Vm.zone`, offsets from std.tz) and UTC in tests and `jsdom.run`.
  Zone names are IANA names: `Date.prototype.toString` ends in
  "(America/New_York)" and `timeZoneName: "short"` gives "GMT-5", where
  Chrome writes "Eastern Standard Time" and "EST".
- A canvas 2D context draws real pixels (canvas2d.ail, canvas2d_prelude.ail).
  Each canvas has a native RGBA surface (`0xAARRGGBB`, straight alpha);
  the JavaScript context keeps the state stack and transform, parses
  colours, builds paths (curves and arcs flattened in device space) and
  strokes (joins, caps, dashes as polygons) and calls `__canvas` natives:
  `fill` (exact-coverage scanline fill from `image.Canvas`, non-zero or
  even-odd, linear and radial gradients, source-over and destination-out),
  `clip` (a coverage mask), `blit` (`drawImage` of a canvas or a `data:`
  picture, nearest or bilinear), `text` (`fillText` with a system TrueType
  face: Arial, Times New Roman and Courier New on macOS and Windows,
  DejaVu or Liberation on Linux; with none the width is a guess and nothing
  is drawn), `read`/`write` (`getImageData`/`putImageData`) and `png`
  (`toDataURL`, `toBlob`; std.compress zlib). A canvas in the page is
  published to the browser as `data-garlic-pixels` (a `data:` PNG) by
  `Vm.canvas_flush` in the log of changes (scripts never see the attribute)
  and `gfx` draws it as a picture like an `<img>`. Not done: shadows,
  filters, `createPattern` (paints nothing), compositing other than
  source-over and destination-out, rotated or letter-spaced text,
  `strokeText` (drawn filled), `drawImage` of fetched `<img>` pictures or
  `ImageBitmap`s (only `data:` ones), `OffscreenCanvas`, and the Blob that
  `toBlob` makes is text-backed until Blob holds bytes. A `webgl` context
  (webgl.ail, WebGL 1) keeps its state and validates like
  Chromium's but rasterizes nothing except `clear`: draw calls do nothing
  and the window never shows it. `webgl2` is the same with the WebGL 2
  API; WebGPU is null. `WebAssembly`,
  geolocation and service workers are missing: pages that feature-test
  them report them unsupported.
- Feature tests answer as Chrome does where Garlic has the feature, so
  loaders pick their modern bundles (Reddit skips core-js): an array's,
  typed array's and set's `[Symbol.iterator]` is its `values` function and
  a map's is `entries`; list iterators inherit from `Iterator.prototype`
  (the global `Iterator`, with the ES2025 helpers, `Iterator.from`, Set
  methods and `Promise.try` in esnext.ail); `HTMLScriptElement.noModule`
  and `supports` (classic, module, importmap); `loading` on images and
  frames (pictures load eagerly); `IntersectionObserverEntry`, `CloseEvent`
  and `ValidityState` with `required`, `pattern` and custom messages
  (platform.ail). `CSS.supports("selector(:has(...))")` stays false, as the
  style engine has no `:has()`.
- Media (mediaapi.ail): `navigator.mediaDevices`, `MediaStream`,
  `RTCPeerConnection` (SDP offer/answer, signalling states, data channels,
  transceivers) and `AudioContext`/`OfflineAudioContext` with the common
  nodes exist, but no capture or network-media host is behind them. There
  are no devices, `getUserMedia` rejects with NotFoundError, peer
  connections gather no candidates and never connect, and audio renders
  silence. A host can supply `globalThis.__mediaHost`.
- Measurement: `getBoundingClientRect`, `getClientRects`, `offsetWidth`,
  `offsetHeight`, `clientWidth` and `clientHeight` answer from the border
  boxes of the app's last pixel layout (block-level elements only, handed
  over after each layout, so a box read right after an insertion is the
  one from before it). An inline element without a box, such as a span
  used to measure a font, gets 8px per character by 18px; headless runs
  and `jsdom.run` have no layout and see only that estimate.
  Viewport: in the window, `Gui.refresh` hands the page area (CSS px) and
  the laid-out page height to `Vm.viewport`; `innerWidth/Height`,
  `outerWidth/Height` and `documentElement.clientWidth/Height` follow it,
  `body` gets the page height, and `resize` fires when the area changes.
  A headless run keeps 1280x800. `screen.width/height` and
  `devicePixelRatio` come from the host's `screen_w`, `screen_h` and `scale`
  (std.app.31, kept by `Garlic.note_display`); the window area and 1 stand
  in when the host reports none.
- Platform APIs (platform.ail): `navigator.clipboard.writeText` and
  `write` go to the system clipboard; `readText` and `read` are refused
  (NotAllowedError), as Chrome does without the permission.
  `navigator.share` rejects with AbortError, as when the user closes the
  share sheet. `navigator.wakeLock.request` gives a sentinel the page can
  release, but Garlic does not keep the screen awake. IndexedDB is
  complete enough for stores, indexes, key ranges and cursors, but lives
  in memory for the life of the page: nothing is written to disk yet.
- Ranges and geometry (platform.ail): `Range` (boundary points, compare,
  `toString`, clone/extract/delete/insert, `createContextualFragment`;
  its rects are its common ancestor's box), `StaticRange`, `DOMRect`,
  `DOMPoint` and `DOMMatrix` (CSS transform strings, 2D and 3D; also
  `WebKitCSSMatrix`); `getBoundingClientRect` returns a `DOMRect`.
  Elements do not scroll: `scrollTop`/`scrollLeft` keep what a script
  stores (Chrome clamps them to 0 on a box that cannot scroll), and the
  root element's are the window's. `offsetTop`/`offsetLeft` are from the
  page, as if `body` were every element's `offsetParent`. The virtual
  clock stands still in a script, so an idle deadline's `timeRemaining()`
  drops 0.1 ms per call from 50 ms. A constructed `CSSStyleSheet` keeps
  the text `replace`/`replaceSync` gave it (without `@import` rules) and
  splits it into rules only when a script reads `cssRules` or inserts or
  deletes one. A tagged template site gives the same strings object every
  time it runs (§13.2.8.4), which lit's template cache needs.
  Namespaces are not stored per node: an element is SVG inside `<svg>`
  (up to `foreignObject`), MathML inside `<math>`, or what
  `createElementNS` gave it; SVG elements get `SVGElement` prototypes and
  keep their lower-case `tagName`. `document.fonts` is always loaded and a
  `FontFace` loads at once (Garlic draws with its own fonts).
  `elementFromPoint` is the last element in tree order whose box holds the
  point (found natively, `__hitsUnder`; never-drawn elements such as
  `script` are skipped).
- Web Crypto (webcrypto.ail, aesgcm.ail): `digest` (SHA-1, SHA-256) and
  secret keys: `importKey`/`generateKey`/`exportKey` as "raw" for AES-GCM
  (`encrypt`/`decrypt`, any IV length, `additionalData`, `tagLength`) and
  HMAC with SHA-1 or SHA-256 (`sign`/`verify`). Other algorithms (RSA,
  ECDSA, PBKDF2, AES-CBC/CTR) and formats reject with NotSupportedError.
  `getRandomValues` reads the system's random bytes 4 KiB at a time.
- Web Animations (platform.ail): `el.animate` returns an `Animation` that
  runs on the virtual clock and finishes after delay + duration x
  iterations (`finish` event, `finished` promise); a `forwards`/`both`
  fill writes the last keyframe into the element's inline style, since
  nothing interpolates in between. Infinite animations never finish.
- A `<link rel=stylesheet|preload|modulepreload>` a script inserts fires
  `load` on the next task without waiting for the fetch (the browser
  fetches sheets when it lays out), so chunk loaders that wait for it
  (Turbopack, webpack) go on; a sheet that fails still says `load`.
- Request bodies cross to the host as text: FormData goes as
  multipart/form-data and a Blob with its type, but bytes that are not
  UTF-8 do not survive.
- BigInt literals (`10n`).
- Regular expression pattern syntax (§22.2.1): the literal's body and flags
  are checked, and the pattern is checked when the regex engine compiles it.
- Private names are not checked against their class's declarations.
- Class `accessor` fields and decorators (not in ES2022).

## Testing

- `testdata/syntax`: 18 hand-written scripts, one per area (literals,
  templates, operators, ASI, declarations, functions, arrows, classes,
  objects, patterns, control flow, optional chaining, `new`, Annex B,
  Unicode identifiers, regex context, generators, `for await`), each with
  its ESTree tree, and 57
  invalid scripts with their exact SyntaxError.
- `testdata/test262-parser`: the tc39 [test262-parser-tests](https://github.com/tc39/test262-parser-tests)
  (commit `0e808c7`, 2021-05-27), scripts only, packed one test per line.
  Licences: Apache 2.0, MIT and BSD, listed per file in its `licenses.md`.
  Every `pass` script must parse to the tree whose fingerprint is in
  `trees.txt`, and to the same tree as its `pass-explicit` twin. Every
  `fail` and `early` script must be rejected. `known.txt` lists each
  exception and why: an unsupported feature, a twin that is not the same
  script, a test made stale by a later edition, or a gap. A listed test that
  starts to behave is reported, so the list only shrinks.
- `testdata/run`: programs (operators, functions, classes, control flow,
  built-ins, numbers, JSON, collections, errors, strings, console layout,
  promises, symbols, generators, async functions, `await` positions,
  `eval`, `Date` setters, assignment order, async generators, direct
  `eval`, function source text),
  each with `NAME.out`, the output Node 22 gave (an uncaught error is the
  last line, as `Uncaught NAME: message`). `--test-run DIR` compares them.
- `testdata/page`: 9 pages (tree, events, timers, forms, URL, a
  script redirect, binary strings and beacons, Chrome's
  interface objects), each with `NAME.out`: the console, the
  body's `innerHTML` at the end, and the navigations asked for, as Chromium
  (Playwright's build 1194) gave them with the page at
  `https://example.test/dir/page.html`. `--test-page DIR` compares them.
- `vm/jsmath.ail` has `@test`s for the math functions.
- `77592931:bootstrap/tests/tools.rs` (`garlic_js_parses_and_runs_its_suites`) runs
  all of these in `./ail selftest`.

Real pages lean on indirect and direct `eval`, function source text,
`Date` setters, `Image`, `navigator.sendBeacon`, `btoa` on binary strings,
an assignment's target evaluated before its value, and Chrome's surface
above, so the engine has them. The engine follows general web standards
and is not tuned to any one site. The designer dropped Google search as a
target on 2026-10-21: its search page gates results behind bot detection.
`--page --url URL FILE` loads a page at `URL` and lists every request and
cookie, to compare with Chromium.

As a larger check, acorn 8.14 (6,300 lines of JavaScript) runs in the
interpreter, and its JSON tree with locations for a 240-character script
was byte-identical to Node's (2026-10-20, outside the repository).

Before `trees.txt` was written, every tree was compared node for node with
acorn 8.14 (ECMAScript 2022, script goal), outside the repository. Results on
2026-10-20:

| Corpus | Result |
|---|---|
| test262 `pass` (1,907 scripts) | 1,822 identical trees; 85 use generators or async (all 1,907 identical once the parser took them, 2026-10-20) |
| test262 `fail` (682) | 623 rejected; 54 use unsupported features; 4 regex patterns accepted; `new super()` rejected where acorn accepts and the suite agrees with us |
| test262 `early` (605) | 513 rejected; 88 unsupported; 1 regex pattern; 3 rejected where acorn accepts and the suite agrees with us |
| npm's own modules (1,210 files) | 935 identical trees; 255 use async; 19 rejected by acorn too. With async: 1,178 identical, 5 use dynamic `import()` |

## Speed

On the bootstrap interpreter (bytecode tier), Linux x86-64: acorn's own
238 KB `acorn.js` parses in 1.7 s, about 140 KB/s. Acorn on V8 takes 0.1 s.
The native backend will move this. The parser does no I/O and allocates
mostly in lists, so it should compile well.

The interpreter on the bootstrap's bytecode tier costs about 1 µs per AIL
call, and a JavaScript loop step takes about 30 of them: a
100,000-iteration `for` loop with `t += i % 7` runs in 2.8 s (Node: under
0.1 s), and loading acorn takes 6.6 s. Arithmetic on two numbers and blocks
without declarations have fast paths. Running pages at speed needs the
bytecode compiler (slice 4) and AIL's native backend.

A profile (2026-10-21, `--trace=calls` counts and `AIL_BYTECODE_STATS=2`)
shows no single hot spot. An expression statement such as `a;` makes six
`eval` calls, three `lookup` calls, two `exec`/`exec_in`/`tick` calls and
about ten others, and each costs about the same. Measured per loop step, a
local read adds 8 µs, a call 22 µs, a method call 32 µs, and `push` 28 µs.
The step counter is under 1 µs, so is the per-iteration scope copy, and
so are the walker hand-offs (`.get` on a field reached through a `ref`
hands off, at about 70 ns each). Two engine changes would cut the AIL calls
per operation:

- Resolve each name to a scope depth and slot at parse time, so that
  `lookup` doesn't search maps up the chain.
- Compile function bodies to a flat instruction list, so that `exec` and
  `eval` don't recurse for each node.

The larger step is native code. On 2026-10-21, `ail build tools/garlic/js`
reports 1,324 constructs outside the native subset: `?` 342, `==` on `str`
174, string interpolation 107, optionals as parameters and indexes, and
string methods. These are the same groups the native lanes are closing for
self-compilation.

**Small objects and scopes** (2026-11-29, props.ail). A `Map[str, ...]`
costs about 700 bytes even for two keys, so properties and bindings live in
small tables: parallel lists searched in order, made on the first key,
exactly sized while small, with a hash index of positions past 8 keys. An
object's keys and attributes are a `Shape` (a hidden class) shared by every
object that gained the same keys in the same order through assignments,
literals or `make_function`, found by transitions from `Vm.root_shape`;
the object keeps only its values: eight inline slots in its `PropTable`
(`s0`..`s7`, read through `val` and `set_val`), the rest in an overflow
list made on the ninth key (an accessor's getter there, its setter in
`sets`). A closure holds its function's tree through a `FuncCell` shared by
every closure of that function expression (`FnSlot.fc`), not a copy of it:
an object of three keys is 7 heap blocks, not 9, and a closure 7, not 15. A shared shape never changes: an attribute change, a
delete or a built-in's `props.set` gives the object a shape of its own.
Shared shapes stop at 32 keys, 64 transitions per shape (4,096 from the
root, where every object starts) and 50,000 per engine. A key with other
attributes than an assignment's (a function's `length`) has a transition
of its own, so functions, built-in ones too, share one shape. Rare object fields (extensible, frozen, holey, a collection's
index) and scope fields (`with` object, `this_ready`, `new.target`, home
object) sit in one optional record each (`ObjExtra`, `EnvExtra`, read
through `is_frozen`, `env_home`, ...). `js --run`: 100,000 `{x, y}` objects
152 to 62 MB, 100,000 closures 366 to 130 MB, 100,000 `new P` and 300,000
method calls 1.33 to 0.88 s (447 to 159 MB).

**Fast paths in the walker** (2026-11-16). Native AIL copies structs, lists
and maps when they are bound from a place, so the hot paths read in place:

- Bindings and properties are found once (`vars.find`, `props.find`) and
  read and written by position (no `Binding` or `Prop` copied); `props_only`
  says when an object's own property is just its table entry. A name that
  doesn't start with a digit is never parsed as an index.
- `a[i]` and `a[i] = v` (and `op=`) on an array with a number index use the
  element itself; on ASCII text `s[i]`, `length` and the indexing string
  methods use `slice`, which is O(1) there, instead of a list of UTF-16
  units.
- `+` and comparisons on strings skip ToPrimitive.
- A native's handler is found by a group number kept per name.
- A Map or Set of 16 entries or more keeps a hash index of its `elems`
  (`CollIndex`, by a canonical key text), rebuilt lazily after deletes.
- A statement allocates nothing before it runs (no label list; the current
  statement, not its position, is kept for error positions).
- A loop turn keeps its `let` scope when no closure or class was made in it
  (`Vm.closures_made`); an arrow call keeps no argument list.
- Compiled generator and async bodies are shared (`ref Code`) and kept by
  source as well as per function object.

**The parser** (2026-11-29). YouTube's 10.9 MB base script (one non-ASCII
character) parses with `js --check` in 0.81 s of CPU, 13.5 MB/s (2.37 s,
4.6 MB/s before; peak RSS 540 MB, was 946 MB). The lexer fills one token in
place (`Lexer.scan`, `set_token`) instead of allocating one per token; names,
strings, numbers, templates and regular expressions are slices of the source
(`Lexer.text_of`: the string on ASCII text, else 4,096-character chunks or
the UTF-8 bytes, since `str.slice` counts from the start on non-ASCII text);
punctuators are dispatched on their first character, shared constants, and
carry their binary precedence. A scope keeps one map of name kinds, and a
block that declares nothing reuses an empty scope. A `@test` in
`jsdom/jsdom.ail` parses a function of 20,000 `var`s in under 300 ms.

**Tree-walker quick wins** (2026-11-30, garlic parity plan-scripts item 4;
measured with `tools/jsbench.sh cg`, table in the round-2 report). A
function's `var` names, and its parameters then `var`s when every parameter
is a plain distinct name, are found once when it is parsed
(`syntax.FuncScope`, `js/syntax/hoist.ail`), so a call neither walks its
body for `var`s nor adds bindings one by one: its table starts on the
function's shared name list (`slot_vars`; a table copies the list before it
adds a name, and a binding past the flag list's end is ready and mutable).
The bytecode VM's scope layouts share their names the same way. A
constructor-capable closure makes its `prototype` object on first use
(`JsObject.lazy_proto`, `Vm.made_prototype`: on a read, write, define or
delete of the key, on any key added, on `own_keys`, and in every `Object.*`
function), with the id kept for it, so key order and ids are those of an
eager one; function objects are built on shared shapes in one step
(`props_of`). An integer below 10^15 prints without taking float text apart
(`number_to_string`, so `o[i]` keys too); `/` and the bit operators have
int32 paths; BigInt shifts, `& | ^`, `asIntN`/`asUintN`, radix text and the
64-bit typed-array forms work on base-2^32 limbs instead of std.bigint
division (std.bigint has no bit operations); `typeof name` looks the name up
once. Under the VM (call2 2,180, unchanged): mkclos 9,868 to 6,055
instructions per closure.

**Lazy bodies** (2026-11-30, round 3). A page script of 16 KB or more
(`LAZY_MIN`, `Preludes.script`) is parsed by `syntax.parse_lazy`: a function
body is skipped token by token (`Parser.skip_body`, `js/syntax/lazy.ail`)
and parsed on the function's first call (`syntax.ready_body`, from
`Vm.ready` in the tree walker's call and frame set-up and from `bc_code`),
then kept in its shared `FuncScope` for every copy. A skip reads a `/` as a
regular expression or a division by the token before it (a `)` that closes
an `if`, `while`, `for` or `with` head, a `}` that closes a block, and the
words of `REGEX_AFTER` start one), keeps template `${}` nesting, notes a
"use strict" directive, and records every name its tokens spell
(`FuncScope.names`): an enclosing function's bytecode `Scan` takes those as
the names the body may capture (`Scan.lazy_func`; `eval` among them refuses,
as a direct eval would). A function in parentheses that are not a call's,
or after `!`, is parsed at once, as browsers guess it is called at once; a
lazily parsed body parses its nested functions with it, so no token is
skipped twice. A bracket that closes the wrong opener, or a body that runs
to the end, makes `parse_lazy` parse the whole source in full, for its
error. Deviation: a syntax error inside a skipped body is thrown as a
SyntaxError by the function's first call, not before the script runs.
`GARLIC_LAZY_ALL=1` parses every script lazily (the run and page suites
pass so); `testdata/run/lazy-*.js` always run lazily. On the YouTube replay
41,149 bodies are skipped and 5,883 parsed later; parsing and the
collection of its trees fell from 9.7 to 6.6 G instructions.

**Smaller trees** (2026-11-30, round 5). A node's position is one int,
`syntax.Pos`, a distinct type packing line and column (`at`, `line_of`,
`col_of`), not a struct block; the parser finds a position's offset from
its lexer's line starts (`Lexer.offset_of`). The lexer keeps one string per
distinct name (`Lexer.names`), shared by every node that spells it. A
function's or class's source text and a skipped body are a `SrcText`: the
script's one `Source` (its text, and its UTF-8 bytes when it is not ASCII)
with byte offsets, so a function nested n deep no longer holds n copies of
its text; `toString` slices it when called. The 9.8 MB YouTube bundle
parsed in full: 2.9M to 1.9M live blocks, 222 to 188 MB, 0.83 to 0.80 s.
Live heap at the end of the replays: Stack Overflow 751 to 657 MB, BBC
News 443 to 378 MB. Not done: dropping a compiled function's body freed
nothing measurable, since its parent's tree and the script cache
(`Preludes.scripts`, about 30 MB on BBC News) still hold it.

Typed array elements read and written with a number key in compiled code
skip the key text (`typed_of`, `Vm.view_index_get`, `Vm.view_index_set`);
a byte-sized element is stored and read through the number cache, and a new
buffer's bytes share one cached zero. Array `slice` and `indexOf` read an
array's list in place.

Fewer copies and allocations (round 3, Reddit): the RegExp, promise,
reaction and job objects the engine makes take their properties on shared
shapes (`Props.put` with `Vm.root_shape`), not a shape of their own copied
at each key; a typed array's other element kinds are written by number
(`Vm.view_store`), a byte one from the number cache and with no `Elem`
made; `view_values` hands a Uint8Array's stored bytes over as they are;
selector matching reads a node's fields in place (`match_compound`); URL
normalising takes lengths without listing characters. Measured with
`AIL_THREADS=1` (one collector thread, so Callgrind counts repeat; with
helpers they vary by about 5%). Rejected: growing a property table's values
by `push` (its spare capacity made the heap larger and the collections
dearer: +1.6%); treating a bundle's numbered module factories as called at
once (+2% on ddg and +6% on YouTube: most factories are never run).

`js/testdata/bench/run.sh` times six pure-JS scripts (properties, calls,
strings, arrays, Map and Set, loops) against Node's output.

## Notes on writing it in AIL

What a 12,700-line AIL program ran into, for the language's designers:

- A variant whose fields share a type can't be built by position
  (`Binary(op, l, r, p)`), so tree constructors are written with names.
- A `match` arm can't be empty, and a `|` pattern can't bind names. "Is this
  node an X?" is written as `expr_kind(e) == "Ident"`, from one exhaustive
  `match` per enum, to avoid `_` arms that the checker warns about.
- `use` is per file, and a local named like a standard module (`path`) hides
  it.
- `x := f() else err`, where `f` gives `T? ! E` and succeeds with `none`,
  panics in the bootstrap interpreter (issue #163). `json.ail` returns a
  sentinel string instead, and `gen.ail` a `Stop` whose kind is empty.
- `if a then b elif c then d else e` isn't an expression; nest it in
  parentheses or use `match`.
- A `match` arm can't do nothing (`{}` has no type), so "do nothing for these
  variants" is written with a helper that returns an optional.
- There are no tuples, so a list of pairs is a list of a small struct, and
  `for (k, v) in pairs` reads as the C-style `for` that AIL rejects.
- A program rooted at `tools/garlic` can't load `tools/garlic/js/vm`, whose
  files `use syntax` relative to their own root; `tools/garlic/js` is a
  package (`ail.pkg`) that Garlic declares as a dependency instead.
- Two copies of one `Value.Num(NaN)` compare equal with `==` (the enum's
  equality takes the shared box for equal values; a fresh `Num(nan)` is
  unequal, as `trait.auto.1` says). Strict equality (`===`, `!==`, `switch`
  cases, `indexOf`) goes through `interp.strict_eq`, which compares the
  numbers. Cloudflare's challenge VM leaves its loop on `x !== x` and threw
  "Uncaught Error" on every stackoverflow load until 2026-11-30.
- The rest was direct: `T ! E` with `?` makes "first error stops the parse"
  a one-character cost per call.

## Modules

Design (ECMA-262 §16.2, HTML module scripts):

- `vm/modules.ail` desugars a module at load time: an import binds a name in
  the module's `Env` to an accessor on the exporting module's `Env.object`,
  so bindings are live and a read before evaluation hits the TDZ. Exports
  resolve through `ResolveExport`; `export *` conflicts become ambiguous
  and are skipped.
- The namespace object has class `Module`; `Vm.own` answers its keys, sorted,
  from the live bindings (null prototype, `@@toStringTag` "Module").
- Linking walks the graph depth first, so cycles link once and evaluate
  once in post-order. Top-level `await` reuses the async frame machinery:
  modules evaluate one at a time, in order, and a rejection fails every
  importer.
- `import()` queues its load and a `Module.kick` microtask, so a script
  does not see its own dynamic import resolve synchronously.
- Garlic fetches modules through the host: `prefetch_modules` walks static
  imports before running, and later `fetch-module` requests serve dynamic
  imports. http(s) module fetches are CORS requests; `data:` and files are
  served as-is.
- `.mjs` files run as modules from the CLI (`--run`, `--ast`, `--check`).
- Tests: `testdata/run/mod-*.mjs` (goldens from Node 22), `testdata/page/mod-*.html`
  (goldens from Chromium via Playwright), `testdata/syntax/module-*.mjs`,
  `err-module-*`. Regenerate; never hand-edit.
