# FinTrace: Technical Note

All figures come from the deterministic run (seed 2027). The in-app *Method & limits* page recomputes them live.

## 1. Dataset source and provenance
- **Synthetic**, generated in the browser by `js/data.js` in the **PaySim schema** (step, type, amount, origin, destination, balance before). It is not PaySim, and no figure here is a PaySim result.
- 12,503 transactions over 30 days (720 hourly steps). 230 are labelled fraud (**1.8%**, deliberately imbalanced).
- 724 customers with KYC-style fields (synthetic names, phone, DOB, city, KYC risk), plus devices, 60 merchants and 24 synthetic mule accounts. There are 784 identity records from four source systems, including duplicates with inconsistent identifiers and near-miss different people.
- **Realistic noise:** diurnal and weekly cycles, households sharing a device, new phones, legitimate large transfers, and takeovers on the victim's own device.
- **Evolving behaviour:** from day 22 there is a legitimate festival surge (volume +35%, merchant spend ×1.45). In the same period fraud shifts from night-time account drains to daytime scam payments split across several mules (a new tactic).
- **Delayed labels:** fraud is confirmed 1–10 days after the payment (chargeback). Legitimate payments settle after 48 hours.
- No real customer or personal data is used.

## 2. Preprocessing and features
There are 13 **past-only** features, computed in time order from state that only includes earlier events. They are: log amount, share of balance moved, drain flag, transfer and cash-out flags, new device for the sender, number of accounts on the device in the last 7 days, new receiver, receiver fan-in over 24 hours, sender velocity over 24 hours, night-time, amount versus the sender's usual, and high KYC risk. Post-transaction balances are excluded because they leak the label. Features are standardised using training-window statistics only.

## 3. Detection approach
| Model | Notes |
|---|---|
| Logistic regression (baseline) | class-weighted, Adam, L2; exact per-feature contributions |
| Boosted decision stumps (champion) | 80 Newton boosting rounds on log-loss, class-weighted; exact contributions |
| Transparent rules | 8 hand-set point rules a reviewer can recompute |

**Time-aware split:** train on days 1–14, validate on days 15–21, test on days 22–30. There is no shuffling. Thresholds are **frozen on validation**: High is the lowest threshold with precision ≥ 80%, and Medium is the highest threshold with recall ≥ 90%.

## 4. Key results (offline, full synthetic ground truth)
| Model | Val PR-AUC | Test PR-AUC | Test ROC-AUC |
|---|---|---|---|
| Logistic regression | 0.801 | 0.200 | 0.822 |
| **Boosted stumps** | **0.840** | **0.247** | 0.819 |
| Rules | 0.634 | 0.139 | 0.765 |
| No-skill | 2.23% | 1.35% | 0.5 |

The large validation-to-test drop is expected: the test window contains the new fraud tactic. This is the concept-drift case the monitor is designed to surface.

**Feedback-informed challenger** (boosted stumps retrained on days 1–26, using only labels matured by day 26 plus reviewer verdicts), evaluated in hindsight on days 27–30: PR-AUC rises from **0.121 to 0.216**, and recall at the frozen Medium threshold rises from **48% to 72%**, with about the same number of alerts. It is adopted only after a different, named risk lead approves it.

## 5. Time-window comparison and monitoring
- You choose windows A and B and a feature (amount, share of balance, score, hour, velocity or fan-in). The monitor reports **PSI** (decile bins of A) and **two-sample KS**.
- Alert rate per window, with Wilson 95% intervals.
- Precision and recall on **matured labels only**, with Wilson intervals. Unmatured labels are excluded, not assumed legitimate.
- The output is labelled as data change, performance change, both, or none. It is always phrased as *a reason to investigate, not a verdict*.
- Default comparison (D8–21 vs D22–30): little input shift, but performance changed, which is *consistent with* concept drift. The control comparison (week 2 vs week 3) reports no material change.
- **Formal detectors** on daily series: Page-Hinkley; the best single change point, classified as *sudden* (a step fits better) or *gradual* (a trend fits as well); and lag-7 autocorrelation for *recurring* (weekly) patterns.
- **Legitimate-change analysis:** a per-type breakdown (the shift concentrates in PAYMENT, i.e. merchant spend, with no rise in its fraud rate, which suggests seasonality), plus weekday-adjusted expected volume.

## 6. Investigation
- **Linked records:** transactions within ±1, 3 or 7 days sharing the sender, receiver or device, in timestamp order, each with the reason it is linked.
- **Multi-hop graph** (1–3 hops): popular hubs are shown but not expanded, and the graph is capped at 70 entities (the UI says when it is truncated). It also shows the shortest paths to mule accounts or receivers of matured fraud.
- **Evidence agents** (deterministic rules, no LLM): triage, link, label, path and drift agents feed a policy agent, which suggests a priority. They never decide.
- **Entity resolution:** blocking on ID, phone prefix and DOB + surname, then Jaro-Winkler similarity and field agreement, combined into Fellegi-Sunter-style log-odds. Matches fall into match, probable and possible bands, and a person must confirm or reject each one.

## 7. Feedback and governance
- Verdicts (suspicious / likely legitimate / needs review) go into an **append-only, hash-chained** log. A new verdict supersedes an older one, but nothing is edited.
- These verdicts are used for: reviewed precision by band (biased toward top-scored alerts, and the UI says so), agreement with late labels, and training the feedback-informed challenger.
- The threshold lab compares a candidate with the active version on validation and on matured test labels. A change is saved as a proposal with a rationale. **Four-eyes rule:** only a risk lead can approve, and never their own proposal. Rollback is supported, and every action lands in the hash-chained audit trail.
- There is no automatic retraining or threshold change.

## 8. Limitations
- Simulated data, so the metrics will not transfer to a real bank. 30 days cannot show yearly seasonality.
- The test window is small (67 fraud cases), so metrics are noisy. Confidence intervals are shown where it matters.
- Challenger evaluation uses hindsight labels. In production it would run once those labels mature.
- The sign-in is a demo identity to illustrate roles, not security. Storage is per browser. The hash chain shows tampering but is not cryptographic.
- Proposed extensions: ingest the real PaySim or IEEE-CIS data, add LLM-written narratives on top of the rule-based agents, server-side storage, and real authentication.
