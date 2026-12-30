"""Two-hop, no-TURN overlay experiment. Regenerates stage_bridge.csv and stage_bridge.md."""
import csv
import math
import random
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
BITS, FRAME, CLOCKS = 1120, 20, range(0,30000,20)
SEEDS = (7,59,313)
PER_STREAM = BITS / FRAME

def hop(rng):
    return 80 + rng.expovariate(1/26), rng.random() < 0.008

def experiment(capacity,role,pairs):
    # Each disjoint pair has two directed streams. The other 8 (or 7)
    # copies share the source uplink, but do not contend at the relay.
    source_copies = 8 if role=='speaker' else 9
    own_copies = 0 if role=='listener' else 9
    extra = 0 if role=='direct' else 2*pairs
    assert source_copies*PER_STREAM <= capacity
    times, own = Counter(), Counter()
    early_loss = late_loss = own_loss = qdrop = qown = 0
    for seed in SEEDS:
        events = []
        for d in range(2*pairs):
            order = random.Random(seed*100+d)
            net = random.Random(seed*100+d+10)
            for t in CLOCKS:
                pos = 1+int(order.random()*source_copies)
                dt,lost = hop(net)
                # Nine copies always fit in one 20 ms period at the swept capacities.
                arrival = t+30+pos*BITS/capacity+dt
                if lost:
                    early_loss += 1
                elif role=='direct':
                    times[math.ceil(arrival+15-t)] += 1
                else:
                    events.append((arrival+3,t,False))
        events.extend((t+30,t,True) for t in CLOCKS for _ in range(own_copies))
        listeners = random.Random(seed*100+30)
        local = random.Random(seed*100+40)
        end = 0
        for when,t,is_own in sorted(events):
            dt,lost = hop(local if is_own else listeners)
            finish = max(end,when*capacity)+BITS
            if finish-when*capacity > 600*capacity:
                qown += is_own
                qdrop += not is_own
                continue
            end = finish
            if lost:
                own_loss += is_own
                late_loss += not is_own
            else:
                histogram = own if is_own else times
                histogram[math.ceil(end/capacity+dt+15-t)] += 1
    count = len(CLOCKS)*len(SEEDS)
    n = 2*pairs*count
    nown = own_copies*count
    assert sum(times.values()) + early_loss+late_loss+qdrop == n
    assert sum(own.values()) + own_loss+qown == nown
    def rate(hist,total,limit):
        if not total:
            return None
        return round(100*sum(v for k,v in hist.items() if k<=limit)/total,4)
    threshold = math.ceil(.95*sum(times.values()))
    for p95,num in sorted(times.items()):
        threshold -= num
        if threshold<=0:
            break
    return dict(role=role, pairs=pairs, uplink_kbps=capacity,
                origin_kbps=source_copies*PER_STREAM, forward_kbps=extra*PER_STREAM,
                node_kbps=(extra+own_copies)*PER_STREAM, frames=n, first_lost=early_loss,
                queue_lost=qdrop, second_lost=late_loss, delivered=sum(times.values()),
                ready_p95_ms=p95, within400_pct=rate(times,n,400), within2000_pct=rate(times,n,2000),
                own_frames=nown, own_queue_lost=qown, own400_pct=rate(own,nown,400),
                own2000_pct=rate(own,nown,2000))

if __name__=='__main__':
    rows = [experiment(k,r,p) for k in (512,768,1024)
            for r,p in [('direct',2),('speaker',1),('speaker',2),('listener',1),('listener',2)]]
    assert rows[2]['node_kbps']==728 and rows[4]['node_kbps']==224
    assert rows[2]['queue_lost']>0 and rows[7]['queue_lost']==0
    assert all(x['within400_pct']<=x['within2000_pct'] for x in rows)
    with (OUT/'stage_bridge.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    doc="""# 一名浏览器用户能否为台上两对嘉宾转发音频？

[逐组数据](stage_bridge.csv) 来自纯代码推演。运行 `python3 stage_bridge.py` 重建结果。每个场景模拟 3 轮，每轮 30 秒。假设各条链路已经建立，不使用 TURN。模拟仅衡量容量和时间，不验证组网成功率。

## 每端上行账本

十人全开麦。每条音频每帧 20 ms，Opus 32 kbps 加上每包 60 字节开销，每方向 56 kbps。每对占两个方向。中继借用同一份源音频，逐包转发，不做重新编码。

| 角色 | 主动发送方每人上行 kbps | 节点自身语音 kbps | 转发 kbps | 节点合计 kbps | 若另发九路混音 |
|---|---:|---:|---:|---:|---:|
| 全直连嘉宾 | 504 | 504 | 0 | 504 | 864 |
| 嘉宾代转一对 | 448 | 504 | 112 | 616 | 976 |
| 嘉宾代转两对 | 448 | 504 | 224 | 728 | 1,088 |
| 独立听众代转一对 | 504 | 0 | 112 | 112 | 472 |
| 独立听众代转两对 | 504 | 0 | 224 | 224 | 584 |

主动发送方指需要互通的一对嘉宾中的任一人，两对共四人，彼此不重叠。嘉宾中继原已收到其余九人音频，主动发送方取消失效的直连后只需发八份。独立听众中继需要一份专门上游，替代失效的直连，主动发送方仍发九份。另发九路假定混音已就绪，每路 40 kbps 含开销，表中只做加法估算，未叠加进时序仿真。独立听众若仅收到部分嘉宾原声，还需要另取完整混音。

## 预先建好的每跳都采用相同的蜂窝合成参数

每跳独立增加 80 ms 固定延迟、均值 26 ms 的指数抖动和 0.8% 丢包。采集编码 30 ms，终端解码输出 15 ms。源端每帧随机选取目标副本在整批中的位置。各发送端均可在 20 ms 内发完原始副本。中继收到后增加 3 ms 处理，与自身九路语音共享一条 600 ms 上限的先进先出队列，队满丢新包。

| 容量 kbps | 节点角色 | 对数 | 节点负载 kbps | 就绪 P95 ms | 400 ms % | 2 s % | 节点自身语音 400 ms % |
|---:|---|---:|---:|---:|---:|---:|---:|
"""
    labels={'direct':'直连对照','speaker':'嘉宾中继','listener':'听众中继'}
    for x in rows:
        own='—' if x['own400_pct'] is None else f"{x['own400_pct']:.2f}"
        doc+=f"| {x['uplink_kbps']} | {labels[x['role']]} | {x['pairs']} | {x['node_kbps']:g} | {x['ready_p95_ms']} | {x['within400_pct']:.2f} | {x['within2000_pct']:.2f} | {own} |\n"
    doc+="""
表中关注需要互通的两人或四人，直连对照取同样四人。P95 只统计到达帧最早可播放的时间。两个截止送达率均含丢包，固定播放时早到的帧还要等到播放点。末列只统计节点自身的九份语音，直连行用另一名正常嘉宾作为对照。未模拟浏览器编解码性能、流控、接力重连、移动端后台挂起、链路相关性、鉴权和密钥分配。中继只做盲转的前提是实现可转发的音频帧协议。下行假定充足。两条空闲直连链路可以组成两跳路径，不代表任意两人都能找到共同中继。
"""
    (OUT/'stage_bridge.md').write_text(doc,encoding='utf-8')
    print(doc.split('各发送端')[-1])
