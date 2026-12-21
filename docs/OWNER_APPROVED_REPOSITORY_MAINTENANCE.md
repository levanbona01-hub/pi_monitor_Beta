# Owner-approved repository maintenance

This repository uses a manual GitHub Actions workflow for branch cleanup and PR merging. It is **not a Custom GPT** and it does not run autonomously. GPT may prepare a proposed operation and explain the evidence, but GitHub performs the action only after the repository Owner approves the individual workflow run.

## One-time repository setup (required before the workflow can execute)

1. Open **Settings → Environments** in this repository.
2. Create an environment named exactly `owner-approval`.
3. Under **Deployment protection rules**, add **Required reviewers** and select GitHub user `levanbona01-hub` (user ID `368110107`).
4. Save the environment. Do not substitute a team or another account.
5. Keep the workflow file unchanged unless the Owner reviews the security implications.

The workflow queries the environment configuration before it starts and again immediately before the privileged action. It fails closed if the required-reviewer rule for the Owner is missing or cannot be read. GitHub's Environment approval prompt is the per-operation consent gate; approving one run does not authorize any later run.

## Run the workflow

After this change is reviewed and merged into `main`:

1. Open **Actions → Owner-approved repository maintenance → Run workflow**.
2. Select exactly one operation:
   - `delete_merged_branch`: provide the exact branch name and a reason.
   - `merge_approved_pr`: provide the exact PR number and a reason.
3. Review the request details in the workflow run.
4. The workflow pauses at the `owner-approval` environment. The Owner must inspect the exact target and approve or reject that run in GitHub.
5. Only after approval does the job re-check the safety conditions and perform the operation.

## Built-in safeguards

### Branch deletion
- Rejects the default/protected branch names.
- Refuses to delete a branch referenced as either the head or base of any open PR.
- Requires at least one merged PR whose head branch is the exact target.
- Deletes only the specified branch ref; it does not delete commits, PRs, issues, tags, or repository data.

### PR merge
- Requires the exact PR to be open, non-draft, and targeting the repository default branch (prevents merging a stacked PR out of dependency order).
- Requires GitHub to report it mergeable.
- Refuses a PR with a `CHANGES_REQUESTED` review decision; repository review rules and the separate Owner Environment approval still apply.
- Requires at least one status check and every reported check to be successful.
- Uses the reviewed head SHA as a lease in the merge request, preventing a changed head from being merged unnoticed.
- Uses squash merge. Repository rules still apply; GitHub may reject a merge if additional protections are unmet.

## Explicit non-goals

- No automatic branch deletion after merge.
- No auto-merge or scheduled cleanup.
- No force-push, ref rewrite, branch recreation, PR closing, or branch deletion for an unmerged PR.
- No deployment, D1 migration, Cloudflare action, or secret handling.
- GPT must present the exact proposed target, reason, PR/branch status, and evidence to the Owner before requesting approval. The Owner may reject any run.

## Permission model

The workflow uses the repository's `GITHUB_TOKEN` with only the permissions needed to inspect environment rules, delete refs, and merge PRs. It does not use a personal access token or store a separate credential.


## Validation checkpoint — 2026-12-21

- PR #63 current workflow branch HEAD at checkpoint: 54da5772f772822584748959ac1ab23427b2c5f5.
- The previous Beta Wallet/RBAC workflow runs were cancelled during the repository Actions queue cleanup; they are not test passes.
- This checkpoint triggers fresh exact-head Beta Wallet and RBAC workflows. Record both run IDs and inspect their conclusions before treating the PR as CI-validated.
- The manual Owner-approved maintenance workflow has not been invoked. The repository Environment named owner-approval, its required reviewer list, the OWNER_USER_ID variable, and branch protection/ruleset state still require verification by the repository Owner.
- No merge, branch deletion, repository setting change or destructive action is authorized by this documentation update.
