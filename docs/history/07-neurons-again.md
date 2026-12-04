# Neurons again

2026-09-09 to 2026-10-15 · GitHub · 23 commits · core 1,843 lines, app 3,343 · 192 tests ·
v5.0 to v5.1 · [screenshots](minderal-story.html#neurons)

`core` started from zero as a library with no interface, and the neuron came back after seven years.

## Milestones

- 2026-09-09 [`66709c2`](https://github.com/davidhernandeze/minderal/commit/66709c2dbdab58e516e34cd71b0d28d23bc20686) The repository splits into packages, and `core` begins.
- 2026-09-10 [`f91aa0b`](https://github.com/davidhernandeze/minderal/commit/f91aa0b18aee1bed5de4c2641fef2fd5d48d890d) First neuron class.
- 2026-09-29 [`74edc58`](https://github.com/davidhernandeze/minderal/commit/74edc58e0f1ddb9012083e7b4e97891f4f465e53) Attributes. Each value is a neuron too, with its own history and author.
- 2026-10-02 [`4779f84`](https://github.com/davidhernandeze/minderal/commit/4779f848ddb96f023815d9c8a8cf0c5fb8cdf31b) Templates, types and relations.
- 2026-10-15 [`c97c677`](https://github.com/davidhernandeze/minderal/commit/c97c677a624b593c833f869e5b6bfb2fd935238a) Last commit on `main`.

Three built-in kinds remain: string, boolean and object. Everything else is a type that a person
makes, and types can extend each other. These were the first automated tests in the project.

The “v5.0” and “v5.1” labels are from before the `v5-rework` branch, which will be the next
milestone.
