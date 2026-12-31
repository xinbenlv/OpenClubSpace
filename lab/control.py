"""Simulate anonymous jobs competing for capacity in a local queue.

The experiment uses no network connections, real messages or real identities.
"""
import csv
from collections import deque
from pathlib import Path
from random import Random

SEED, WINDOWS, BUDGET, LIMIT = 614, 2000, 64, 2
# Each tuple gives legitimate identities per branch, jobs per legitimate identity,
# identities generating excess work, excess jobs and branches with excess work.
SCENARIOS = {
    'Balanced baseline': ([6]*8, 1, 0, 0, 0),
    'Uneven branch sizes': ([20]+[4]*7, 1, 0, 0, 0),
    'Bursts of legitimate receipts': ([2]*8, 3, 0, 0, 0),
    'Excess load from one identity': ([6]*8, 1, 1, 96, 1),
    'Excess load in one branch': ([6]*8, 1, 96, 96, 1),
    'Excess load across four branches': ([6]*8, 1, 96, 96, 4),
    'Excess load across all branches': ([6]*8, 1, 96, 96, 8),
}
POLICIES = ['FIFO','Per-identity quota','Quota and round robin across branches']


def schedule(jobs, policy, offset):
    # The scheduler sees branch and identity only. Job labels stay hidden.
    if policy == 0:
        return jobs[:BUDGET], 0
    quota, kept = {}, []
    for branch, user in jobs:
        if quota.get(user, 0) < LIMIT:
            quota[user] = quota.get(user, 0) + 1
            kept.append((branch, user))
    if policy == 1:
        return kept[:BUDGET], len(jobs)-len(kept)
    queues = [deque() for _ in range(8)]
    for job in kept:
        queues[job[0]].append(job)
    active = deque((offset+i)%8 for i in range(8) if queues[(offset+i)%8])
    selected = []
    while active and len(selected) < BUDGET:
        b = active.popleft()
        selected.append(queues[b].popleft())
        if queues[b]:
            active.append(b)
    return selected, len(jobs)-len(kept)


def run(name, config):
    rng = Random(SEED)
    normal, burst, identities, excess, affected = config
    valid = [(b, i) for i,b in enumerate(b for b,n in enumerate(normal) for _ in range(n))]
    known = set(valid)
    work = valid*burst + [(i%affected, len(valid)+i%identities) for i in range(excess)]
    total = len(valid)*burst
    same = sum(normal[:affected])*burst
    assert total == 48 and len(work)==total+excess
    counts = [[0]*5 for _ in POLICIES]
    for window in range(WINDOWS):
        jobs = work.copy()
        rng.shuffle(jobs)
        for policy, c in enumerate(counts):
            selected, rejected = schedule(jobs, policy, window%8)
            assert len(selected) <= BUDGET
            c[3] += rejected
            c[4] += len(jobs) - rejected - len(selected)
            for job in selected:
                c[2 if job not in known else int(job[0] >= affected)] += 1
    def pct(x, d):
        return f'{100*x/d:.3f}' if d else 'NA'
    for policy, (hot, cool, noise, rejected, expired) in enumerate(counts):
        ok = hot+cool
        assert ok+noise+rejected+expired == WINDOWS*len(work)
        assert ok <= total*WINDOWS and hot <= same*WINDOWS
        if policy==0 or (burst <= LIMIT and excess==0):
            assert ok==total*WINDOWS or excess>0
        if policy==2 and affected==1:
            assert cool==(total-same)*WINDOWS
        yield [name, POLICIES[policy], WINDOWS, total*WINDOWS, same*WINDOWS, ok,
               hot, cool, noise, rejected, expired, pct(ok,total*WINDOWS),
               pct(hot,same*WINDOWS), pct(cool,(total-same)*WINDOWS),
               pct(noise,BUDGET*WINDOWS)]


if __name__=='__main__':
    rows = [row for name, config in SCENARIOS.items() for row in run(name, config)]
    with Path(__file__).with_suffix('.csv').open('w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow('scenario policy windows normal_total same_total normal_done same_done other_done noise_done quota_rejected expired normal_pct same_pct other_pct noise_budget_pct'.split())
        writer.writerows(rows)
    for row in rows:
        print(*row[:2], *row[-4:])
