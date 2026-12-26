# Contributor guidance

Follow [CONTRIBUTING.md](CONTRIBUTING.md), the [capability specification](docs/capability-specification.md)
and the advisory [Platform DDD pilot](https://github.com/ashergarland/agent-tool-platform/blob/2f49714c158fc846895ea4081b7e2891c3c6b5e0/docs/documentation-driven-development.md).
Existing CI and approval requirements remain in force.

Before implementing observable behavior changes, propose the rule delta and concrete positive and
negative acceptance examples; identify the owner, revision and any unresolved intent. For disputed
bug fixes record the intended rule and failing example without treating observed behavior as
approval. Verify the examples and update the spec, tests and affected guidance in the same PR.
Record evidence and gaps, cross-repository owners and exact pins. For no observable change, explain
why and identify regression evidence. Keep lifecycle separate from evidence.
