# Before bundle_apply

- [ ] `bundle_check` answered `ok: true` on the bundle you are about to apply, unchanged since.
- [ ] `lints` is empty, or each remaining lint was discussed with the user.
- [ ] `ui_problems` is empty and `app_after` shows what the user asked for, where they expect it.
- [ ] Every definition has `@name`, `@to.core:string`, and `@indexed_by` for what will be searched or sorted.
- [ ] Names read well to the user (`@name` of definitions and widgets is what the app shows).
- [ ] Nothing duplicates a definition the dataset already had (`definitions_find` by name).
- [ ] Changes to existing definitions went through `definition_impact`, and the user knows what it reported.
- [ ] `expect_snapshot` is the check's `snapshot.hash`: if `dataset_changed` comes back true, look at what moved.

# After

- [ ] `ui_preview` on the new widgets: `problems: []`.
- [ ] Try one function you added with `function_run` on a sample neuron, if the user agrees to the write.
- [ ] Tell the user what was made, where it shows in the app, and the ids (`ids` of the apply report).

# When a step fails during apply

The report's `failure` names the step and the refusals, `undone` how many writes were reverted and
`not_undone` anything that could not be (with why). Tell the user exactly what is left, then fix and re-check.
