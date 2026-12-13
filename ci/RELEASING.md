# Automated SoloPup releases

The npm trusted publisher must bind `solopup-memory` to:

- GitHub owner: `OakcoderX`
- Repository: `solopup-memory`
- Workflow filename: `publish.yml`
- Environment: `npm`
- Permission: direct `npm publish` (stage-only would still require manual approval)

The workflow uses GitHub-hosted runners and OIDC. It needs no stored npm write
token. A first successful actual publish must validate a new binding within two
days, according to npm's current policy.

Update package.json, version.mjs and CHANGELOG.md. Preview tags must be
reachable from main. A stable tag must point at the matching
`release/<version>` branch descended from main, so the new default
installation instructions can wait there until the npm release is verified.
Every tag must exactly match the package version. A beta goes to `beta`, a release candidate goes to `next`, and a
stable version goes to `latest`. The npm environment must allow the intended
release tag. Release candidates do not alter the default market entry.

## Real-model signoff for stable releases

1. Dry-run **Publish SoloPup Memory** on the staged release branch. Download
   and unzip the `tested-npm-release` artifact. Use its tarball, manifest and
   checksums together. Repacking the same files with a different Node, npm or
   gzip can change the archive SHA-256.
2. Use a normal macOS GUI login with the intended DSH Desktop version. Start an
   isolated desktop instance with a separate `DSH_HOME` and Electron user-data
   directory. Initialize that instance first and confirm the chosen live model
   can answer a synthetic prompt. If opening the desktop or contacting the
   model fails, record the environment failure and stop before tagging.
3. With the isolated instance closed, install the artifact's tarball into its
   `desktop` profile. Reopen it, verify the loaded version in `memory_status`
   and compare the pinned install source with `SHA256SUMS`. Use only synthetic
   workspaces and records for the checks below. Save minimal evidence from
   the actual tool calls, model responses and delivery files.

| Receipt key | Pass condition |
| --- | --- |
| `upgrade_readback` | Create a synthetic rule on the published stable version, install the candidate, restart Desktop and recover the rule. |
| `rollback_readback` | Reinstall the published stable version in the isolated profile, restart and recover the stored rule. Restore the candidate for the remaining cases. |
| `fresh_rule_and_exception` | Record a default and a named exception in one workspace. In fresh sessions, the live model recalls and applies each to the right task. |
| `withdrawal_and_scope` | A second workspace cannot retrieve the first workspace's project rule. After withdrawing its source, a fresh session in the first workspace can no longer retrieve the original rule or its source text, including through recent daily notes and weekly summaries. |
| `delivery_positive_and_negative` | A file written by the live model follows the applicable rule and shows the expected review trace. A read-only control turn leaves files untouched and does not trigger delivery review. |

For the withdrawal check, record a synthetic rule with a unique value. In a fresh
session after withdrawal, search for the subject without repeating the value.
Inspect both exact and ranked tool results, including note excerpts. The absence
of a formal record alone does not pass this check if a note returns the original
value. Keep the other workspace as a scope control.

For 0.32, exercise the default and exception again after a native context
refresh that retains the earlier SoloPup payload and emits the continuation
marker. Read both deliverables back. For the withdrawal check, also compact
prior history that refers to the old value, then confirm the model follows the
current rule. Record which requests used the marker and which followed
compaction as observations in the desktop receipt.

For the 0.32 native receipt, run the stock compaction check alongside the
single-copy test against the same archive.

```sh
node eval/probe-turn-memory-history.mjs --candidate "$CANDIDATE_TGZ" \
  --require-unique --require-clean-summary --report release-evidence/0.32.0-native-parity.json
```

The 0.32 archive also needs two cold rollback receipts against the exact
candidate archive. Use the pinned dev.4 and public 0.30.0 archives with the
official rc.5 macOS host. The public test reopens separate isolated sessions
after a normal shutdown and SIGKILL and checks the adapter request, current
search results and raw log.

```sh
node eval/probe-turn-owned-reopen.mjs --candidate "$CANDIDATE_TGZ" --baseline "$DEV4_TGZ" \
  --report release-evidence/0.32.0-cold-rollback.json
node eval/probe-public-cold-rollback.mjs --candidate "$CANDIDATE_TGZ" --baseline "$PUBLIC030_TGZ" \
  --report release-evidence/0.32.0-public-cold-rollback.json
```

The desktop operator records a sanitized `release-evidence/<version>.json`
with `passed`, `pluginVersion`, `archiveSha256`, `hostVersion`,
`frontend: "native-macos-dsh"`, `liveModel: true`, `model`, `modelCalls`,
`workflowRunUrl` (the GitHub dry run), and the five booleans under `checks`.
Count only actual model calls in the isolated desktop run. All checks must
pass. Record failed or blocked attempts as diagnostic evidence outside the
passing receipt. SDK and mock runs remain useful smoke tests.

Validate the receipt against the extracted CI artifact before committing it:

```sh
node ci/release.mjs verify-desktop /path/to/extracted-artifact "release-evidence/$version.json"
```

The receipt ships as a GitHub release asset and stays outside the npm archive.
The workflow checks it against the bytes it will publish. If the archive hash
changes, repeat desktop acceptance on the new artifact before tagging.

The pipeline runs source tests on Linux and macOS, tests the actual packed
archive, and runs the DSH long-history probe against those exact archive bytes.
The publisher requires the passing probe receipt to match the archive digest.
It waits
for the public npm download and checks SHA256/SHA512. Identical already-published
versions are verified without republishing; a different immutable version fails.
After the archive and expected dist-tag are verified, it creates the GitHub
release. Stable releases fast-forward main to the tested release and update the
repository-managed market index.
Once a stable entry exists, preview releases leave the default entry alone.

All correctness gates block on both platforms. Shared Linux and Mac runners
both showed absolute timing variation above the original local Mac 5ms budget.
Hosted CI therefore compares three paired baseline/candidate runs on the same
machine against the immutable beta.3 archive (SHA256 pinned in eval-gate.mjs).
It blocks median regressions above 25 percent or 0.25ms scheduling allowance.
Raw absolute 5ms misses remain explicit in release receipts; they are not called
passes. The separate local Mac gate and its 5ms threshold remain unchanged.

For a rehearsal, manually run **Publish SoloPup Memory** with `dry_run=true` and blank
tag. No npm publish, GitHub release or market mutation occurs. For recovery,
rerun the same release tag; do not delete a published npm version. A failed
registry-propagation check requires status inspection, not another publish.

Retries and manual recovery do not submit a publicly missing version again by
default: 404 can mean registry scanning is still pending. Inspect authenticated
npm version status first. Only if it confirms no submission, dispatch on the
existing version tag with `dry_run=false` and `confirm_unsubmitted=true`. An already
public identical version is verified without another upload. Dispatch a release
with the GitHub ref set to that version tag. The npm environment refuses main refs.

GitHub environment `npm` permits version tags, and the npm publisher must name
that same environment. Only the publish job receives `id-token: write`; the
separate GitHub/market job receives repository write permission. Account changes
and changes to this trust configuration may still require the owner's security
key. Do not enable a broad 2FA bypass or store account credentials in the repo.
