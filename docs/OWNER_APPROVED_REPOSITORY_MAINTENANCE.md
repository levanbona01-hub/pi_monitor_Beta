# Owner-approved repository maintenance preflight

This repository uses a manual GitHub Actions workflow to inspect a proposed PR merge or merged-branch cleanup. It is **preflight only**: the workflow never merges a PR and never deletes a branch. The final mutation must be performed manually in GitHub UI, where repository rules, merge queue, and current PR references can be checked at the moment of action.

## One-time repository setup

1. Open **Settings → Environments** in this repository.
2. Create an environment named exactly `owner-approval`.
3. Under **Deployment protection rules**, add **Required reviewers** and select the repository Owner.
4. Set the repository Actions variable `OWNER_USER_ID` to the Owner's numeric GitHub user ID.
5. Ensure the `owner-approval` environment has exactly that one User reviewer and set **Administrator bypass** to **Disabled**. The workflow fails closed if `can_admins_bypass` is not `false`, or if the environment/variable is missing or differs.
6. Dispatch the workflow from the repository default branch only. Runs requested from another branch or tag are rejected before the Environment gate.
7. Keep the workflow file unchanged unless the Owner reviews the security implications.

The workflow checks the default-branch dispatch ref and environment reviewer/bypass configuration before preflight and again after the Environment approval gate. Approving one run does not authorize any later run.

## Run the preflight

After this change is reviewed and merged into `main`:

1. Open **Actions → Owner-approved repository maintenance preflight → Run workflow**.
2. Select exactly one operation:
   - `preflight_delete_branch`: provide the exact branch name and a reason.
   - `preflight_merge_pr`: provide the exact PR number and a reason.
3. Review the exact target SHA and the safety evidence in the workflow summary.
4. The workflow pauses at the `owner-approval` environment. The Owner must inspect and approve or reject that individual preflight.
5. After approval, the workflow re-checks the target and emits manual next steps. It performs no repository mutation.

## Preflight safeguards

### Candidate branch deletion
- Rejects the default branch and protected branch names.
- Refuses a branch referenced as either the head or base of any open PR.
- Requires the current branch SHA to match the exact head of a merged PR.
- Rechecks the branch SHA and open-PR references after Owner approval.
- Does not call the GitHub delete-reference API. That API has no compare-and-swap condition covering a newly opened PR; the Owner must re-check references and delete manually in GitHub UI.

### Candidate PR merge
- Requires the exact PR to be open, non-draft, and targeting the repository default branch (prevents merging a stacked PR out of dependency order).
- Requires GitHub to report it mergeable, no `CHANGES_REQUESTED` review decision, and all reported status checks successful.
- Rechecks the exact head SHA, review decision and status rollup after Owner approval.
- Does not call the PR merge API. Before merging, the Owner must verify the default branch has server-side protections requiring an approving review, dismissing stale approvals, and requiring both Beta Wallet and RBAC Team checks. If those protections are absent or incomplete, do not merge. Then merge through GitHub UI or the configured merge queue so GitHub enforces review and check state at the actual merge time.

## Explicit non-goals

- No automated branch deletion or PR merge; the workflow is preflight-only.
- No auto-merge, scheduled cleanup, force-push, ref rewrite, branch recreation, PR closing, or deletion of an unmerged branch.
- No deployment, D1 migration, Cloudflare action, or secret handling.
- GPT must present the exact proposed target, reason, PR/branch status, and evidence to the Owner before requesting preflight approval. The Owner may reject any run.

## Permission model

The workflow uses a read-only `GITHUB_TOKEN` with `actions: read`, `contents: read`, and `pull-requests: read`. It does not use a personal access token or store a separate credential.

## Validation checkpoint — 2026-12-21

- Previous workflow head `1d039646806370ad08c14c1048589db1a6d69f57` passed Beta Wallet run `50733528471` and RBAC Team run `50733528470`.
- The unsupported `administration` permission was removed from the GITHUB_TOKEN permission map.
- Current workflow design is preflight-only; no merge/delete action has been invoked.
- The `owner-approval` Environment, required reviewer identity, `OWNER_USER_ID` variable and branch protection/ruleset state still require verification by the repository Owner.
- No merge, branch deletion, repository setting change or destructive action has occurred.


## Latest security remediation — 2026-12-21

- Both the preflight and post-Environment gates require `can_admins_bypass == false` and exactly the configured Owner as the sole required reviewer.
- The dispatch ref must equal the repository default branch; this is checked before preflight and again after approval.
- The supplied reason is normalized to one line, capped at 500 characters, stripped of backticks, and displayed only as inline code in the summary. This prevents newline/Markdown injection from adding forged approval bullets.
- GITHUB_TOKEN remains read-only. No merge or branch-delete API is called.
- Exact current workflow head and CI status are recorded in PR #63; Owner setup and environment settings still require manual verification.
