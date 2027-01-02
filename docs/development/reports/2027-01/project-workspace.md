# Project workspace

A design can carry a project plan: deliverables, owners, dates, revisions, approvals and the emails behind them.

- **Format.** `<root>.project.firmament`, block syntax like the drawings. Parsed in `src/project/planText.ts`. Edits replace
  the span they concern, so comments and layout survive. It is an ordinary project document: saved, versioned and downloaded
  with the design, never included by the part.
- **Findings** (`attention` in `plan.ts`) are derived, not stored. An approval counts only from a person marked `approves` and
  for the current revision. `stamp` records the files a revision was sent with, so a file changed afterwards is noticed.
- **Mail** (`mail.ts`) reads `.eml` and pasted text in the browser. `understand` returns suggestions with reasons. Nothing is
  filed without a click and the body is not stored. A Graph or Gmail connection would feed the same function.
- **For an assistant**, `brief` writes the state as plain text. Quoted mail is labelled as information, not instructions.

Not done: sign-in to Microsoft Graph or Gmail, `.msg`, cloud projects, reading pictures. The phrase rules are English and were
tried only on the invented mailbox in `fixtures/project-mail`.

The example is the Aetheris power header. Its customer, people and mail are invented. On the interpreted development runtime
its housing exceeds the five second display limit, so its compile test runs with the production runtime.
