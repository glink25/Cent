---
name: widget
description: Build, validate and preview interactive Cent Widget API 2.0 components. Read before writing widget code.
---

Use `widgets.validateWidget({code})` in Code Mode for preview. For a new widget, discover and prefer widgets.createWidget to open the dedicated preview/editor when available; otherwise use widgets.modifyWidget with action create. New code uses @widget-api 2.0 and export default function Main(ctx). Follow the reference below for state, forms, modals, computed metadata and owned bill edits. Storage holds configuration, never authoritative balances. Existing bills may be referenced in storage but cannot be edited by a different widget. The dedicated editor or approval card shows requested permissions. Cancellation is a normal result.

Author one script for Cent Web, iOS, and Android. Before preview, check every node, style key, style value, and host API against the cross-platform rules in the reference below. Use nonnegative numeric lengths, `width: "100%"` to fill a parent, and DSL layout such as `Row`, `Column`, and `gap`. For dense grids, use fixed numeric cell sizes and paginate if needed. Avoid `clamp()`, `calc()`, `min()`, `max()`, `var()`, viewport or font-relative units such as `vw`, `vh`, and `rem`, CSS Grid, positioning, overflow, and browser DOM or CSS APIs. A documented Web-only enhancement such as `marginBlockStart` must be optional for reading and interaction.

Check a narrow layout, the action that opens each modal, and the result of saving or cancelling. `widgets.validateWidget` checks the current host. Report which platforms were exercised and claim three-platform compatibility only after the same source passes on Web, iOS, and Android.

The main widget surface has a low height limit. Keep it compact: show summaries and action buttons on the main surface. Put forms, multi-step flows, and other complex interactions in a modal.

For a new widget, prefer `widgets.createWidget({code})` when the host exposes it: it opens the dedicated preview/editor. Use `widgets.modifyWidget` for updates or removals, or creation when the host has no dedicated editor. For bill imports use `ledger.importBills`, which opens the host import preview where available. `ledger.editMetadata` is for ledger configuration. Respect cancellation and never fall back to another write tool after the user cancels a preview. Report success only from a saved/imported result.
