"""Offline sensitivity analysis of OpenClubSpace connectivity using synthetic distributions."""
import csv
import random
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent
N, SEED = 50_000, 8472
# Scenario: IPv4 only, IPv6 only, dual stack, strict IPv4 mapping, UDP blocked,
# and the probability that TURN/TLS is also blocked when UDP is blocked.
LOADS = {
    'mixed': (.35, .15, .50, .40, .05, .02),
    'restricted': (.55, .20, .25, .75, .20, .05),
}
# Label, maximum transport level, independent TURN pools, extra 5% risk of a shared outage.
MODES = [
    ('Direct only', 0, 0, False),
    ('TURN/UDP (1 pool)', 1, 1, False),
    ('TURN/TLS fallback (1 pool)', 2, 1, False),
    ('TURN/TLS fallback (3 pools)', 2, 3, False),
    ('3 pools with shared outage risk', 2, 3, True),
]
POOL_FAIL, COMMON_FAIL, BUSY = .05, .05, .20
PAIRS = list(combinations(range(10), 2))


def endpoint(rng, load):
    v4, v6, _, strict, no_udp, no_tls = load
    x = rng.random()
    family = 1 if x < v4 else 2 if x < v4 + v6 else 3
    hard = rng.random() < strict
    udp = rng.random() >= no_udp
    tls = rng.random() >= no_tls
    return family, hard, udp, tls


def transport(a, b):
    """Return 0 for direct, 1 for TURN/UDP, 2 for TURN/TLS fallback, or 3 for no path."""
    if not a[2] or not b[2]:
        return 2 if (a[2] or a[3]) and (b[2] or b[3]) else 3
    common = a[0] & b[0]
    if (common & 2) or (common & 1 and not (a[1] and b[1])):
        return 0
    return 1


def disjoint(links, level, pools):
    # Assume an optimal assignment, with a distinct pool for each TURN path.
    return links[0] + min(pools, sum(links[1:level + 1]))


def simulate(load):
    rng = random.Random(SEED)
    counts = [[0] * 5 for _ in MODES]
    for _ in range(N):
        stage = [endpoint(rng, load) for _ in range(10)]
        needs = [0] * 4
        for i, j in PAIRS:
            needs[transport(stage[i], stage[j])] += 1
        listener = endpoint(rng, load)
        links = [0] * 4
        for _ in range(12):
            peer = endpoint(rng, load)
            if rng.random() >= BUSY:
                links[transport(listener, peer)] += 1
        pools = [rng.random() >= POOL_FAIL for _ in range(3)]
        common = rng.random() < COMMON_FAIL
        for (_, level, size, share), acc in zip(MODES, counts):
            live = 0 if share and common else sum(pools[:size])
            pairs = sum(needs[:(level if live else 0) + 1])
            k = disjoint(links, level, live)
            acc[0] += pairs
            acc[1] += pairs == 45
            for j in (1, 2, 3):
                acc[j + 1] += k >= j
    for a in counts:
        assert 0 <= a[4] <= a[3] <= a[2] <= N
        assert a[1] * 45 <= a[0] <= N * 45
    for i, j in [(0, 1), (1, 2), (2, 3), (4, 3)]:
        assert all(x <= y for x, y in zip(counts[i], counts[j]))
    return counts


def check():
    assert len(PAIRS) == 45
    assert all(abs(sum(load[:3]) - 1) < 1e-10 for load in LOADS.values())
    a, b = (1, True, True, True), (2, False, True, True)
    c, d = (3, True, True, True), (3, False, False, True)
    assert transport(a, a) == transport(a, b) == 1
    assert transport(c, c) == transport(b, c) == 0
    assert transport(c, d) == 2 and transport(c, (3, False, False, False)) == 3
    assert disjoint([0, 0, 12, 0], 2, 1) == 1
    assert disjoint([0, 0, 12, 0], 2, 3) == 3
    assert disjoint([0, 0, 12, 0], 1, 3) == 0


if __name__ == '__main__':
    check()
    rows = []
    for label, load in LOADS.items():
        for mode, counts in zip(MODES, simulate(load)):
            rates = [f'{x * 100 / n:.3f}' for x, n in zip(counts, [45*N, N, N, N, N])]
            rows.append([label, mode[0], N, *counts, *rates])
    with (ROOT / 'connectivity.csv').open('w', encoding='utf-8', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['scenario','mode','trials','pairs_ok','rooms_ok','ge1','ge2','ge3',
                         'pairs_pct','rooms_pct','ge1_pct','ge2_pct','ge3_pct'])
        writer.writerows(rows)
    for row in rows:
        print(row[0], row[1], *row[-5:])
