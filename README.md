# Drishti (दृष्टि): Adaptive Financial Crime Intelligence

*Drishti* means "sight / vision" in Marathi and Sanskrit. The platform helps an investigator **see** suspicious payments, the connections around them, and change over time, while a human makes every decision.

WCE Hackathon 2027 · PS1. One closed loop: **Detect → Connect → Monitor → Feedback**, with every consequential decision under human oversight.

Everything runs **in the browser**: synthetic data generation, feature engineering, model training, drift detection, entity resolution and the governance workflow. There's no backend and no build step, and nothing is installed. Decisions are saved in `localStorage`, so the hosted version is fully interactive (verdicts, proposals and approvals all work).

## Run

```powershell
node serve.js
```
Open http://localhost:5173. You can also open `index.html` directly, or publish the folder on GitHub Pages as it is.

Self-checks (metrics, drift maths, hash chain, full pipeline, CSV loader). GitHub Actions runs them on every push (`.github/workflows/ci.yml`):
```powershell
node tests/pipeline.test.js
```

## Deploy (any static host)
The app is plain static files with no build step and no server, so every host uses the same settings: **build command: none · output directory: `/` (repo root)**.

- **Vercel:** *Add New → Project* → import this repo → Framework preset **Other** → leave Build Command empty → Deploy. Or from a terminal: `npx vercel --prod`.
- **Netlify:** *Add new site → Import from Git* → Build command empty, Publish directory `.` → Deploy. Or drag the folder onto app.netlify.com/drop.
- **Cloudflare Pages:** connect the repo → Framework **None**, Build command empty, Output directory `/`.
- **GitHub Pages:** *Settings → Pages* → Deploy from branch `main`, folder `/ (root)`.
- **Anything else** (S3, Firebase Hosting, nginx, a USB stick): copy the folder. `index.html` also opens straight from disk.

All asset paths are relative and routing uses `#/…`, so the site works at a domain root or under a sub-path, and refreshing any page never returns a 404. To check a sub-path deploy locally: `node tests/serve-subpath.js` → http://localhost:5174/WCE-Hackthone/

## Demo flow (about 5 minutes)
1. The landing page explains the loop; **Guided demo** (top bar) walks through it.
2. **Sign in** as *Asha · Analyst* → **Connect** opens the top open alert → **Run agents** → record a verdict.
3. **Monitor**: "Before vs after change" flags a performance change with little input shift (consistent with concept drift, not proof). "Week 2 vs week 3" is the control and reports no material change.
4. **Feedback → Simulate 25 reviewer verdicts**, then move the **label clock** forward to watch delayed labels arrive.
5. **Feedback-informed challenger** (cut D27) → *Propose*. Signing in as a risk lead with the same name is blocked (four-eyes rule). Sign in as *Rahul · Risk lead* → **Approve**. Alerts are re-scored under the new version. Check **Audit trail** (hash chain intact).

## Features vs the problem statement

| PS1 item | Where |
|---|---|
| Detection with baseline ML + transparent rules, confusion matrix, precision/recall | Detect |
| Investigation: facts, related entities, linked events in timestamp order | Connect |
| Two-window comparison of a feature, alert rate and matured-label performance; data change vs performance change | Monitor |
| Record an outcome (suspicious / likely legitimate / needs review), retained and reused | Connect, Feedback |
| Interpretation: drift is a reason to investigate, not a verdict | Every drift output |
| *Good-to-have:* formal drift detectors (Page-Hinkley, change-point shape: sudden/gradual, weekly recurrence) | Monitor |
| *Good-to-have:* seasonality / legitimate-change analysis (per-type breakdown, weekday-adjusted volume) | Monitor |
| *Good-to-have:* entity resolution with uncertainty + human confirm/reject | Entities |
| *Good-to-have:* interactive multi-hop graph, hub guard, paths to risk entities | Connect |
| *Good-to-have:* champion vs challenger, threshold lab, approval, rollback | Detect, Feedback |
| *Good-to-have:* delayed labels (label clock), simulated reviewers, feedback-informed retraining, evidence agents | Feedback, Connect |
| 2D/3D entity graph (drag to rotate, scroll to zoom), receiver history, hub-guard panel | Connect |
| PSI/KS table across all features + type mix, 5 window presets, drift log | Monitor |
| Low-score review sample: estimates fraud missed below the threshold (fixes review bias) | Feedback |
| Load a real PaySim CSV in the browser; the whole pipeline reruns on it | Overview, Method |
| Landing page with live stats and a 3D loop animation | Home |
| Brief technical note | [TECHNICAL_NOTE.md](TECHNICAL_NOTE.md) and the in-app *Method & limits* page (printable) |

## Files
`js/data.js` simulator · `js/ml.js` features, models, metrics · `js/drift.js` PSI/KS/Page-Hinkley/change point · `js/graph.js` linking, graph, entity resolution, agents · `js/store.js` append-only hash-chained storage · `js/pipeline.js` orchestration · `js/charts.js` SVG charts · `js/app.js` UI · `samples/paysim_sample.csv` PaySim-format sample · `tests/` self-checks and deploy checks.
