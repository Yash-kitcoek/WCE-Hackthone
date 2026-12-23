# Changelog

## 1.3.1
Cream and beige colours throughout. The light/dark switch is gone, and the Drishti logo is the way back to the front page.

## 1.3.0
Standalone front page at / with its own header, live walk-through of one payment, scenarios you can load in one click, results, roles, features and questions.

## 1.2.0
Sidebar with detector health, late labels, pending approvals and open alerts. Fuller home page with a live alert, results, roles and questions. Alert picker on the case page, precision and recall at High for every detector, a train-vs-test preset, and exact before-and-after numbers in the monitor reading.

## 1.1.0
New look: eye logo, light plum and saffron theme, menu across the top, and a landing page chart of frauds caught and missed each day.

## 1.0.0
**New:** scenario lab; adjusted p-values and a "not enough evidence" reading; proof on every graph link; case export; challenger with separate training, calibration and holdout days; approval steps with rollback; traced investigation steps; demo reset; browser tests.

**Fixed**
- Metrics no longer depend on the order of payments with equal scores.
- A threshold that misses its target is marked instead of claimed.
- Cash machines were counted as customer accounts in two features.
- The challenger set its thresholds on its own training rows.
- Models could learn from labels that had not arrived yet.
- The case view showed simulator truth that an investigator could not know.
- CSV import accepted broken numbers, labels and HTML in IDs.
- A malformed address could stop the local server.
- Identity scores looked like probabilities.

Because of these fixes, results differ from earlier versions.
