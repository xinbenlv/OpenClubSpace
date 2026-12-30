"""本地抽象排队实验。模拟匿名工作项的容量竞争，不使用网络、真实报文或身份。"""
import csv
from collections import deque
from pathlib import Path
from random import Random

SEED, WINDOWS, BUDGET, LIMIT = 614, 2000, 64, 2
# 每分支正常身份数、每正常身份任务数、异常身份数、异常任务数、异常负载涉及的分支数。
SCENARIOS = {
    '均衡基线': ([6]*8, 1, 0, 0, 0),
    '正常分支不均': ([20]+[4]*7, 1, 0, 0, 0),
    '正常集中签收': ([2]*8, 3, 0, 0, 0),
    '异常集中于一身份': ([6]*8, 1, 1, 96, 1),
    '异常集中于一分支': ([6]*8, 1, 96, 96, 1),
    '异常分布于四分支': ([6]*8, 1, 96, 96, 4),
    '异常分布于所有分支': ([6]*8, 1, 96, 96, 8),
}
POLICIES = ['先到先服务','每身份限额','身份限额和分支轮转']


def schedule(jobs, policy, offset):
    # 调度器只接触分支和身份，不能访问正常或异常标签。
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
