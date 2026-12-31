# What happens to legitimate receipts in an overloaded branch?

This experiment models the local control queue of a single participant. All workloads, branches and identities are synthetic. It uses no network connections or real messages. The results measure queue completion only. They cannot establish audio delivery rates, real throughput or security guarantees.

## Round-robin scheduling across branches improves overall completion but can hurt the busiest branch

Completion rates count every legitimate receipt job in the group, even those rejected by a quota or left to expire. The last two columns break down the third policy by whether a branch also carries excess load. A dash indicates a group with no samples. All values are percentages.

| Synthetic workload | FIFO | Per-identity quota | Quota and round robin across branches | Affected branches | Other branches |
|---|---:|---:|---:|---:|---:|
| Balanced baseline | 100.000 | 100.000 | 100.000 | — | 100.000 |
| Uneven branch sizes | 100.000 | 100.000 | 100.000 | — | 100.000 |
| Bursts of legitimate receipts | 100.000 | 66.667 | 66.667 | — | 66.667 |
| Excess load from one identity | 44.247 | 100.000 | 100.000 | 100.000 | 100.000 |
| Excess load in one branch | 44.247 | 44.247 | 90.152 | 21.217 | 100.000 |
| Excess load across four branches | 44.247 | 44.247 | 66.533 | 33.067 | 100.000 |
| Excess load across all branches | 44.247 | 44.247 | 44.256 | 44.256 | — |

When many identities generate excess load in a single branch, round-robin scheduling completes all 42 legitimate jobs from the other seven branches. Within the affected branch, 6 legitimate receipts and 96 excess jobs compete for the remaining 22 slots. Completion of legitimate receipts in that branch drops from 43.49% under FIFO to 21.22% under round robin. The overall average hides this cost. When excess work spreads evenly across all branches, round robin offers almost no benefit.

Even without excess load, a hard quota can penalize people who submit several legitimate receipts at once. Jobs cannot carry over to the next window in this simulation, so the results cannot determine a suitable production quota. Track legitimate receipt completion by branch. Future experiments could compare two approaches. One banks unused quota for bursts. The other combines expired jobs. A reputation system should avoid treating a locally discarded receipt as evidence that a peer failed to forward data.

## How does the queue spend its processing budget?

- Each scenario runs for 2,000 independent windows with seed 614. All three policies use the same randomized arrival order within each window. Each window has a budget of 64 units and every job costs one unit. Unfinished jobs expire at the end of the window without retries. The model ignores the cost of classification and quota checks.
- Each window contains 48 legitimate jobs. By default, each of 8 branches has 6 participants who each submit one receipt. With uneven branch sizes, one branch has 20 participants and the other seven have 4 each. In the burst scenario, each branch has 2 participants who each submit 3 receipts.
- Scenarios with excess load add 96 jobs of the same cost. Either a single identity generates them all, or 96 identities generate one each across 1, 4 or 8 branches. The scheduler sees only branch, identity and arrival order. The analysis uses job labels only after scheduling.
- First in, first out (FIFO) assigns the 64 slots in arrival order. The second policy keeps only the first two jobs per identity before applying FIFO. The third applies the same quota, then serves the first job from each nonempty branch in turn. It skips empty branches and redistributes unused slots. The starting branch rotates each window.
- Each scenario has 96,000 legitimate jobs per policy. When excess load affects one branch, that branch has 12,000 legitimate receipts. The results also report the share of the total budget spent on excess jobs, the total number of quota rejections and the number of expired jobs. The script checks capacity limits, accounts for every job, verifies the baseline without excess work and tests whether the other branches stay isolated when one branch is overloaded.

## Reproducing the results

Run the following command from the directory containing the [script](control.py). It uses only the Python 3 standard library and overwrites the [results](control.csv).

```sh
python3 -B control.py
```
