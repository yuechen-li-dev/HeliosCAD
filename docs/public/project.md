# Project workspace

**Project** keeps a design's deliverables, dates, revisions and emails next to the design itself. Open it from the toolbar,
or choose **Project** on the start page and try the **Power header** example.

## What it shows

| View | What it answers |
| --- | --- |
| Board | What is to do, in work, waiting on somebody, or done. Drag a card, or change its status in the panel |
| Timeline | Dates against milestones, what is late, and which dates have moved |
| Documents | The current revision of each document, who has which one, and who approved it |
| Mail | The emails behind it all, and the ones not linked to anything yet |

**Needs attention**, on the board, lists what is late or stuck and says why: an answer that is overdue and what it holds up,
somebody who still has an old revision, a file that changed after it was sent, something marked done that nobody approved,
a date that comes before the thing it needs.

**Draft reminder** puts everything one person owes into a single email. Helios writes it and you send it, from your own
mail program. Helios never sends anything.

## Email

Drop saved `.eml` files on **Mail**, or paste an email with its From and Subject lines. Gmail saves `.eml` with *Download
message*. Outlook's `.msg` files cannot be read yet; paste those.

For each email Helios suggests what it is about and points at sentences that may be a change request, an approval, a promise,
or that mention an old revision. It works from the wording, so it can miss things and be wrong. You decide what to file.

- An approval can be recorded only if the sender is marked `approves: true`, and only for the current revision.
  "Approved once…" or "not approved" is not an approval.
- Earlier messages quoted below the new text are shown, and not searched for decisions.
- Helios cannot read pictures. It shows them, so you can.
- Emails are read in the browser and are not uploaded. The project keeps who, when, the subject, the names of attachments and
  the sentence you choose.

There is no connection to Outlook, Gmail or SharePoint yet. Add a SharePoint file as a link on its deliverable.

## The file

It is all text, in `<design>.project.firmament`, and it is saved and downloaded with the design. You or an assistant can edit it.
Helios changes only the words an edit is about and keeps your comments.

```firmament
Project PowerHeader {
  title: "Power header, 2 x 5"; customer: "Northwind"; us: "Aetheris";
  Person Claude { name: "Claude"; company: "Aetheris"; email: "claude@aetheris.example" }
  Person Dana { name: "Dana Whit"; company: "Northwind"; email: "dana.whit@northwind.example"; approves: true }
  Milestone ToolRelease { title: "Tool release"; due: 2027-02-19 }
  Deliverable Drawings {
    kind: Drawing; title: "Drawing set"; number: "PH10"; revision: "A";
    status: Waiting; owner: Claude; waitingFor: Dana; since: 2027-02-02; due: 2027-02-12; milestone: ToolRelease;
    files: ["housing.drawing.firmament"]; links: ["https://example.sharepoint.com/sites/PH10/drawings.pdf"];
    Sent S1 { revision: "A"; date: 2027-02-02; to: [Dana] }
  }
  Mail Question { date: 2027-02-04; from: "dana.whit@northwind.example"; subject: "Latch"; quote: "Which side is it on?"; about: [Drawings] }
}
```

- `status` is `Todo`, `Working`, `Waiting` or `Done`. `needs` lists deliverables that have to come first.
- `kind` is `Question`, `Drawing`, `DFM`, `Simulation`, `Datasheet`, `Electrical`, `ProcessFlow`, `Quote`, `Tooling`, `Samples`,
  `TestReport`, `PPAP`, `Change` or `Document`.
- `us` is your company. Mail from your own people is not searched for requests.
- `asOf` fixes today's date, for an example or an archived project.
- A mistake in the file is named and nothing is shown until it is corrected.

**Copy status** copies the whole state in plain words, for an assistant or a status meeting. It includes names and quoted
sentences, so check where you paste it.

A project works in the local workspace. Cloud projects hold one source file and have no project plan yet.
