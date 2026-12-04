# Minderal

A distributed document database manager. Each database follows strict, self-describing
standards that define its data and its functionality; the core library enforces them
across every environment it runs in — server, browser, mobile and desktop.

Objectives: a general distributed data solution, open source with DIY options, maximum
portability.

## Repository layout

```
core/     v5 core library — the active work. Start here: core/README.md
web/      Minderal in a browser: one dataset kept on the device, and the web renderer (web/README.md)
cli/      `minderal`: hosts orchestrators and runs nodes with server capabilities (docs/cli.md)
```

The specifications, and how to build widgets and features on them, are in `docs/` (docs/README.md).

## Status

v5 is a rewrite of the core library from scratch, on the branch `v5-rework`. The point is
to set the architecture first — the two abstraction layers, the self-describing
definition model, the portability contract — and let features follow from it, reusing
what the previous four attempts proved and dropping what they did not.
