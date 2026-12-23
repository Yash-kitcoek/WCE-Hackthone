# Drishti: technical note

Every number here comes from `node tests/report.js` (default scenario, seed 2027).

## 1. Data
Simulated in the browser by `js/data.js`, using PaySim's column style. It is not PaySim, and no figure is a PaySim result. No real person or account appears.

- 12,496 payments over 30 days, 238 fraud (1.9%), 724 customers, 784 identity records from four source systems.
- Built-in realism: daily and weekly rhythm, families sharing a phone, new phones, large honest transfers, takeovers on the victim's own phone.
- Fraud labels arrive 1 to 10 days late. Legitimate payments count as settled after 48 hours.

**Scenarios** (all start on day 22 by default): *Seasonal rush* raises honest volume and spending. *New fraud tactic* replaces most night-time account drains with several small daytime transfers into a few collection accounts; these appear rarely before the change. *Both at once* combines them. Seed, length, change day, strengths and label delay are adjustable. The same settings give the same data and results.

**Your own data:** CSVs in the PaySim format, up to 60 MB or 150,000 rows. PaySim has no devices or KYC, so one device per account is made up and the app says so.

## 2. Time split and labels
Training is days 1-14, validation 15-21 and test 22-30, never shuffled. The model goes live after day 21, so fitting and thresholds only use labels that had arrived by then: 111 frauds for training and 22 for validation. Test results use all labels, including later ones.

## 3. Features
Seventeen, all from the current payment or earlier ones. Balances after the payment are never used. Same-hour payments are read in sequence order; an imported file gets a fixed order within each hour, so shuffling its rows changes nothing. Windows expire by time, not by count.

| Feature | Computed as | Looks back |
|---|---|---|
| Amount | log(1 + amount) | current |
| Share of balance moved | amount / balance before, max 1.5 | current |
| Drains balance | share above 0.8 | current |
| Transfer, cash-out | two flags | current |
| New device | sender has history but not on this device | all |
| Accounts on device | log(1 + others) | 7 days |
| New receiver | sender has history but never paid this account | all |
| Senders into receiver | log(1 + others) | 24 hours |
| Sender payments | log(1 + count) | 24 hours |
| Night | hour before 6 | current |
| Amount vs usual | log amount minus sender's running mean | all |
| High KYC risk | flag | profile |
| Amount vs money received | ratio, max 2 | 24 hours |
| Senders into receiver | log(1 + count) | 72 hours |
| Receiver age | log(1 + days since first seen) | all |
| New receivers paid | log(1 + count) | 6 hours |

Tests check that later payments, labels and after-the-fact fields cannot change a feature.

## 4. Models
- **Logistic regression:** class-weighted, L2, Adam. Standardised with training averages only.
- **Boosted decision stumps:** 80 rounds of Newton boosting on log-loss, class-weighted.
- **Rules:** eight point rules anyone can add up by hand.

The reasons on an alert are the model's own per-feature contributions, which add up to its score.

## 5. Metrics and thresholds
- **PR-AUC** here means Average Precision over unique scores, not the trapezoid area.
- **ROC-AUC** counts a tie as half.
- Payments with equal scores are one group, so row order cannot change a result.
- **High** is the lowest threshold with precision of at least 80% on validation. **Medium** is the highest with recall of at least 90%. A payment is flagged at or above the threshold. The app measures what the chosen threshold achieves and marks a missed target.

| Model | PR-AUC val / test | ROC-AUC val / test | Medium, test: precision, recall, F1, alerts | High, test: precision, recall |
|---|---|---|---|---|
| Logistic regression | 0.792 / 0.398 | 0.993 / 0.968 | 26%, 56%, 0.36, 110 | 71%, 23% |
| Boosted trees (champion) | 0.807 / 0.346 | 0.995 / 0.973 | 42%, 27%, 0.33, 33 | 62%, 15% |
| Rules | 0.558 / 0.085 | 0.968 / 0.712 | 3%, 27%, 0.05, 491 | 50%, 4% |
| Random guessing | 0.013 / 0.010 | 0.5 | | |

## 6. Monitoring
- Overlapping windows are refused.
- Each of nine series gets PSI (ten bins from window A, empty bins floored at 0.0001) and a two-sample KS test. P-values are adjusted with Benjamini-Hochberg.
- An input is flagged when its adjusted p is below 0.05 and PSI or KS distance reaches 0.1. The 0.1 is a rule of thumb. The model score is shown for context and never counts as an input.
- Precision and recall use arrived labels with 95% Wilson intervals. "Fell" means the later interval lies entirely below the earlier one, which is a strict test.

| Reading | When |
|---|---|
| Not enough evidence | under 10 confirmed frauds in a window |
| Possible concept drift | recall or precision fell |
| Inputs shifted, performance held | an input is flagged and nothing fell |
| No material change | neither |

Input change alone is never called concept drift. Change-point and Page-Hinkley results are screening only.

## 7. Investigation
- The graph follows up to 3 steps within 1, 3 or 7 days. Limits: 70 entities, 160 links, 25 payments per entity. The page says when a limit was hit. Busy devices and merchants are shown but not followed.
- Every link stores its reason, first and last time, and up to five payments that prove it.
- Only fraud confirmed by the label clock is shown. The simulator's hidden truth is never used as evidence.
- Identity pairs share an ID, a phone prefix, or birth date plus surname. The score adds hand-set weights (name 4, ID 3, phone 2.5, birth date 2, email 1.5). It ranks pairs and is **not a probability**. A person confirms or rejects each one.
- The five steps (triage, entity linking, evidence, drift, governance) are fixed rules, not a language model. Each records what it read, what it found and whether it finished. A failed step is shown, and steps that need it are skipped.

## 8. Feedback and change control
- A challenger built at the start of day *d* trains on days up to *d*-8, sets thresholds on the 7 days before *d*, and is compared with the champion on days from *d*. No payment is shared. We chose 7 calibration days because 4 held only 2-3 known frauds.
- It uses labels that had arrived by day *d*, plus reviewer verdicts on payments at least 24 hours old. That review time is an assumption.
- Default run (day 28, no verdicts, all labels in), 1,970 payments with 17 frauds: PR-AUC 0.195 → 0.266, recall 18% → 65%, precision 30% → 22%, alerts 10 → 50.
- A proposal moves proposed → evaluated → awaiting approval → approved → promoted, or is rejected. The decider must be a risk lead with a different name from the proposer. Rollback restores an old version as a new one.
- A random sample of payments that raised no alert can be reviewed to estimate missed fraud.

## 9. Security limits
- CSV cells are checked before use and every outside value is escaped on the page. Exports guard against spreadsheet formulas. The local server only listens on your machine and refuses paths outside the app.
- Roles, sign-in and logs are in browser storage. The hash chain reveals casual edits, but anyone with the computer could rewrite it. Production needs a trusted server to enforce access.

## 10. What we would not claim
Simulated data proves how the software behaves, not how well it catches real fraud. The test period has 52 frauds and the holdout 17, so differences are uncertain.
