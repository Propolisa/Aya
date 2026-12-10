# Assistant trials

A design sketch, not settled: how a review round trip could run inside Aya with the assistant, in place of a trial
window that closes. Not built yet.

## Today

A trial (`scripts/trial.mjs`) opens a window on a project of its own (`try-<name>`) holding the proposed settings. The
owner plays it, takes it over with any move, and settles it from the review menu. Fixed closes the window once the
resolve is written, and `scripts/review.mjs watch` tells Claude Code.

## The idea

The assistant helps the owner build and maintain the graph behaviour, so a trial becomes a round trip with it:
propose, play, verdict, react.

1. **Propose.** A `review.trial` command (the in-app form of `trial.mjs`) opens the Recording and replays the proposal
   as a branch labelled "proposed", through the Timeline's settings fork. It starts a thread linked to the chat message
   that proposed it. The chat shows a trial card with Try it.
2. **Hold the proposal apart.** The change sits as resettable overrides in a scratch layer over the project (see the
   overrides direction), not in the project's own values, until accepted. This replaces the `try-<name>` project.
3. **Play.** The Play screen, framed on the Recording; a move takes over, as now.
4. **Back to the chat.** Any verdict, Close included, returns to the assistant instead of closing a window: the
   assistant panel opens, the layout from before the trial comes back, and the verdict arrives as a message. It
   carries the verdict, the comment, a range attached as a Recording, the frame the owner was on and the branch they
   played. Start > Back to Assistant does the same at any time.
5. **React.** On Fixed, the assistant promotes the overrides into the graph as one undoable edit and sums up the
   change. On a comment, it reads the Timeline's series at the frames meant, compares the owner's branch with its
   proposal, revises and offers a new trial branch. On Close, it asks what was missing.
6. **By pad.** The assistant panel is an action layer: A sends, RB held talks (the shared dictation), B goes back to
   play.
7. **Chats kept.** A chat is saved with the project, so it is still there when a verdict comes back. Today a chat
   starts afresh each time the panel opens.

Order: 7 and 4 first (the chat survives and receives the verdict), then 1 and 2, then 5, then 6.

## Open questions

- Accepting a proposal: change the project's own graph, or the preset the owner's Default Character follows?
- Should several trials be open at once, each a branch, or one at a time?
- What the assistant may promote without asking, if anything.
