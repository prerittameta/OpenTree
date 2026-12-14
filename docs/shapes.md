# Family shapes on the screens

The tree and the profile now show what the database already stored.

- One person, several marriages. The first marriage sits on the left, the next on the right. A third marriage uses a second row, under the second spouse, joined to the person by a short line from the foot of their card; its children hang from the knot of that line. Each marriage’s children hang from that marriage. The label says which, such as पहली पत्नी / First wife, only when the viewer can see enough of the couples to put them in order; otherwise the plain पत्नी / Wife.
- A marriage that ended stays on the same row. The line is dashed in the far-family colour, with an open knot and the words अब साथ नहीं / No longer together above it. The tree never says divorce or separation. A profile says how it ended only when `ended_unions` and the couple’s details were returned to this viewer. A death is still an ordinary marriage, with the garland.
- Partners who did not marry: a dashed line, no knot, साथी / Partner.
- One known parent: the child hangs from that parent. A step-parent from `add_step_parent` is linked to the child with no line between the adults.
- Sibling order is set by dragging on a parent’s profile and saved with `set_sibling_order`. With no place stored, the card says brother or sister, not elder or younger, on that screen. The tree still uses a date of birth when no place was stored, as it did before.
- A profile on hold shows “Waiting for &lt;name&gt; to agree” only for names `my_sent_requests` returns. Someone the database does not name is not invented.

Half-brothers and half-sisters are named only when each has a different other parent in the tree the viewer was sent. Step-brothers and step-sisters are named only through a step-parent link the viewer was sent.

Practice mode (`src/dev/practiceShapes.ts`) adds, only in the dev server’s database: Rajesh and Pooja recorded as separated, Gaurav and Swati as partners who did not marry, Lata as Dinesh’s third wife, Dev as Sneha’s child with Mohan as a step-father, and Kabir as a brother Arjun asked the family to agree to. The sample file is unchanged.

Departures from the mockups: partners have no open knot (the brief asked for no knot). The ended-marriage words sit above the line in two short lines, so they fit between the two cards. A third marriage is a second row under the person, which the two-marriage mockup does not draw. Relation labels on cards are one line, shortened with … when very long (the full label is the hover text).
