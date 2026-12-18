# Known Review False Positives

Review findings that look like defects but are by design. The review workflow
reads this file before raising any candidate finding: if a candidate matches an
entry here (or is the same defect on a different path), drop it.

Entries are added by the `/false-positive` command, which also leaves a pointer
comment in the code. Format — unnumbered bullets, no line numbers:

```md
- **<Summary>** (`<file>`, `<condition/branch>`)

  Reported as: "<finding Explanation verbatim>"

  Why it is by design: <reason>. See <Section> of `docs/ARCHITECTURE.md` for the full invariant.
```

---

<!-- Entries are appended below this line. -->

- **activeMapping is a complete mapping object** (`app/containers/ModalUploadEntries.js`, activeMapping lookup in render)

  Reported as: "Does the initial/default-selection path always put a complete mapping object in drawerReducer.activeMapping? The former test fixture supplied only { map_index: 0 }. If project loading supplies that shape, opening the modal now throws at activeMapping.forms[currentFormRef], even while responses are empty. The changed lookups at app/containers/DrawerUpload.js and app/containers/ModalUploadEntries.js require the same property."

  Why it is by design: activeMapping is only ever set from a complete item of meta.project_mapping: helpers.getDefaultMapping (which returns the item with forms, map_index and is_default) on project load, or the dropdown selection, whose eventKey is the whole mapping item. The old { map_index: 0 } test fixture was unrepresentative and was replaced by a real mapping item. A null activeMapping failed before this change too, at the preceding activeMapping.map_index reads.
