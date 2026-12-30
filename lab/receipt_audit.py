"""Offline sensitivity of delivery receipts to assignment, clustering and loss.
All identities are hypothetical local candidates. No network or cryptographic code.
"""
import csv
from collections import Counter
from itertools import combinations
from math import comb, sqrt
from pathlib import Path
from random import Random

DIR = Path(__file__).resolve().parent
BRANCHES, SIZE, K = 10, 20, 5
TOTAL = BRANCHES * SIZE
SHARES = (0, 5, 10, 20, 30, 50, 80, 100)
LOSSES = (0, 5, 15)
MINIMUM = (3, 4, 5)
TRIALS = 10000
SEED = 13371
POLICIES = {
    'choose': '自选收件人',
    'choose_cross': '自选五个外分支',
    'home': '同分支随机',
    'local': '全池随机',
    'cross': '随机五个外分支',
}

def placement(share, clustered):
    n = share * TOTAL // 100
    if clustered:
        return [max(0, min(SIZE, n - i*SIZE)) for i in range(BRANCHES)]
    assert n % BRANCHES == 0
    return [n//BRANCHES] * BRANCHES

def hypergeom(n, bad):
    return [comb(bad,j) * comb(n-bad,K-j) / comb(n,K) for j in range(K+1)]

def exact_counts(bad,policy):
    """Distribution of colluding recipients among K distinct assigned IDs."""
    if policy=='local':
        return hypergeom(TOTAL,sum(bad))
    if policy=='home':
        return hypergeom(SIZE,bad[0])
    if policy.startswith('choose'):
        n = sum(bad) if policy=='choose' else sum(x>0 for x in bad[1:])
        return [float(j==min(K,n)) for j in range(K+1)]
    dist = [0.] * (K+1)
    for selected in combinations(bad[1:],K):
        pmf = [1.]
        for b in selected:
            p = b/SIZE
            pmf = [v*(1-p)+u*p for v,u in zip(pmf+[0.],[0.]+pmf)]
        for j,value in enumerate(pmf):
            dist[j] += value/comb(BRANCHES-1,K)
    return dist

def simulate(bad,policy,rng):
    """One draw per claim. Loss variates are shared across loss conditions."""
    members = [i < b for b in bad for i in range(SIZE)]
    nonempty = sum(x>0 for x in bad[1:])
    tally = {loss:Counter() for loss in LOSSES}
    for _ in range(TRIALS):
        if policy=='cross':
            n = sum(rng.randrange(SIZE)<bad[b] for b in rng.sample(range(1,BRANCHES),K))
        elif policy in ('home','local'):
            n = sum(rng.sample(members[:SIZE] if policy=='home' else members,K))
        else:
            n = min(K,sum(bad) if policy=='choose' else nonempty)
        draws = [rng.randrange(100) for _ in range(K)]
        for loss in LOSSES:
            approvals = sum(x>=loss for x in draws[:n])
            honest = sum(x>=loss for x in draws[n:])
            tally[loss][approvals,honest] += 1
    return tally

def pass_rate(n,threshold,loss):
    p = loss/100
    return sum(comb(n,j)*(1-p)**j*p**(n-j) for j in range(threshold,n+1))

def evaluate():
    rows=[]
    for pattern in ('even','clustered'):
        for share in SHARES:
            bad = placement(share,pattern=='clustered')
            assert sum(bad)==share*TOTAL//100
            for index,policy in enumerate(POLICIES):
                seed = SEED+index+share*20+int(pattern=='clustered')*5000
                counts = exact_counts(bad,policy)
                assert abs(sum(counts)-1)<1e-12
                trials = simulate(bad,policy,Random(seed))
                for loss in LOSSES:
                    for minimum in MINIMUM:
                        tail = [pass_rate(n,minimum,loss) for n in range(K+1)]
                        false = sum(p*tail[j] for j,p in enumerate(counts))
                        honest = 1-tail[K]
                        # Honest relay gets randomly assigned recipients in this case.
                        withheld = 1-sum(p*tail[K-j] for j,p in enumerate(counts))
                        sample = trials[loss]
                        assert sum(sample.values())==TRIALS
                        empirical = (
                            sum(v for (a,b),v in sample.items() if a>=minimum)/TRIALS,
                            sum(v for (a,b),v in sample.items() if a+b<minimum)/TRIALS,
                            sum(v for (a,b),v in sample.items() if b<minimum)/TRIALS,
                        )
                        assert false <= 1-honest+1e-11 and honest <= withheld+1e-11
                        for theory,obs in zip((false,honest,withheld),empirical):
                            assert abs(theory-obs) < 7*sqrt(max(0,theory*(1-theory))/TRIALS)+.001
                        def pct(v):
                            return round(100*max(0,min(1,v)),8)
                        random_assignment = not policy.startswith('choose')
                        rows.append(dict(pattern=pattern,local_bad_pct=share,home_bad_pct=5*bad[0],
                            other_bad_pct=round(sum(bad[1:])*100/(TOTAL-SIZE),5),assignment=policy,
                            recipients=K,required=minimum,receipt_loss_pct=loss,
                            false_pass_pct=pct(false),honest_reject_pct=pct(honest),
                            reject_if_withhold_pct=pct(withheld) if random_assignment else None,
                            seed=seed,trials=TRIALS,sim_false_pass_pct=pct(empirical[0]),
                            sim_honest_reject_pct=pct(empirical[1]),
                            sim_reject_if_withhold_pct=pct(empirical[2]) if random_assignment else None))
    return rows

if __name__=='__main__':
    rows=evaluate()
    with (DIR/'receipt_audit.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(len(rows),'scenarios verified')
    lookup = {(r['pattern'],r['local_bad_pct'],r['assignment'],r['receipt_loss_pct'],r['required']):r for r in rows}
    assert len(lookup)==len(rows)
    assert lookup['even',0,'cross',0,3]['false_pass_pct']==0
    assert lookup['even',100,'cross',0,5]['false_pass_pct']==100
    assert lookup['clustered',20,'cross',0,3]['false_pass_pct']==0
    assert abs(lookup['even',20,'cross',5,3]['false_pass_pct']-100*pass_rate(5,3,81))<1e-7

    def fmt(v):
        return '—' if v is None else f'{v:.4f}'
    doc="""# 收据可以佐证一次具体投递，不能单独证明中继可靠

[可复现脚本](receipt_audit.py) · [720 组条件概率和抽样结果](receipt_audit.csv)

独立离线实验。下表为合成参数下的理论百分比，四舍五入到小数点后四位。每组另有 10,000 次模拟交叉核对。候选占比描述本地节点看见的名单，不能代替全网恶意用户比例。所有判定只针对一次分配，不代表某个用户的真实信誉。

## 谁决定收件人，往往比回执数量更重要

本地候选池包含 200 个不同身份，分属 10 个邀请分支，每支 20 个。待评中继位于第 0 支，不在候选池内。假设 20% 的候选人与中继串通。每轮分配 5 位不同收件人，需要 3 份回执。每份发出的回执独立丢失 5%。

- 均匀分布时，每支各 4 位同谋。集中分布时，同谋占满第 0 支和第 1 支。两种分布的局部总占比完全相同。
- 自选是保守对照，允许中继优先选择同谋。跨分支自选要求每名收件人来自一个不同外分支。自选全池在集中情景下只用同一邀请分支也能取得同样的结果。
- 随机分配由如实执行规则的本地节点在投递前一次完成。中继不能重抽。随机外分支先在其余 9 支中不放回抽 5 支，再从各支抽 1 人。分配者不知道谁是同谋。
- **误通过**指中继完全没有投递，只有同谋愿意作不实确认，回执数仍达标。**误拒**指中继已向所有指定收件人投递成功，回执数却不足。对比全体如实确认和同谋全部拒签。自选情形未指定诚实中继选人策略，因此不列自选拒签值。

| 同谋分布 | 分配方法 | 误通过 % | 无拒签时误拒 % | 同谋拒签时误拒 % |
|---|---|---:|---:|---:|
"""
    def rates(r):
        return ' | '.join(fmt(r[k]) for k in ('false_pass_pct','honest_reject_pct','reject_if_withhold_pct'))
    for pattern,label in [('even','均匀'),('clustered','集中')]:
        for policy,name in POLICIES.items():
            doc+=f"| {label} | {name} | {rates(lookup[pattern,20,policy,5,3])} |\n"
    doc+="""
集中情形的跨分支误通过恰好为零，因为本分支以外仅有一支含同谋，最多能拿到一份不实确认。均匀情形中，跨分支随机分配的误通过率反而略高于全池随机分配。不同分支不能证明不同控制人。上述零值不能外推到开放网络。

## 提高回执门槛会加重拒签造成的损失

以下各行都由本地节点随机指定五个不同外分支，每支一人。各支同谋比例相同。5 取 3 表示五位指定收件人中至少三位给出有效回执。

| 本地同谋 % | 回执丢失 % | 门槛 | 误通过 % | 无拒签时误拒 % | 同谋拒签时误拒 % |
|---:|---:|---|---:|---:|---:|
"""
    for share,loss,k in [(s,5,3) for s in SHARES]+[(20,5,4),(20,5,5),(20,0,3),(20,15,3)]:
        doc+=f"| {share} | {loss} | 5 取 {k} | {rates(lookup['even',share,'cross',loss,k])} |\n"
    doc+="""
## 结论只适用于指定收件人的指定片段

真实接收者仅能确认自己从指定中继收到约定内容。听众也可能从另一个上游听到相同音频。模型假设收据能区分本次分配、中继、接收者、片段和时间窗，去除重复，且收件人确实需要对应服务。即使五人都真实收听，也无法证明中继向其他人提供过服务。若中继只服务三位真实收件人且回执独立丢失 5%，仍有 0.95³ = 85.7375% 的机会满足 5 取 3。该结果只支持这三次投递。

收据缺失可能来自网络丢失或拒签。单次未达标宜记为证据不足，允许以后用新的真实投递补充。不能依此识别或处罚特定作弊者。模型没有授予任何诚实收件人识别他人身份、揭露同谋或否决其他收据的能力。

## 如何复跑和核查

在本目录运行 `python3 -B receipt_audit.py`。脚本只使用 Python 标准库。CSV 的前三个概率列是理论百分比，带 sim_ 前缀的三列是抽样百分比。相同收件人样本用于比较各门槛和丢失率，不能把各行当成独立试验。极低概率可能在抽样中出现零次。

给定五人中有 j 名同谋，令 B(n) 为 n 次独立回执中至少达到门槛的概率，每次成功率为 1 减丢失率。未服务误通过为 B(j)，全部诚实确认时误拒为 1−B(5)，拒签时误拒为 1−B(5−j)。程序按抽得 j 的概率加权求和。同分支和全池使用超几何分布。外分支随机方法枚举所有五支组合并逐支计算分布。程序另用固定种子逐轮抽取收件人、模拟回执丢失，验证抽样结果与理论值的偏差。

本实验不模拟真实账户、候选池形成、网络投递失败、关联丢包、分配者失信、长期重试、身份独立性或真实对抗。没有把本表概率乘到网络实验送达率上。
"""
    (DIR/'receipt_audit.md').write_text(doc,encoding='utf-8')
