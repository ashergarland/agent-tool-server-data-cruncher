# Bounded processing specification

This is an advisory observation of Data Cruncher at main revision
`c59779e9e8feb75be148e55ab5453afbf6bbe438`, package version `0.0.0-development`, not a release
or an approval of intended behavior. The owner of all rules below is the Data Cruncher repository
maintainers. Lifecycle and evidence are independent: all rules are **unassigned** pending owner
decision, and evidence is **partial**. Only the owner can approve a lifecycle change to proposed,
supported, deprecated, or retired. Evidence may be verified, partial, or missing. See the reviewed
[Platform pilot and rule policy](https://github.com/ashergarland/agent-tool-platform/blob/2f49714c158fc846895ea4081b7e2891c3c6b5e0/docs/documentation-driven-development.md).
Do not reuse rule IDs; retain and link a replaced rule and give a breaking replacement a new ID.

The [tool definitions](../src/tools/definitions.ts) govern the exact input and output shapes; the
[configuration](../src/config/index.ts) and [README limits](../README.md#limits) govern settings.
These observations describe tool calls through the registry; the exported
[`DataCruncherService`](../src/domain/data-cruncher.ts) has its own typed interface and does not
perform all tool-schema validation.

## DC-BOUNDARY-001 — Confined local processing

Both tools take exactly one `source: {kind: "local_path", path: "..."}` or deprecated `filePath`;
the path is a nonempty string of at most 4096 characters. Neither accepts URLs, multiple files or
arbitrary commands. Paths are relative to one `DATA_ROOT`; absolute paths, escapes and non-regular
files are refused. The opened-file size snapshot defaults to 64 MiB. The descriptor, not the path,
is streamed to a child; the lifecycle creates and cleans up private scratch. Source files are
read-only, although child processes and temporary scratch are created. See the
[data boundary](../README.md#data-boundary) and [threat model](threat-model.md).

Inputs are intended as UTF-8. An empty file produces a warning; a UTF-8 BOM is skipped with a
warning. A UTF-16/32 BOM or NUL in the first 8192 preview bytes is rejected. This preview is not a
full-file UTF-8 validation. `scannedBytes` is the number of bytes streamed to the child, excluding
the skipped BOM, not a guarantee of full-file examination or a file identity/hash. Results carry no
source path; callers must retain their own source and query provenance. Truncation or early child
termination can make the result incomplete.

**Failures and recovery:** Invalid source, escape, missing file, excessive file size or unusable
root fails rather than returning an empty result. Correct the path, root or configured limit.
Timeout, cancellation, unavailable tooling and saturated queue are failures, not no matches;
retry when appropriate or narrow the request. Defaults are 15 seconds, two active jobs and 32
queued jobs; see [configuration](../src/config/index.ts) for bounds. Tests cover confinement,
replacement races and resource boundaries in [domain tests](../tests/unit/data-cruncher.test.ts)
and [Platform conformance](../tests/conformance/platform.test.ts); not every filesystem or encoding
case is covered.

## DC-JQ-001 — Reduce one JSON or JSONL source

`query_json_jq` accepts a nonempty `filter` (tool schema maximum 100,000 characters; deployment
default 4096) and optional integer `maxOutputBytes` (1024 to 64 MiB). The requested budget defaults
to 128 KiB and is clamped to `MAX_OUTPUT_BYTES` (default 1 MiB) with a warning. The configured
default must not exceed the ceiling. jq receives compact, monochrome output arguments and the
filter after `--`. Module loading through `import`, `include`, `module` and bare `modulemeta` is
refused; incomplete filter lexical state fails closed. See the
[filter guard](../src/domain/jq-filter.ts) and [guard tests](../tests/unit/jq-filter.test.ts).

The response contains compact `output`, UTF-8 `returnedBytes`, `scannedBytes`, `truncated`, and
`warnings`. At the output limit only complete newline-delimited jq results are retained; an
oversized single result with no complete boundary fails with `limit_exceeded`. Narrow the filter
or raise the permitted budget. Invalid filters, module directives, malformed JSON and binary
previews produce errors, not empty successful reductions. An empty jq result can be successful;
check warnings and truncation before drawing conclusions.

| Input / context                                                                                                      | Observable result                                             |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `{"items":[{"id":1,"state":"ok"},{"id":2,"state":"failed"}]}` with `[.items[] \| select(.state == "failed") \| .id]` | `output` is `[2]`, `truncated` is false.                      |
| `{"id":1}\n{"id":2}\n` with `inputs \| .id`                                                                          | `output` is `2`: jq consumes the first input before `inputs`. |
| Valid JSON with `import "../outside" as $outside; $outside`                                                          | `bad_request`; module loading is refused.                     |
| Malformed JSON with `.`                                                                                              | `bad_request`, not a successful empty output.                 |

These are exercised by [domain tests](../tests/unit/data-cruncher.test.ts); the guard tests include
jq 1.8 continued comments. The suite does not establish every jq expression or behavior on every
supported jq version.

## DC-RG-001 — Search one text source

`ripgrep_search` accepts a nonempty ripgrep regex `pattern` (tool schema maximum 100,000
characters; deployment default 1024) and optional integer `maxResults` (1 to 10,000), default 100. It is clamped to `MAX_MATCHES` (default 1000) with a warning. ripgrep reads stdin using one
thread; captured child output is bounded by `MAX_OUTPUT_BYTES`. Results contain `matches` in
source order, each with `lineNumber`, sanitized `line` and `lineTruncated`, plus `matchCount`,
`scannedBytes`, `truncated`, and `warnings`. Normal ripgrep match events have one-based line
numbers; the parser falls back to 0 if a numeric line number is absent. Lines are clipped to
`MAX_LINE_LENGTH` (default 2000); inspect `lineTruncated` independently of result truncation.

No matches is a successful empty list with count 0. `truncated` is true if an additional match
exists beyond the requested/clamped count or the child output byte limit was reached; an exact
count alone does not establish more matches. Partial output is not proof of no further matches.
Narrow the pattern or adjust permitted limits. Invalid patterns produce `bad_request`; unexpected
process failures are errors, not no matches.

| Input / context                                        | Observable result                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------- |
| `ERROR one\nERROR two\n` with `ERROR`, `maxResults: 2` | Two matches in order; `truncated: false`.                        |
| Add `ERROR three\n` with the same request              | First two matches; `truncated: true` and a result-limit warning. |
| The same file with `NOTICE`                            | `matches: []`, `matchCount: 0`, `truncated: false`.              |
| The same file with `[`                                 | `bad_request`, not an empty successful result.                   |

See [domain tests](../tests/unit/data-cruncher.test.ts). Byte-limit and line clipping are tested
with representative data, not every ripgrep event or encoding.

## DC-OPERATION-001 — Availability, routing and transport

Node.js 22+, jq 1.7+ and ripgrep 14+ are prerequisites. Readiness separately checks the data root,
both executables and queue capacity; a fixture or declaration is not evidence of live
availability. Correct the root/toolchain or wait for capacity and retry. The shipped entrypoint is
MCP over stdio; Platform composition also exposes HTTP/MCP interfaces and OpenAPI, with
representative conformance and jq transport parity in [tests](../tests/conformance/platform.test.ts).
This is not a hosted deployment claim: the only declared deployment profile is
[local package/filesystem](deployment-profiles.md). See [run and configuration](../README.md#run-the-capability),
[deployment](deployment-profiles.md) and [safety](threat-model.md).

Use jq for structured reductions and ripgrep for narrow chronological log evidence; use raw access
for small files or exact surrounding content, and another capability for cross-file analytics,
semantic inference or arbitrary commands. The [routing guidance](../src/tools/guidance.ts) and
[routing tests](../tests/unit/routing.test.ts) check guidance and fixture consistency, not actual
agent choices. The [benchmark](../tests/benchmark/hackathon.test.ts) exercises synthetic log and
JSON fixtures: listener port 3000, probe port 8080, three refusals and a failed readiness stage.
These facts do not establish a live deployment or an approved diagnosis.

## Open decisions and evidence gaps

- Maintainers must decide the lifecycle and intended contract for each observed rule; no behavior
  change is proposed here. Domain tests establish representative behavior, not product approval.
- README describes one-based ripgrep line numbers, while the parser has a zero fallback for missing
  event numbers. Maintainers should decide whether that fallback is part of the public contract.
- Complete UTF-8 validation, comprehensive jq/ripgrep version and platform coverage, and transport
  parity for every negative and truncation case are not established by the linked tests.
- Cross-repository changes require the affected owner and exact consumer pins. Platform runtime and
  testkit are pinned to 0.5.1; shared workflow and deployment-contract revisions are recorded in
  the [README](../README.md#ci-and-release) and [deployment guide](deployment-profiles.md).
