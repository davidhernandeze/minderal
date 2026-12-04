# Documents, login and tabs

2019-06-04 to 2020-08-15 · GitLab · 212 commits · 689 to 2,679 lines ·
[screenshots](minderal-story.html#gitlab-app)

Minderal became an app to sign in to, with typed attributes, a sidebar and tabs.

## Milestones

- 2019-07-23 [`6d5b05b`](https://gitlab.com/coworg/minderal/-/commit/6d5b05b298ba3b1cac356eeb6ed584a47766c9e4) Login with CouchDB session cookies, one database per user.
- 2019-07-26 [`939ecb5`](https://gitlab.com/coworg/minderal/-/commit/939ecb57e4b87efd21a20b22a7cc37e6ccd8469d) A list of documents replaces the neuron page. `Neuron.vue` is deleted.
- 2019-11-10 [`67d56af`](https://gitlab.com/coworg/minderal/-/commit/67d56af2bdac871e93eee307c1e66eef225d547a) Type selector for attributes. The login page reads “The meta programmable note
  app”.
- 2019-11-28 [`689b699`](https://gitlab.com/coworg/minderal/-/commit/689b6997abb95cb08bebb8cc3f1757cb73f519ba) Tailwind.
- 2019-12-08 [`26edf49`](https://gitlab.com/coworg/minderal/-/commit/26edf49f9d268faa0f4b8af9fff32f04fcad32b3) Dark theme by default. Four days earlier, 2019-12-04 was the busiest day in
  either repository, with 20 commits.
- 2020-02-14 [`efcfcae`](https://gitlab.com/coworg/minderal/-/commit/efcfcaeefeaa06b4c60652036116788415e06bf9) Audio recording. By the end of the month there are seven types.
- 2020-06-20 [`e2094fc`](https://gitlab.com/coworg/minderal/-/commit/e2094fc9204c9823982af86ac7a77f810c0efa57) Last of 18 commits that day trying to deploy from GitLab's pipelines.
- 2020-07-22 [`21c8df1`](https://gitlab.com/coworg/minderal/-/commit/21c8df134cff7e5b67e4c544f6f10af971156f5e) PrimeVue, added by Ronald, the second contributor.
- 2020-08-02 [`6e51f0a`](https://gitlab.com/coworg/minderal/-/commit/6e51f0a3838bdec00fca76bd80f7fd3cb1159653) A new server, not in the repository, with tokens in place of cookies.
- 2020-08-12 [`c80b7a0`](https://gitlab.com/coworg/minderal/-/commit/c80b7a0ef87e51cefb919aa1a64fa0936db891d2) Sidebar. The next day [`dbcfcce`](https://gitlab.com/coworg/minderal/-/commit/dbcfcceda99cb721d22028b75882b71c09faa89e) adds `parent_id` so it can list subfolders.
- 2020-08-14 [`6cb707f`](https://gitlab.com/coworg/minderal/-/commit/6cb707fd2ddb1f2bff8754e7d23ca6d56f31d139) Tabs.
- 2020-08-14 [`0059a32`](https://gitlab.com/coworg/minderal/-/commit/0059a323d01fc724fc1386086b88f5dcb64e4559) The workspace merge to `master` is reverted. Work goes on in a feature branch
  for one more day and stops.

## What lasted

- `parent_id`, in every version since.
- The sidebar and tabs, rebuilt in the next app.
- PrimeVue, which returned in 2025.

## What was left behind

- The login and one database per user. The first GitHub app opens databases without an account.
- Vue 2 and Vuex.
