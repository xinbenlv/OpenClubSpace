# Can ten speakers connect using only participant relays?

This experiment excludes TURN, selective forwarding units (SFUs), and other dedicated media servers. It assumes participants have already found each other and exchanged connection information. It does not evaluate discovery or signaling. All distributions describe synthetic stress tests and do not represent any country or carrier. The [connectivity sensitivity analysis](connectivity.md) provides a comparison with external TURN relays.

## How often can all 45 speaker pairs communicate in both directions?

A room fails if even one speaker pair lacks a bidirectional path. The simulation uses the same 50,000 ten-speaker rooms for every policy within a network scenario. All results in the table are percentages. The final column includes only rooms where all ten speakers can use UDP. This isolates the effects of address families, mapping restrictions, and relay capacity.

| Network | Who can relay | All 45 pairs connected | At least one pair failed | All pairs connected when all ten speakers have UDP |
|---|---|---:|---:|---:|
| Mixed | Direct only | 2.870 | 97.130 | 4.792 |
| Mixed | Speakers only (2 pairs each) | 40.204 | 59.796 | 67.134 |
| Mixed | Speakers only (unlimited) | 58.498 | 41.502 | 97.682 |
| Mixed | Speakers and 12 listeners (2 pairs each) | 57.180 | 42.820 | 95.481 |
| Mixed | Speakers and 12 listeners (unlimited) | 59.864 | 40.136 | 99.963 |
| Restricted | Direct only | 0.006 | 99.994 | 0.056 |
| Restricted | Speakers only (2 pairs each) | 0.262 | 99.738 | 2.433 |
| Restricted | Speakers only (unlimited) | 5.514 | 94.486 | 51.207 |
| Restricted | Speakers and 12 listeners (2 pairs each) | 0.866 | 99.134 | 8.042 |
| Restricted | Speakers and 12 listeners (unlimited) | 8.352 | 91.648 | 77.563 |
| UDP blocked for all | All five policies, 50,000 rooms each | 0 | 100 | No eligible rooms |

All ten speakers had UDP in 29,943 rooms in the mixed scenario and 5,384 rooms in the restricted scenario. Only 3 rooms in the restricted scenario succeeded with direct connections alone. Such a low count makes the relative uncertainty large. The table describes reachability at a single point in time. It gives no estimates of per-link latency, long-term stability, or device processing capacity.

## How does the simulation select relays?

1. **Sample each endpoint independently.** In the mixed scenario, 35% of endpoints have IPv4 only, 15% have IPv6 only, and 50% have both. The probability of strict IPv4 mapping is 40%, and the probability of blocked UDP is 5%. The restricted scenario uses 55%, 20%, 25%, 75%, and 20%, respectively. The scenario that blocks UDP for everyone keeps the other mixed settings.
2. **Find direct links.** Both endpoints need UDP. They can connect directly over IPv6 if both support it. They can connect directly over IPv4 if both support it and at least one avoids strict mapping. Strict mapping approximates some restrictive NAT configurations. The model does not classify all carrier-grade NAT (CGNAT) connections as strict. It excludes direct connections across address families, ICE-TCP, and local network shortcuts.
3. **Find a common neighbor for each missing link.** A single participant must relay both directions and must have a direct link to each speaker. A relayed path cannot serve as a direct link. The policies that include listeners assume 12 stable volunteers who have agreed to relay and can use UDP. The simulation samples their address families and mappings independently from the same network scenario.
4. **Assign relay capacity.** Under the capped policies, each relay has two slots. Each slot serves one bidirectional speaker pair. Pairs without a direct link form the left side of a bipartite graph. Relay slots form the right side. The algorithm starts with pairs that have the fewest common neighbors. It reassigns slots along augmenting paths to determine exactly whether a matching covers every pair. With no cap, it only checks that each pair has a common neighbor.

Every policy assumes a complete view of the direct links and a consistent view of slot availability. Distributed negotiation may fall short of this upper bound.

## When do additional relays still leave gaps?

- **Independent UDP restrictions.** If each speaker independently loses UDP with probability *p*, the probability of full connectivity cannot exceed (1−*p*)¹⁰. The ceiling is about 59.87% in the mixed scenario and 10.74% in the restricted scenario. Finite samples can fluctuate around these theoretical values. For correlated failures, use the joint probability that all ten speakers have UDP.
- **No usable transport.** If one speaker loses all usable transport, at least 9 pairs lose connectivity. If everyone loses UDP, all 45 pairs fail. This bound applies only to the transports in this experiment.
- **Strict IPv4 mapping.** If all ten speakers have only IPv4 and use strict mapping, the model gives them no direct links. Even 12 listeners who can reach every speaker provide only 24 slots at two pairs each. At least 21 pairs remain disconnected. Covering all 45 pairs requires at least 23 such listeners. A real network may have no suitable listener.
- **Two address families.** Five IPv4-only speakers and five IPv6-only speakers need relays for 25 pairs across the two groups. Twelve dual-stack listeners serving two pairs each fall one slot short. With unlimited capacity, a single eligible dual-stack listener could connect the two groups but would become a single point of failure.

## How to reproduce the results

Place [participant_mesh.py](participant_mesh.py) and [connectivity.py](connectivity.py) in the same directory. Run the following command there. The script uses only the Python 3 standard library. It uses seed 8472 for the main sample and 8473 for the volunteer listeners. It checks the matching algorithm and failure boundaries before overwriting [participant_mesh.csv](participant_mesh.csv). It leaves the files from the earlier connectivity experiment unchanged.

```sh
python3 -B participant_mesh.py
```
