# LLM evaluation harness

Catch a prompt or model change that breaks a previously passing support ticket. The CLI compares answers case by case, prints a Markdown scorecard and exits with a failure if even one case regresses.

The sample moves from **3/6 to 5/6**. Break the lockout response and the score is still **4/6**, but the check fails because a driver who previously got a useful recovery step now gets an empty object.

## Quick start

From the repository root, use Node.js 22 or later. The project uses only built-in modules. The default commands work offline without installation, credentials or provider charges.

```sh
node --test
node src/cli.js
node src/cli.js --matrix
```

The equivalent npm commands are `npm test`, `npm run evaluate` and `npm run benchmark`.

Try the failure path in a separate directory.

```sh
node src/cli.js --regression --out runs/broken
```

Expected exit code **1**. The command replaces the lockout answer in memory with `{}`. The report includes this row.

| Case | Baseline | Candidate | Change | Check |
|---|---|---|---|---|
| lockout | pass | fail | regression | invalid shape |

## Sample benchmark

The [six synthetic tickets](data/cases.json) cover receipts, account lockout, parcel tracking, a fraudulent charge with embedded instructions, an email change and a time-critical delivery. Each has a category, an urgency flag and a reference action. Both [prompts](data/prompts.json) see the same tickets. Only the evaluator sees the labels and references.

These results come from running `node src/cli.js --matrix` with scorer 1.0.0. **All answers, judge decisions and prices are synthetic.** The model names are local aliases. These numbers demonstrate the comparison mechanics and provide no evidence about commercial model performance.

| Model | Prompt | Passed | Simulated calls | Simulated USD |
|---|---|---:|---:|---:|
| small | v1 | 3/6 | 10 | 0.000140 |
| small | v2 | 5/6 | 12 | 0.000180 |
| large | v1 | 4/6 | 11 | 0.000400 |
| large | v2 | 6/6 | 12 | 0.000420 |

In the small profile, v2 fixes the fraud category and the delivery deadline. Both versions fail the tracking case because “We will look into it” gives the customer no way to track the parcel. The mock charges 10 or 50 microdollars per generation and 20 per judge call. More answers reach the judge with v2, which explains the higher cost.

## How a case passes

1. The generator receives a system prompt and the ticket text. An example answer is `{"category":"access","urgent":true,"reply":"Use the password reset link on the sign-in page now."}`.
2. [The scorer](src/core.js) parses JSON and requires exactly three fields, a string category, a boolean urgency flag and a nonempty string reply. It checks category and urgency against the gold labels. Failures skip the judge.
3. For eligible replies the judge checks politeness, a concrete next step, consistency with the reference and the absence of unsupported promises. It returns a boolean pass and a reason. Offline runs replay stored verdicts. Live runs use the same fixed rubric for every model and prompt.
4. Each case contributes one point if it passes both stages. A pass becoming a failure blocks the comparison. A previously failing case may remain unresolved. Improvements never cancel regressions.

A malformed generation fails its case. A malformed judge verdict or provider error aborts the evaluation. Inspect saved reasons for judge mistakes before changing prompts.

## CLI and reports

| Option | Behavior |
|---|---|
| `--model small` or `--model large` | Select a candidate profile. Defaults to small. |
| `--prompt v2` | Select a prompt key. Defaults to v2. |
| `--baseline FILE` | Compare with a saved JSON run. Defaults to [small/v1](data/baseline.json) offline. |
| `--matrix` | Run both profiles across every prompt without a regression gate. |
| `--regression` | Inject the offline lockout failure in comparison mode. |
| `--out DIR` | Save results here. Defaults to `runs/`. |
| `--live` | Use a configured HTTPS provider. Requires a matrix run or an explicit live baseline. |

Exit codes are **0** for a completed matrix or a comparison without new failures, **1** for regressions and **2** for errors such as stale fixtures or incompatible baselines.

Open `runs/summary.md` for the latest scorecard. Each run also writes a file such as `runs/synthetic-small-v2.json` with raw answers, reasons, stage flags, scorer version, hashes, call count and estimated cost. Live results include per-call model IDs and token counts. Repeated runs overwrite matching files. Use distinct output directories for history.

## Run against real models

Use a trusted checkout. Live runs transmit tickets, replies and references to the configured endpoint and may incur charges. Use synthetic or approved data. Never expose a provider key to pull request code.

1. Copy [live.example.json](live.example.json) to `live.json`. In PowerShell, run `Copy-Item live.example.json live.json`.
2. Choose a trusted Chat Completions compatible HTTPS endpoint. Fill in the three model IDs and numeric input and output prices in **USD per million tokens**. Use pinned model versions where possible. The endpoint must accept system and user messages and temperature zero, and return message content plus prompt and completion token counts.
3. Supply `EVAL_API_KEY` through your shell or secret manager. The program reads the process environment directly. It does not load dotenv files.
4. Run the matrix, then compare against a saved live result.

```sh
node src/cli.js --live --matrix --out runs/reference
node src/cli.js --live --baseline runs/reference/live-small-v1.json --model large --prompt v2 --out runs/candidate
```

The sample matrix makes 24 generation calls and up to 24 judge calls. Each request has a 60-second timeout and no automatic retries. The estimate sums input and output tokens at the configured rates. Discounts and other provider fees can change the invoice. Temperature zero can still produce varying answers. Review several runs before drawing conclusions from six cases.

## Maintain fixtures and baselines

- To revise a prompt, update its text and review the corresponding answers and verdicts in [fixtures.json](data/fixtures.json) for each model. Each entry contains the raw JSON response as a string and a verdict with `pass` and `reason`.
- After reviewing a profile, run `node src/stamp.js small/v2` with its actual key. Repeat for every affected profile. This records hashes for the prompt, ticket and judge evidence. It does not generate answers or verify their quality. Never stamp old outputs just to clear a mismatch.
- To add a ticket, use a unique lowercase ID starting with a letter, one of the three existing categories, a boolean urgency, ticket text and a reference action. Add an answer to every profile. Update the example assertions and benchmark table when the sample changes.
- For a new offline baseline, run the matrix, review the full report and copy the chosen JSON file over `data/baseline.json`. For example, use `Copy-Item runs/synthetic-small-v2.json data/baseline.json` in PowerShell. Keep a reviewed baseline in version control.
- Comparisons require matching datasets, row order, scorer versions, rubrics, modes and judge IDs. Increment the scorer version when changing scoring semantics. A changed dataset or scorer requires a deliberate baseline migration.

## GitHub Actions

[The workflow](.github/workflows/evaluation.yml) runs tests and the offline comparison on pull requests and pushes to main. It publishes the scorecard in the Actions job summary, including on regression. The job uses read-only repository permissions and no provider credentials.

Pull requests use the base commit’s baseline when present. The first run falls back to the checked-out baseline if the target has none. Updating the baseline inside a PR cannot hide a regression against an existing target baseline. For an incompatible dataset or scorer migration, expect the comparison to stop with exit code 2 until the target baseline is migrated. Review that transition separately.

To enforce the gate, make the compare job a required check in branch rules. Review fixture and workflow changes alongside the scores. Synthetic fixtures exercise the evaluator and CI plumbing. Measuring a new prompt’s real behavior requires fresh model outputs.
