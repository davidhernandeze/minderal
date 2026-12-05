# Query syntax (dataset.md §25)

```json
{
  "@extends": "core:query-table",
  "@from": "<definition id>",
  "@where": { "<path>": <value> | { "<operator>": <value> } },
  "@order_by": ["<path>", { "@path": "<path>", "@descending": true }],
  "@limit": 50,
  "@offset": 0
}
```

- `@from` takes the definition; neurons of definitions extending it are included.
- A **path** is a field name (`title`), a core key (`@created_at`, `@updated_at`), or a member path through a
  relation (`company.name`).
- `@where` is a condition (DS-25.6): every entry holds. An entry is a path and a plain value (equals), a path and
  an object of operators (all hold), or `@any` / `@none` with an array of conditions.

  | operator | holds when the path's result |
  | --- | --- |
  | `@is`, `@not` | is the value, or is not |
  | `@one_of` | is one of the values in an array |
  | `@under`, `@over`, `@at_least`, `@at_most` | is less than, more than, at least, at most the value |
  | `@matches`, `@starts_with` | has the search form of the value (case and accents ignored), or starts with it |
  | `@contains` | is a text holding the value, or an inline list with that item |

  Numbers compare with numbers and texts with texts, never across: `{ "age": { "@over": "18" } }` on a number
  field matches nothing. Dates compare as text: `{ "born_on": { "@at_least": "2000-01-01" } }`.
  `{ "@any": [ { "country": "MX" }, { "country": "US" } ] }` is `{ "country": { "@one_of": ["MX", "US"] } }`.
- A `${…}` value is evaluated at the neuron the query runs at: `{ "mother": "${core:neuron-id()}" }` with
  `at: <that neuron's id>` finds its children.
- Results are ids of data neurons. `more` says another page exists; `missed: true` that the query may have missed
  some neurons (values it could not index, DS-25.13); `behind: true` that the copy has not caught up yet
  (DS-25.24). Say so when you report a result with either.

## Live lists

A `core:live-list` neuron stores a query (`@query`) and shows its rows in the app. `neuron_read` with
`view: "stored"` shows the query; `query_run` with it and `at` the live list's id runs it yourself.

## Indexes

`@indexed_by` on a definition lists the paths its neurons are indexed by. `needs_index` (DS-25.12) names the
paths to add. Changing a definition is a write: see **minderal-author** (`definition_impact` first).
