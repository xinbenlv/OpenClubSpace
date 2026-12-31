# Do multiple TURN relay pools improve connectivity?

This offline sensitivity analysis uses synthetic network restrictions. The inputs describe stress tests and do not represent measurements from any country, carrier, or browser. The model checks whether endpoints can connect at a single point in time. It does not measure audio latency, reconnection time, or bandwidth with 10,000 people online.

## How often do the five strategies connect speakers and listeners?

For each network scenario, the simulation samples 50,000 rooms with ten speakers each and 50,000 individual listeners. All five strategies use the same endpoints and outage samples. A speaker's network restrictions affect all nine of that speaker's connections. To preserve this correlation, the simulation counts rooms in which all 45 pairs can connect.

The table gives percentages. The pair column covers 2,250,000 speaker pairs per scenario. The room column covers 50,000 rooms, and each upstream column covers 50,000 listeners.

| Network | Strategy | Pairs connected | Rooms with all 45 pairs connected | ≥1 upstream | ≥2 independent upstreams | ≥3 independent upstreams |
|---|---|---:|---:|---:|---:|---:|
| Mixed | Direct only | 74.006 | 2.870 | 95.032 | 94.696 | 93.436 |
| Mixed | TURN/UDP (1 pool) | 89.426 | 56.894 | 95.062 | 95.010 | 94.622 |
| Mixed | TURN/TLS fallback (1 pool) | 98.485 | 94.058 | 99.606 | 95.010 | 94.626 |
| Mixed | TURN/TLS fallback (3 pools) | 99.802 | 99.020 | 99.880 | 99.852 | 99.160 |
| Mixed | 3 pools with shared outage risk | 98.555 | 94.324 | 99.598 | 99.550 | 98.842 |
| Restricted | Direct only | 29.106 | 0.006 | 73.458 | 60.446 | 46.884 |
| Restricted | TURN/UDP (1 pool) | 62.221 | 10.218 | 79.744 | 72.758 | 59.740 |
| Restricted | TURN/TLS fallback (1 pool) | 94.472 | 85.900 | 97.570 | 72.760 | 59.756 |
| Restricted | TURN/TLS fallback (3 pools) | 98.032 | 90.566 | 98.948 | 98.788 | 95.144 |
| Restricted | 3 pools with shared outage risk | 94.652 | 86.152 | 97.706 | 96.928 | 92.782 |

On restricted networks, adding TLS to one pool substantially increases the share of listeners who can reach at least one upstream. Multiple connections through that pool can still fail together. Three pools give listeners more independent upstreams. A shared infrastructure outage reduces that advantage. Only 3 rooms in the restricted scenario connected all 45 pairs directly. Three successes give too little evidence to estimate the probability of such a rare event precisely.

## How does the model represent network restrictions?

| Network | IPv4 only | IPv6 only | Dual stack | Strict IPv4 mapping | UDP blocked | TLS also blocked when UDP is blocked |
|---|---:|---:|---:|---:|---:|---:|
| Mixed | 35% | 15% | 50% | 40% | 5% | 2% |
| Restricted | 55% | 20% | 25% | 75% | 20% | 5% |

- **Direct connections.** The model samples endpoints independently and applies each endpoint's restrictions to all its connections. Both endpoints need UDP. Two IPv6-capable endpoints can connect directly over IPv6. Two IPv4-capable endpoints can connect directly over IPv4 unless both use strict mapping. Strict mapping approximates some restrictive NAT and carrier-grade NAT (CGNAT) configurations. The model does not classify all CGNAT connections as strict.
- **TURN fallback.** The model assumes dual-stack TURN relays can bridge address families. TURN over UDP requires UDP at both ends. The TLS strategies also let an endpoint reach TURN over TCP/TLS when it cannot use UDP. If an endpoint has neither option, every connection involving that endpoint fails. The model omits NAT64, ICE probing time, and individual firewall rules.
- **Pool outages.** Each TURN pool has an independent 5% chance of failure. All connections in a trial share the same pool states. The single-pool strategies use the first pool. The shared-outage strategy keeps TLS fallback and adds a 5% chance that all three pools fail together. The model assumes surviving pools have enough capacity. The room succeeds if every speaker pair has a path.
- **Upstream selection.** Each listener has 12 candidates from different branches. Each candidate independently has a 20% chance of being busy or otherwise unavailable. The model assumes all remaining candidates already receive the broadcast. It counts direct paths plus at most one additional path per surviving TURN pool. Upstreams that share a TURN pool count as one path.
- **Independence.** The model assumes an optimal assignment. It checks only that upstreams use distinct branches and that relayed paths use distinct TURN pools. Branches may share a carrier, backbone, or mixer. All paths still use the listener's local network. The simulation measures listener reachability separately from full speaker connectivity. Neither metric measures uninterrupted end-to-end listening.

## How to reproduce the results

Run the command below from this directory. The script uses only the Python 3 standard library, fixes the random seed at 8472, and runs offline. It checks boundary cases, monotonicity across strategies, and count limits for each denominator before overwriting [connectivity.csv](connectivity.csv) in this directory.

```sh
python3 connectivity.py
```

The CSV contains raw counts and percentages for each metric. The table above shows results for the default parameters. If you change the parameters at the top of [connectivity.py](connectivity.py), use the new CSV for your results.
