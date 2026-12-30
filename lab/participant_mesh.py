"""只允许参与者转发的十人语音房。复用 connectivity.py 的端点抽样和直连判据。"""
import sys
sys.dont_write_bytecode = True

import csv
import random
from connectivity import LOADS, N, PAIRS, ROOT, SEED, endpoint, transport

VOLUNTEERS = 12
CAP = 2
MODES = ('仅直连', '台上每人 2 对', '台上不限对数', '台上及 12 位听众各 2 对', '台上及 12 位听众不限对数')


def can_match(choices, n):
    """每对缺边选一位同时直连两端的转发者。增广路径求最大二分匹配。"""
    if len(choices) > n * CAP or not all(choices):
        return False
    # 每位中继有 CAP 个独立槽。优先处理可选转发者最少的缺边。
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
    # 重用旧试验每轮十人。跳过旧试验的一名听众、12 位候选、忙碌标志与 4 次池状态抽样。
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
    for label, config in {**LOADS, '全部禁用 UDP': (*LOADS['混合'][:4], 1., 1.)}.items():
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
