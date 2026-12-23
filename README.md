# Drishti

**Fraud changes its habits. Drishti notices.** *Drishti* (दृष्टि) means "sight".

Built by Team Cipher for the WCE Hackathon 2027, problem statement 1: Adaptive Financial Crime Intelligence.

**Live app:** https://yash-kitcoek.github.io/WCE-Hackthone/

![Landing page](docs/screenshots/home.png)

## The problem
Fraud teams juggle separate tools for alerts, investigation and model monitoring. Fraudsters change tactics while ordinary customers change too, and confirmed fraud arrives days late. So nobody can say quickly whether a detector is failing or the season is just busy.

## What Drishti does
| Step | What you get |
|---|---|
| **Detect** | Three detectors score every payment. Each alert shows its reasons, and the page shows whether each precision or recall target was really met. |
| **Connect** | Related payments in time order, a 2D/3D graph with proof on every link, routes to accounts with confirmed fraud, and duplicate identities. |
| **Monitor** | Two time windows compared. "Payments changed" and "the detector got worse" are reported separately, and so is "not enough evidence". |
| **Feedback** | Verdicts are kept for good and help retrain a challenger, which a second person must approve. |
| **Scenario lab** | Replay the month with a busy season, a new scam, or both. |

All data is simulated. Nothing here is a claim about a real bank.

## Run it
You need Node 18 or newer. There is nothing to install or build.
```
node serve.js
```
Open http://localhost:5173. Opening `index.html` directly also works.

## Test it
```
npm test            # 50 metric, security and logic tests
npm ci && npm run test:e2e   # browser walk-through, uses your installed Edge or Chrome
node tests/report.js         # prints every number quoted in these docs
```
GitHub Actions runs the first two on every push.

## Try the demo
1. **Sign in** as Asha (analyst). No password: these are demo identities.
2. **Connect** opens the top alert. Press **Run the five steps**, then record a verdict.
3. **Monitor** compares validation days with test days.
4. **Feedback → Retrained challenger → Train and compare**. Move the label clock if asked, then **Submit for approval**.
5. Sign in as Rahul (risk lead): **Approve**, then **Make active**. Asha cannot do this, and neither can whoever proposed it.
6. **Reset demo** in the header puts everything back.

The timed script, judge questions and backup plan are in [docs/DEMO.md](docs/DEMO.md).

## Architecture
```
 simulated month  or  PaySim-format CSV
              |
      17 features, each from earlier payments only
              |
   3 detectors + thresholds fixed on validation days
              |
          alert queue
          /        \
  case + graph    window monitor
          \        /
        reviewer verdicts  <--- labels arrive late
              |
  challenger: train | calibrate | untouched holdout
              |
  proposed > evaluated > awaiting approval > approved > promoted
              |
        audit trail, rollback
```
| File | Job |
|---|---|
| `js/data.js`, `js/csv.js` | Seeded simulator and scenarios; checked CSV import and safe export |
| `js/ml.js`, `js/pipeline.js` | Features, models, metrics; time split, challenger |
| `js/drift.js`, `js/monitor.js` | Statistics; window comparison and its wording |
| `js/graph.js`, `js/agents.js` | Links, graph, identities; the five investigation steps |
| `js/store.js`, `js/governance.js` | Saved state, logs; approval steps |
| `js/charts.js`, `js/app.js` | Drawing; pages and events |

## Results on the default scenario
Seed 2027, 30 days, 12,496 payments, 238 fraud (1.9%). A busy season and a new scam both start on day 22.

| Model | PR-AUC, validation | PR-AUC, test | Recall / precision at Medium, test |
|---|---|---|---|
| Logistic regression | 0.792 | 0.398 | 56% / 26% |
| **Boosted trees (champion)** | **0.807** | **0.346** | 27% / 42% |
| Hand-written rules | 0.558 | 0.085 | 27% / 3% |
| Random guessing | 0.013 | 0.010 | |

- The drop from validation to test is the point: the scam is new, and the monitor flags it.
- The champion was picked on validation, before the test days. Logistic regression turned out better on test. We report that and did not switch afterwards.
- **Challenger on days 28-30, which neither model had seen:** PR-AUC 0.195 → 0.266 and frauds caught 3 → 11 of 17. It also raises 50 alerts instead of 10, and precision falls from 30% to 22%. Seventeen frauds is a small sample.
- **Scenario check with all labels in:** season only reads "Inputs shifted, performance held". New scam only, and both together, read "Performance fell: possible concept drift".

More in [TECHNICAL_NOTE.md](TECHNICAL_NOTE.md).

## Screenshots
| | |
|---|---|
| ![Case](docs/screenshots/case.png) | ![Monitor](docs/screenshots/monitor.png) |
| ![Challenger](docs/screenshots/challenger.png) | ![Scenario lab](docs/screenshots/lab.png) |

## Deploy
The live site is the `gh-pages` branch. To publish a new version after the tests pass: `git push origin main:gh-pages`.

Plain static files: no build command, output folder is the repo root. Works on GitHub Pages, Vercel, Netlify or Cloudflare Pages, at a domain root or a sub-path. Refreshing any page works.

## Limits
- Simulated data. Results will differ on real payments.
- Sign-in, roles and saved decisions live in the browser. They show the workflow; they are not security.
- One month cannot show yearly seasons, and the test period holds only 52 frauds.
- The CSV loader reads up to 150,000 rows of the PaySim format.

## Next
Server storage with real sign-in and access control, the full PaySim file, and a pilot on anonymised bank data under agreement.

## Team Cipher, Kolhapur Institute of Technology
Yash Gaikwad (lead, detection) · Rohan Yelapure (simulator, pipeline) · Sourabh Shinge (frontend) · Aditya Hajare (drift, testing)
