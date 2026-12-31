# How much can a receipt tell us about relay reliability?

[Reproduction script](receipt_audit.py) · [Theoretical and simulated probabilities for 720 scenarios](receipt_audit.csv)

A receipt can support a claim about a specific delivery. It cannot establish a relay's overall reliability. This independent offline experiment evaluates one assignment at a time. The tables show theoretical percentages under synthetic assumptions, rounded to four decimal places. The script checks each scenario against 10,000 simulated trials. The share of colluding candidates describes the list a local node sees. It cannot tell us what fraction of users across the network act maliciously.

## Recipient selection can matter more than the receipt threshold

The local candidate pool contains 200 distinct identities across 10 invitation branches of 20 each. The relay under review belongs to branch 0, its home branch, and sits outside the candidate pool. In this comparison, 20% of candidates collude with the relay. Each assignment names five distinct recipients and requires at least three receipts. Each receipt has an independent 5% chance of getting lost in transit.

- **Distribution.** In the even case, each branch contains four colluders. In the clustered case, colluders fill branches 0 and 1. Both cases have the same overall share of colluders in the local pool.
- **Relay selection.** As a conservative baseline, the relay can choose colluders first. The cross-branch rule requires a recipient from each of five distinct branches other than the home branch. With unrestricted choice in the clustered case, the relay can achieve the same result by picking all five from a single branch.
- **Random assignment.** A local node follows the rules and draws recipients once before delivery. It has no knowledge of who colludes. The relay cannot request another draw. For cross-branch assignment, the node samples five of the nine other branches without replacement, then picks one recipient at random from each.
- **False acceptance.** The relay delivers nothing. Only colluders send false confirmations, yet enough receipts arrive to meet the threshold.
- **False rejection.** The relay delivers successfully to every assigned recipient, but too few receipts arrive. The tables compare two cases. Either everyone confirms delivery truthfully, or all colluders withhold their receipts. A dash marks cases where the model specifies no selection strategy for an honest relay choosing its own recipients.

| Colluder distribution | Assignment | False acceptance (%) | False rejection without withholding (%) | False rejection with withholding (%) |
|---|---|---:|---:|---:|
| Even | Relay chooses from the full pool | 99.8842 | 0.1158 | — |
| Even | Relay chooses from five other branches | 99.8842 | 0.1158 | — |
| Even | Random within the home branch | 2.7562 | 0.1158 | 6.9810 |
| Even | Random across the full pool | 4.8439 | 0.1158 | 9.1170 |
| Even | Random across five other branches | 5.0528 | 0.1158 | 9.3251 |
| Clustered | Relay chooses from the full pool | 99.8842 | 0.1158 | — |
| Clustered | Relay chooses from five other branches | 0.0000 | 0.1158 | — |
| Clustered | Random within the home branch | 99.8842 | 0.1158 | 100.0000 |
| Clustered | Random across the full pool | 4.8439 | 0.1158 | 9.1170 |
| Clustered | Random across five other branches | 0.0000 | 0.1158 | 0.8303 |

In the clustered case, both cross-branch policies give a false acceptance rate of exactly zero. Only one other branch contains colluders, so the relay can collect at most one false confirmation. In the even case, random assignment across five other branches gives a slightly higher false acceptance rate than random assignment across the full pool. Different branches can share a controller. The model gives no reason to expect a zero rate on an open network.

## Higher thresholds make withholding more costly

In every row below, the local node randomly selects five distinct branches outside the home branch and one recipient from each. Every branch has the same share of colluders. A threshold of 3 of 5 requires valid receipts from at least three of the five assigned recipients.

| Local colluders (%) | Receipt loss (%) | Threshold | False acceptance (%) | False rejection without withholding (%) | False rejection with withholding (%) |
|---:|---:|---|---:|---:|---:|
| 0 | 5 | 3 of 5 | 0.0000 | 0.1158 | 0.1158 |
| 5 | 5 | 3 of 5 | 0.0997 | 0.1158 | 0.7966 |
| 10 | 5 | 3 of 5 | 0.7398 | 0.1158 | 2.4240 |
| 20 | 5 | 3 of 5 | 5.0528 | 0.1158 | 9.3251 |
| 30 | 5 | 3 of 5 | 14.3810 | 0.1158 | 21.2352 |
| 50 | 5 | 3 of 5 | 45.3203 | 0.1158 | 54.6797 |
| 80 | 5 | 3 of 5 | 90.6749 | 0.1158 | 94.9472 |
| 100 | 5 | 3 of 5 | 99.8842 | 0.1158 | 100.0000 |
| 20 | 5 | 4 of 5 | 0.5526 | 2.2593 | 34.6101 |
| 20 | 5 | 5 of 5 | 0.0248 | 22.6219 | 74.6447 |
| 20 | 0 | 3 of 5 | 5.7920 | 0.0000 | 5.7920 |
| 20 | 15 | 3 of 5 | 3.7454 | 2.6612 | 19.0526 |

## Each receipt covers one assigned recipient and one audio segment

An honest recipient can only confirm receiving the agreed content from the designated relay. The listener might also hear the same audio from a different upstream peer. The model assumes that receipts identify the assignment, relay, recipient, segment and time window. It also assumes that the system discards duplicates and that recipients genuinely need the service.

Even if all five recipients listen, their receipts cannot establish delivery to anyone else. If the relay serves only three genuine recipients and each receipt has an independent 5% chance of loss, the relay can still meet the 3-of-5 threshold with probability 0.95³ = 85.7375%. That result supports only those three deliveries.

A missing receipt can reflect network loss or deliberate withholding. Treat a single missed threshold as insufficient evidence and allow new, genuine deliveries to supply further evidence. A failed check alone cannot identify a cheater or justify a penalty. The model gives honest recipients no way to identify other participants, expose colluders or veto other receipts.

## Reproducing and checking the results

Run `python3 -B receipt_audit.py` from this directory. The script uses only the Python standard library. The first three probability columns in the CSV report theoretical percentages. The three columns with the `sim_` prefix report simulated percentages. The script reuses the same recipient samples across thresholds and loss rates, so the rows are statistically dependent. Very rare events may never occur in the sample.

Suppose *j* of the five recipients collude. Let *B(n)* be the probability that at least the required number of receipts arrive out of *n* independent attempts. Each attempt succeeds with probability one minus the receipt loss rate.

- False acceptance when the relay delivers nothing has probability *B(j)*.
- False rejection when everyone confirms delivery has probability *1 − B(5)*.
- False rejection when all colluders withhold receipts has probability *1 − B(5 − j)*.

The script averages each result over the probability distribution of *j*. Random draws from the home branch or the full pool follow a hypergeometric distribution. For random cross-branch assignment, the script enumerates every combination of five other branches and builds the distribution one branch at a time. It also uses fixed seeds to draw recipients and simulate receipt loss in each trial, then checks the deviations from the theoretical values.

The experiment does not model real accounts, candidate pool formation, network failures during content delivery, correlated loss, dishonest assignment, long-term retries, independent control of identities or real adversaries. The analysis does not multiply these probabilities by the delivery rates from the network experiments.
