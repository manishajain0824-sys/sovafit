# Claude token use and Max vs Ultra (9 Dec 2026)

Docs only. Script: `docs/reports/token-usage.py` (read-only; run `python3 -I docs/reports/token-usage.py`). No keys, emails or transcript text are included.

## How to read this
A "token" is a unit of text Claude reads or writes. Four kinds are counted: new input, output, cache write, and cache read. A cache read is Claude re-reading a conversation it already holds, billed at about a tenth of new input, but it happens on every turn. "Raw total" adds all four, so it is dominated by cache reads. M = tokens (millions). Days are UTC.

## Data and gaps (read first)
- Source: 1,245 transcript files under `~/.claude/projects` (about 64,000 assistant calls after removing duplicates). Matches the 8 Dec audit (13,051M) within 1%.
- **Nov 25 and 26 have no data at all; Nov 27 has 31 calls.** The real baseline is Nov 28 to Dec 5 (8 days).
- **Dec 7 has 1 call** (no work, or missing transcripts; cannot tell). Dec 6 is partial (1,050 calls). Dec 9 is still running, and Dec 10 UTC is a few hours.
- So "current" has only about 2.5 busy days (Dec 6, 8, 9). Treat comparisons as early signals, not proof.
- **No billing data, no plan usage-meter data, no dollar figures.** Cost is not computed. Subagent counts per day are not in this script; the 8 Dec audit counted 1,142 subagents and 20 main sessions over 12 days.
- Test scratch sessions (`rbtest`, scratchpad folders) are included in token sums (negligible: 7 calls) and excluded from concurrency.

## Per day
| Day | Calls | Raw total | Cache hit |
|---|---|---|---|
| Nov 28 | 5,697 | 1,456M | 98.4% |
| Nov 29 | 7,278 | 1,773M | 98.4% |
| Nov 30 | 6,607 | 1,469M | 98.3% |
| Dec 1 | 6,271 | 1,605M | 96.9% |
| Dec 2 | 6,268 | 1,425M | 98.2% |
| Dec 3 | 8,931 | 1,458M | 97.4% |
| Dec 4 | 4,699 | 850M | 97.6% |
| Dec 5 | 5,831 | 1,019M | 97.6% |
| Dec 6 (partial) | 1,050 | 167M | 97.2% |
| Dec 7 | 1 | ~0 | n/a |
| Dec 8 | 8,074 | 1,516M | 98.4% |
| Dec 9 (partial) | 2,873 | 418M | 97.3% |
| Dec 10 UTC (partial) | 234 | 19M | 96.2% |

## Baseline (Nov 25 - Dec 5) vs current (Dec 6 - today)
| | Baseline | Current |
|---|---|---|
| Calls | 51,613 | 12,232 |
| Raw total | 11,056M | 2,122M |
| Average per busy day | about 1,380M (8 days) | about 1,500M on Dec 8, the one full day |
| Output tokens | 33.1M | 6.6M |
| Cache hit ratio | 97.9% | 98.1% |

By model (raw total, share of period):
| Model | Baseline | Current |
|---|---|---|
| Opus | 10,455M (94.6%) | 1,870M (88.1%) |
| Sonnet | 319M (2.9%) | 196M (9.2%) |
| Fable | 282M (2.6%) | 46M (2.2%) |
| Haiku | under 1M | 9M (0.4%) |

Main session vs subagent:
| | Baseline | Current |
|---|---|---|
| Main sessions | 3,598M (32.5%), all Opus | 807M (38.0%): Opus 737M, Sonnet 70M |
| Subagents | 7,458M (67.5%) | 1,315M (62.0%) |
| Subagent mix | Opus 6,858M, Sonnet 319M, Fable 282M | Opus 1,133M, Sonnet 126M, Fable 46M, Haiku 9M |

Plain reading:
- The routing rules work in direction: Opus share fell from about 95% to 88% and Sonnet rose from 3% to 9%. Opus is still the bulk.
- Daily volume has **not** clearly dropped: Dec 8 (1,516M) is level with the baseline average. The saving is not yet visible.
- Cache hit is about 98% in both periods, so caching works. The cost is long contexts re-read on every turn (the audit estimates cache reads are about 70% of cost). Cutting that needs shorter sessions and fewer long subagent runs, not better caching.
- Main sessions are a bigger share now (38% vs 33%), because subagents shrank faster than main.

## Usage pattern
- **Concurrency:** active main sessions in the same UTC hour: baseline up to 4 (average 1.3 in active hours); current up to 12 (average 2.3). Parallel sessions roughly tripled at peak. Many sessions in one hour is exactly what exhausts a weekly allowance faster.
- **Opus review share:** not measured by this script. The 8 Dec audit measured review at 1,005M of 13,051M (about 8%), with builders (4,925M, about 38%) the largest cost. That was before the new routing.
- **Subagents:** about 62-68% of tokens in both periods.

## Max vs Ultra
Public facts (Anthropic help center, checked 9 Dec):
- Ultra: $200/month, "10 times the Pro plan's usage every week", weekly limit across all models plus a separate weekly limit for Fable; verified accounts have no five-hour limit; Claude Code included; usage shared across Claude apps and Claude Code. Max 20x was renamed Ultra at no price change. Source: [What is the Ultra plan](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan).
- Max (the 5x tier, $100/month): see [What is the Max plan](https://support.claude.com/en/articles/11049741-what-is-the-max-plan). Third-party coverage says the weekly allowance is about 5x Pro on Max and 10x on Ultra; Anthropic does not publish absolute token numbers, so the exact weekly cap in tokens is unknown. Opus-specific weekly rules are reported inconsistently; check Settings > Usage.
- I could not verify from public pages which plan the owner is on today. The audit and token-budget runbook call it "Max plan"; this report assumes that.

What the data implies:
- Heavy and bursty: about 1,400-1,500M raw tokens on a busy day, Opus-dominated, up to 12 sessions in one hour. That is a power-user pattern where the weekly cap, not the five-hour cap, is the likely limit.
- Ultra gives about 2x the weekly allowance of the Max 5x tier for 2x the price. Moving up only helps if the owner is actually hitting the weekly cap.
- We have no evidence of limit hits: no usage-meter or rate-limit data exists in the transcripts. So a clear upgrade case cannot be made from this data.

Recommendation:
1. **Stay on the current plan and do not upgrade yet.** Reason: routing changes (Sonnet/Haiku, shorter sessions, batching) are new and not yet measurable over a full week; the one full post-change day is level with baseline.
2. **Upgrade to Ultra only if** Settings > Usage shows the weekly bar reaching about 90% before the reset on two separate weeks despite the routing rules, or work is blocked by limits during a release.
3. **Downgrade check:** if weekly use stays under about 50% for two weeks after Dec 10, a lower tier may be enough. Verify the figure first.

## Measure next
- Read Settings > Usage (weekly % and reset day) every Monday and record it in `~/sovafit-ops`. This is the missing key number.
- Re-run the script weekly; compare full weeks (Dec 8-14 vs Dec 15-21), not partial days.
- Add per-task-type and subagent counts (the audit's `sub2.py` classifier) and Opus review share per week.
- Track peak concurrent sessions; cap parallel builders at about 3 if the weekly bar runs high.
- Keep transcripts: Nov 25-26 and Dec 7 gaps mean the retention or logging setting should be checked.
