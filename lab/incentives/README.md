# Relay priority improves connectivity and also benefits listeners who do not relay

[Individual trials](trials.csv) · [Paired results](summary.csv) · [Simulator](relay.cpp) · [Validation and aggregation](aggregate.py)

Each configuration uses 3 runs of 10,000 listeners with seeds 71, 72 and 73. All proportions are synthetic. The policy changes only how listeners rank upstreams. It imposes no waiting period. The model fixes participant behavior, so it cannot show whether priority persuades more listeners to share bandwidth.

## How much sooner can relays play audio?

Each row compares the same participants under the same seed. Relays have 480 kbps each by default.

- **Actual relays** (`actual`) are honest participants who delivered the first copy of at least 5 blocks to each of at least 2 downstream listeners during a 10-second warm-up.
- **Local credit** (`local`) requires receipts from existing downstream listeners in 2 distinct branches outside the relay's own branch. Each receipt has an independent 5% chance of loss.
- **Equal priority** (`equal`) is the baseline. It ignores credit when ranking upstreams.

Time saved is the reduction in a listener's target playout delay under local credit relative to equal priority. The model starts with the second-longest delay among the first 40 blocks of the main run. It adds 200 ms, rounds up to a multiple of 100 ms and caps the target at 10 seconds.

The evaluation covers 100 blocks of 250 ms each from seconds 20 to 45. A participant qualifies as **matched** only if at least 99 blocks meet the individual target under each policy. Denominators include listeners who could not join. Counts sum participant observations across trials. Small matched groups do not support broader conclusions.

| Refuse / collude | Mean ms saved, all actual relays | Matched / actual relays | Mean ms saved, matched | Change in on-time blocks, all actual relays (percentage points) |
|---|---:|---:|---:|---:|
| 40% / 0 | 101 | 2,961 / 6,352 | 111 | +0.02 |
| 60% / 0 | 325 | 3,387 / 6,131 | 281 | −0.03 |
| 70% / 0 | 526 | 3,471 / 5,694 | 550 | +0.25 |
| 75% / 0 | 666 | 1,763 / 3,237 | 601 | +0.07 |
| 50% / 10% | 1,083 | 293 / 4,498 | 783 | +22.57 |
| 40% / 20% | 1,268 | 14 / 5,153 | −57 | +6.27 |

With 60% refusing and no collusion, the share of actual relays meeting the 99-block threshold fell by 2.56 percentage points. Blocks that met the 10-second deadline under both policies arrived 190 ms earlier on average. Listeners who refused to relay also saved 327 ms of target delay. The network-wide improvement cannot count as an exclusive reward for relays.

With 40% refusing and 20% colluding, priority based on receipts alone saved actual relays 518 ms on average. Their on-time block rate rose 3.46 percentage points over equal priority. Only 13 observations qualified under both policies, with a mean saving of 123 ms. The receipt-only and local-credit comparisons select different matched groups, so their subgroup results are not directly comparable.

## How does upstream availability affect 10-second coverage?

Coverage is the percentage of all requested blocks that arrive within 10 seconds. The last column gives the percentage of listeners who receive every block within 10 seconds under local credit. The receipt-only policy (`signed`) accepts 2 receipts. As a stress assumption, the model also grants every colluder priority automatically. It performs no cryptographic verification. A dash (—) marks an untested condition.

| Refuse / collude | Equal (%) | Signed (%) | Local (%) | Local, listeners receiving every block (%) |
|---|---:|---:|---:|---:|
| 60% / 0 | 100 | — | 100 | 100 |
| 75% / 0 | 74.67 | — | 95.23 | 95.23 |
| 80% / 0 | 22.44 | — | 40.19 | 39.62 |
| 50% / 10% | 98.61 | 97.41 | 99.92 | 98.89 |
| 40% / 20% | 84.28 | 81.38 | 91.26 | 28.33 |
| 50% / 30% | 27.68 | 14.11 | 20.81 | 0.25 |

- **Refusal.** With 80% refusing, local coverage ranged from 3.19% to 100% across 3 runs. With 100% refusing, the source alone served 30 listeners directly. Three runs cannot establish a critical threshold.
- **Collusion.** With 40% refusing and 20% colluding, 20.27% of colluders earned local priority. That share fell to zero when all colluders occupied one branch. Withholding receipts cut the share of actual relays earning priority from 91.15% to 81.45%. Using only scheduled upstreams (`local_fixed`) raised coverage to 93.38% in the ordinary collusion scenario. Extra repairs may compete for uplink capacity.
- **Delayed disruption.** At the same proportions, colluders initially relayed normally and then stopped from seconds 15 to 30. Local coverage still reached 99.62% within 10 seconds, but only 37.07% of blocks met individual playout targets. Fixed buffers need further evaluation.
- **Network restrictions.** Local coverage reached 95.08% within 10 seconds when 60% refused, 5% lacked UDP and 10% temporarily stopped forwarding. The model randomly assigns IPv4 only to 35% of nodes, IPv6 only to 15% and both protocols to 50%. It marks 40% of nodes as restricted. Two restricted peers cannot connect directly if they share only IPv4.

The model assumes seed contacts are available. It does not test ICE, reconnection across networks, mixer departure, background browser behavior, perceived audio quality or differences between countries.

## Reproduce the results offline

Run `python3 -B aggregate.py` from this directory with Python 3.9+ to validate 5 shards and rebuild both tables. The script checks 43 configurations, all seeds, group totals, baselines and duplicate rows. The `fixed40` and `replace` sweeps overlap at 10% collusion. The script verifies that those results agree. Aggregates use participant or block counts as weights. A zero denominator leaves the field blank.

To regenerate all 5 shards and overwrite the existing results, run these commands.

```sh
c++ -std=c++17 -O3 -include cmath relay.cpp -o /tmp/earshot-relay
/tmp/earshot-relay 0 5 > first.csv
/tmp/earshot-relay 5 14 > p5.csv
/tmp/earshot-relay 14 23 > p14.csv
/tmp/earshot-relay 23 33 > p23.csv
/tmp/earshot-relay 33 43 > p33.csv
python3 -B aggregate.py
```
