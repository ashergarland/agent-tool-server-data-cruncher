## Summary

<!-- What changed and why? -->

## Specification and evidence

<!-- Advisory DDD pilot: for observable changes, propose the spec delta and concrete positive and
negative acceptance examples before implementation. For disputed intent, identify the owner and
open decision; for no observable change, explain why and identify regression evidence. -->

- [ ] Spec, tests and affected guidance updated together; evidence and gaps recorded
- [ ] Affected cross-repository owners and exact revisions or dependency pins identified, if any

## Validation

- [ ] Formatting, linting, typechecking, tests/coverage, and build pass
- [ ] Packed-artifact smoke passes outside the checkout
- [ ] Metadata and the local filesystem profile validate against the pinned Platform contract
- [ ] jq child-environment, confinement, descriptor, and resource-boundary regressions pass
- [ ] No secrets, operator deployment state, or unsupported hosted claims were added
- [ ] Tool and profile mutation semantics remain read-only
