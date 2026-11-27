# History

How Minderal got here, from its commits. Read `minderal-story.html` in a browser for the same story
with screenshots of old versions running again. It is one file and needs no network.

These pages are history, not specification. They cover GitLab and GitHub `main` up to
2026-10-15. The `v5-rework` branch is not included yet.

| milestone | when | where | commits |
| --- | --- | --- | --- |
| [Nodes and neurons](01-nodes-and-neurons.md) | 2018-12-08 to 2019-05-31 | GitLab | 9 |
| [Documents, login and tabs](02-documents-login-and-tabs.md) | 2019-06-04 to 2020-08-15 | GitLab | 212 |
| [Restart and widgets](03-restart-and-widgets.md) | 2022-11-25 to 2023-07-01 | GitHub | 50 |
| [Chat and ordering](04-chat-and-ordering.md) | 2024-02-19 to 2024-11-26 | GitHub | 104 |
| [Desktop, phone and Mindbar](05-desktop-phone-and-mindbar.md) | 2025-02-08 to 2025-03-30 | GitHub | 78 |
| [TypeScript and lists](06-typescript-and-lists.md) | 2025-10-30 to 2026-03-24 | GitHub | 83 |
| [Neurons again](07-neurons-again.md) | 2026-09-09 to 2026-10-15 | GitHub | 23 |

## The two repositories

- GitLab, `coworg/minderal`: 277 commits, of which 221 are counted here. The rest are 16 merges and
  40 commits from 2019 that exist twice under two author names.
- GitHub, `davidhernandeze/minderal`: 338 commits on `main`.
- They share no commits. `src/views/Workspace.vue` in the first GitHub commit ([`0410349`](https://github.com/davidhernandeze/minderal/commit/041034956423ba07a08850aaa2f84544a31d0b5d)) is byte
  for byte the file from GitLab's last day ([`b20c6f8`](https://gitlab.com/coworg/minderal/-/commit/b20c6f806dccd85754ca31d33d7ee3d056de0686)).
- GitLab links open only for people with access to that repository.

## Longest breaks

| days | from | to |
| --- | --- | --- |
| 832 | 2020-08-15 | 2022-11-25 |
| 233 | 2023-07-01 | 2024-02-19 |
| 214 | 2025-03-30 | 2025-10-30 |
| 201 | 2022-11-28 | 2023-06-17 |
| 169 | 2026-03-24 | 2026-09-09 |
| 155 | 2018-12-21 | 2019-05-25 |

## The record, over time

| when | fields |
| --- | --- |
| Dec 2018 | `id`, `documentType`, `name`, `childNodes[]`, `parentNodes[]`, `attributes[]` |
| Aug 2020 | `_id`, `name`, `parent_id`, `attributes[]` |
| Nov 2022 | `_id`, `value`, `order`, `parent_id` |
| Jun 2023 | `_id`, `name`, `type`, `value`, `order`, `parent_id` |
| Mar 2024 | `_id`, `name`, `widget`, `content`, `order`, `parent_id`, `created_by`, `deleted_at` |
| Oct 2026 | `_id`, `name`, `type`, `attributes[]`, `attribute_of`, `parent_id`, `created_by`, `deleted_at` |

`parent_id` has been there since August 2020. `attributes` was there at the start, left in 2022 and
returned in 2026.

## Built-in types, over time

| version | when | types |
| --- | --- | --- |
| typed attributes | Dec 2019 | 5 |
| beta | Feb 2020 | 7 |
| tabs | Aug 2020 | 6 |
| v0.1 | Jul 2023 | 8 |
| v0.1 with chat | Mar 2024 | 10 |
| v0.13 | Nov 2024 | 11 |
| v0.24 | Nov 2024 | 12 |
| v0.42 | Mar 2025 | 14 |
| v0.48ts | Feb 2026 | 5 |
| v4.02 | Mar 2026 | 5 |
| v5.1 | Oct 2026 | 3 |
