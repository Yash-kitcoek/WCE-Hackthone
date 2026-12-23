# Demo script, questions and checklist

## Five minutes
Press **Reset demo** first.

| Time | Do | Say |
|---|---|---|
| 0:00 | Landing page, then Overview | "Fraud changes its habits. Drishti notices. This month has a busy season and a new scam starting on the same day." |
| 0:40 | Sign in as Asha. Open **Connect**, press **Run the five steps** | "Here is why this payment scored high, and what surrounds it. Every link names the payments that prove it." Open *What supports each link*. |
| 1:30 | Record **Suspicious** with a note | "The verdict is kept for good and later checks the model." |
| 1:55 | **Monitor** | "Payments changed, and the detector got worse. Those are two separate findings. Neither proves fraud." |
| 2:30 | **Scenario lab**, compare all three | "With only a busy season, Drishti says performance held. It does not cry wolf." |
| 3:05 | **Feedback → Retrained challenger**, train, move the label clock | "Trained, tuned and tested on separate days. It catches 11 of 17 instead of 3, but raises 50 alerts instead of 10. That is a trade-off for a person to judge." |
| 3:45 | **Submit for approval**, then show the disabled Approve button | "Asha cannot approve her own proposal." |
| 4:05 | Sign in as Rahul, **Approve**, **Make active** | "A second person decides, and the version changes in the header." |
| 4:35 | **Audit trail**, then roll back | "Everything is logged and can be undone." |

The simulated reviewers under *Verdicts & review* can add up to a few extra labels, so challenger numbers may differ slightly if you use them first.

## Likely questions
1. **How do you avoid leakage?** Features only read earlier payments, days are never shuffled, and labels that had not arrived are left out. Tests check all three.
2. **Why simulated data?** Real bank data is not available to us, and PaySim has no devices or late labels. The app also loads PaySim files.
3. **How do you tell types of drift apart?** Input tests and performance on confirmed labels are separate. We say "possible concept drift" only when performance falls.
4. **Why a graph?** One scam payment looks small. Several victims paying the same account does not.
5. **Why several models?** Rules are easy to read, logistic regression is a fair baseline, and boosted trees find combinations. We show all three, even where the champion loses.
6. **What is entity resolution?** Spotting that "R. Kumar" and "Kumar, Ravi" may be one person. We show evidence for and against, and a person decides.
7. **How does label maturity work?** Each payment has a date its label arrives. The label clock hides anything later.
8. **How does the challenger work?** Older days for training, the next seven for thresholds, later days to compare.
9. **Why human approval?** More alerts cost staff time and customer trust. That is a business decision.
10. **Is it ready for production?** No. It needs a server, real sign-in, and testing on real data.
11. **How are logs protected?** Each entry includes the hash of the one before it, so casual edits show. Browser storage is not secure.
12. **How would it scale?** Move features and scoring to a stream processor, logs to a database, and keep the same checks and approval steps.

## Before you present
- [ ] The live link opens, and so does `node serve.js` on the laptop
- [ ] Reset demo: the header shows "Both at once" and "Model v2"
- [ ] Asha can record a verdict; the case file downloads
- [ ] Monitor, Scenario lab and Challenger each run once
- [ ] Rahul can approve and make active; the audit trail says the chain is intact

**If the internet fails:** run `node serve.js`, or open `index.html` from the folder. **If the laptop fails:** use the screenshots in `docs/screenshots` or the slides.
