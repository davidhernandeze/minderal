# TypeScript and lists

2025-10-30 to 2026-03-24 · GitHub · 83 commits · 4,586 to 7,939 lines · v0.44 to v4.02 ·
[TypeScript screenshots](minderal-story.html#typescript) ·
[list screenshots](minderal-story.html#lists)

The logic moved out of Vue, and then the grid of cards gave way to a list.

## Milestones

- 2025-10-30 [`b63f3df`](https://github.com/davidhernandeze/minderal/commit/b63f3dfd00c2fc630954c1dc9bf043866b1f578b) Logic starts moving into TypeScript classes that know nothing about Vue. The
  new app grows at `/v3` beside the old one.
- 2026-02-04 [`e153550`](https://github.com/davidhernandeze/minderal/commit/e1535505427b85ddfa27bad0c8424ec1b91ac23e) Countdown is carried over. Fourteen types have become five.
- 2026-03-12 [`77531d4`](https://github.com/davidhernandeze/minderal/commit/77531d4c1dd68a7f0042c35f2cb25d3bd40e7b4d) “claude integration” adds a CLAUDE.md.
- 2026-03-13 [`04c102d`](https://github.com/davidhernandeze/minderal/commit/04c102d8dae41d64598e3caf0223f8c68fe39a75) “pivoting as usual” adds `/v4`, a list where new items start as a ghost row.
- 2026-03-18 [`efee8e8`](https://github.com/davidhernandeze/minderal/commit/efee8e8e5b3de06a4a9f4851886378cc564917ae) Custom widgets. A new type can be made in the app, based on another.
- 2026-03-18 [`09e2a75`](https://github.com/davidhernandeze/minderal/commit/09e2a759425fba4e352cbb907a5ff8035c896399) Tags.
- 2026-03-18 [`afaf436`](https://github.com/davidhernandeze/minderal/commit/afaf436fa858233ce6953f46fdae404a5f631275) “deployment night”.
- 2026-03-24 [`9b116f5`](https://github.com/davidhernandeze/minderal/commit/9b116f548877a7ebfabcc491c12eff7804b5ce8a) Last commit of this stretch, v4.02.

## What lasted

- Logic in classes that know nothing about the interface. `core` took the same approach in September
  2026.
- Types made by people, also in the neurons app.
