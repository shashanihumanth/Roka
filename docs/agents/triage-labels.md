# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

## Project labels

| Group | Labels | Rule |
| --- | --- | --- |
| Area | `frontend`, `backend`, `database`, `ci`, `infra`, `docs` | One or more |
| Priority | `P1` urgent, `P2` high, `P3` normal, `P4` someday | Exactly one |
| Type | `bug`, `enhancement` | Exactly one |
| Kind | `spec` | Only on a spec, the parent of tickets |

- `frontend` means that the ticket changes what users see. A ticket that cuts through several layers gets every area it touches.
- Propose the labels and show them to the user for approval together with the rest of the ticket.
- These come in addition to the triage roles. Wayfinder maps and tickets keep only their `wayfinder:` labels.
- When you choose the next ticket, take open tickets that are `ready-for-agent`, unblocked and unassigned, in priority order, `P1` first. A ticket is unblocked when `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by` prints 0 and its "Blocked by" line, if any, names only closed tickets. A `spec` issue is never a ticket to pick up.
