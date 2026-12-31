"""Model a ten-speaker room with participant relays only.

Reuse endpoint sampling and the direct connection test from connectivity.py.
"""
import sys
sys.dont_write_bytecode = True

import csv
import random
from connectivity import LOADS, N, PAIRS, ROOT, SEED, endpoint, transport

VOLUNTEERS = 12
CAP = 2
MODES = (
    'Direct only',
    'Speakers only (2 pairs each)',
    'Speakers only (unlimited)',
    'Speakers and 12 listeners (2 pairs each)',
    'Speakers and 12 listeners (unlimited)',
)


def can_match(choices, n):
    """Match each disconnected pair to a relay with direct links to both endpoints.

    Use augmenting paths to find a maximum bipartite matching.
    """
    if len(choices) > n * CAP or not all(choices):
        return False
    # Each relay has CAP slots. Start with pairs that have the fewest eligible relays.
    owners = [-1] * (CAP * n)
    order = sorted(choices, key=lambda x: bin(x).count("1"))
    def assign(edge, seen):
        candidates = order[edge]
        while candidates:
            bit = candidates & -candidates
            candidates ^= bit
            start = (bit.bit_length() - 1) * CAP
            for slot in range(start, start + CAP):
                if slot not in seen:
                    seen.add(slot)
                    if owners[slot] == -1 or assign(owners[slot], seen):
                        owners[slot] = edge
                        return True
        return False
    return all(assign(i, set()) for i in range(len(order)))


def evaluate(stage, helpers):
    if any(not person[2] for person in stage):
        return (False,) * len(MODES)
    neighbors = [0] * 10
    missing = []
    for i, j in PAIRS:
        if transport(stage[i], stage[j]) == 0:
            neighbors[i] |= 1 << j
            neighbors[j] |= 1 << i
        else:
            missing.append((i, j))
    if not missing:
        return (True,) * len(MODES)
    seats = [neighbors[i] & neighbors[j] for i, j in missing]
    small = can_match(seats, 10)
    if small:
        return False, True, True, True, True
    for k, v in enumerate(helpers, 10):
        for i, person in enumerate(stage):
            if transport(person, v) == 0:
                neighbors[i] |= 1 << k
    extra = [neighbors[i] & neighbors[j] for i, j in missing]
    return False, False, all(seats), can_match(extra, 10 + len(helpers)), all(extra)


def sample(load):
    # Reproduce the ten speakers in each connectivity.py trial. Skip its draws for
    # one listener, 12 candidates, their busy flags, and four pool states.
    rng = random.Random(SEED)
    extra = random.Random(SEED + 1)
    scores = [0] * len(MODES)
    eligible = 0
    helper_load = (*load[:4], 0., 0.)
    for _ in range(N):
        stage = [endpoint(rng, load) for _ in range(10)]
        endpoint(rng, load)
        for _ in range(12):
            endpoint(rng, load)
            rng.random()
        for _ in range(4):
            rng.random()
        if not all(p[2] for p in stage):
            continue
        eligible += 1
        helpers = [endpoint(extra, helper_load) for _ in range(VOLUNTEERS)]
        for i, ok in enumerate(evaluate(stage, helpers)):
            scores[i] += ok
    d, s, u, h, v = scores
    assert 0 <= d <= s <= u <= v <= eligible <= N
    assert s <= h <= v
    return scores, eligible


def check():
    a = (1, False, True, True)
    b = (2, False, True, True)
    c = (3, False, True, True)
    x = (1, False, False, True)
    assert evaluate([a]*10, []) == (True,)*5
    assert not any(evaluate([a]*9+[x], [c]*12))
    assert evaluate([a]*5+[b]*5, [c]*12) == (False,)*4+(True,)
    assert evaluate([a]*4+[b]*4+[c]*2, [c]*12) == (False, False, True, True, True)
    assert not can_match([1, 1, 1], 2)
    assert can_match([3, 3, 5, 5, 5, 5], 3)


if __name__ == '__main__':
    check()
    rows = []
    for label, config in {**LOADS, 'UDP blocked for all': (*LOADS['mixed'][:4], 1., 1.)}.items():
        scores, eligible = sample(config)
        for mode, success in zip(MODES, scores):
            rows.append([label, mode, N, success, N-success,
                         f'{success*100/N:.3f}', f'{(N-success)*100/N:.3f}',
                         eligible, f'{success*100/eligible:.3f}' if eligible else 'NA',
                         f'{100*(1-config[4])**10:.4f}'])
            print(*rows[-1])
    with (ROOT/'participant_mesh.csv').open('w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['scenario','policy','trials','all_ok','any_failed','all_ok_pct',
                    'any_failed_pct','all_udp_count','ok_given_all_udp_pct','udp_ceiling_pct'])
        w.writerows(rows)
