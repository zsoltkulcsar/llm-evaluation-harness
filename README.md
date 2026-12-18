# LLM evaluation harness

Turn changes to prompts and models into reviewable diffs in GitHub Actions.

**Status** · Project brief. Implementation and benchmark results are pending.

## Problem

A prompt or model update can fix one example and quietly break another. Without a repeatable comparison in CI, teams find the regression after release.

## Proposed implementation

Version a golden dataset with the prompts. Run deterministic checks for output shape and required fields first, then use an LLM judge with a fixed rubric for qualitative criteria. Run on every pull request and post a score table against the baseline. Use cached or synthetic fixtures for untrusted PRs so provider keys stay in trusted runs.

## Evaluation plan

Run two models against two prompt versions on the same held-out cases. Compare quality and cost per run, record the scorer version, and introduce a known regression to test whether the PR check catches it.

## Stretch goal

Persist run metadata and scores for a history dashboard.
