# Can 10,000 listeners each find three upstream connections on their own?

The [offline model](overlay.py) tests only network topology and upload capacity. The [per-run results](overlay.csv) cover 40 simulations, each with a join phase and a repair phase. Run `python3 overlay.py` to reproduce the results. The script uses the Python standard library and seeds 71–75. It makes no network requests and requires no audio devices.

## Coverage depends on available upload capacity and local peer discovery

Each cell in the last two columns gives the percentages of listeners with at least one, at least two and exactly three upstream connections, in that order. The join figures include all 10,000 listeners. The repair figures include only those who remained after the relays left. Each run carries equal weight in the averages.

| Volunteers | Net upload capacity per volunteer for relaying | Referrals from contacts | On joining | After removing 10% of relays and repairing connections |
|---|---:|---|---|---|
| 25% | 160 kbps | No | 1.43 / 0.13 / 0.01 | 1.02 / 0.09 / 0.01 |
| 25% | 160 kbps | Yes | 1.00 / 0.64 / 0.33 | 1.20 / 0.61 / 0.25 |
| 25% | 320 kbps | No | 12.08 / 1.27 / 0.10 | 8.57 / 0.74 / 0.06 |
| 25% | 320 kbps | Yes | 6.65 / 4.67 / 3.10 | 8.31 / 4.43 / 1.99 |
| 60% | 160 kbps | No | 18.72 / 4.17 / 0.79 | 19.65 / 4.52 / 0.72 |
| 60% | 160 kbps | Yes | 12.91 / 11.94 / 10.74 | 13.36 / 9.74 / 6.18 |
| 60% | 320 kbps | No | 53.77 / 18.07 / 3.82 | 63.03 / 25.62 / 5.73 |
| 60% | 320 kbps | Yes | 100.00 / 99.99 / 99.96 | 99.61 / 99.26 / 95.48 |

With 60% volunteers, 320 kbps each and referrals enabled, 288–353 relays left in each run. After repair, 90.65%–97.29% of the remaining listeners had three upstream connections. In the worst run, 117 listeners still had no upstream connection. Five seeds are too few to estimate the probability of failure in production.

## How do listeners find relays and reserve capacity?

1. One participant supplies the mixed stream, stays online throughout the simulation and has 1,200 kbps of net upload capacity for distribution. The other participants arrive one at a time. Each independently volunteers with the specified probability and contributes 160 or 320 kbps if selected. There is no media server.
2. Each newcomer starts with up to four contacts drawn at random from earlier participants. The model assumes that control connections work. Each contact can refer the newcomer to its eight most recent direct contacts, for up to 36 initial candidates. The list can include participants who have yet to receive the stream. A random invitation graph approximates introductions from outside the network. The model omits initial address discovery and gossip protocols.
3. Listeners choose up to three distinct upstream peers. Each peer must have joined earlier, receive the full stream and have spare capacity. Listeners prefer existing connections, then peers closer to the source. All usable paths span at most 12 hops. Different upstream peers can share ancestors.
4. A full stream requires 40 kbps. A single upstream peer reserves two 20 kbps slots. With two peers, each sends half the stream. A third peer reserves one slot to take over either half. Each node accounts for every reservation and rejects requests that would exceed its capacity. Giving every listener three connections requires an average contribution of about 60 kbps per listener. At 25% participation, 25% × 160 kbps yields only 40 kbps. The greedy scheduler gives early arrivals redundancy first, which can leave more listeners without any stream when capacity is scarce.
5. The model simultaneously removes a random 10% of relays with reservations, rounded to the nearest whole relay. This includes standbys and excludes the source. Each remaining listener retries once in arrival order, releasing old reservations before choosing from the original contacts, updated referrals and previous upstream peers. Even listeners who initially failed to connect can retry, so coverage can increase. Each run checks for cycles and verifies reachability, depth, reservation totals and capacity limits.

## What can we conclude?

When enough participants volunteer, upload capacity is ample and referrals work, local choices can build a large network with multiple upstream connections per listener. With less capacity, a useful next experiment would prioritize basic coverage before adding redundancy.

The simulation processes listeners sequentially and propagates state changes instantly. It omits the time needed to discover peers, switch paths and catch up on missed data. It does not measure NAT effects, access network congestion, browser suspension, source departure, packet loss or end-to-end audio latency. These results cannot guarantee recovery within ten seconds. The number of upstream connections alone cannot establish how many independent end-to-end paths exist.
