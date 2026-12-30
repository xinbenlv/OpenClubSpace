"""Deterministic, offline packet simulation for ten simultaneous WebRTC talkers.
Run python3 stage.py to rebuild stage.csv and stage.md. No sockets or codecs.
"""
import csv
import math
import random
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path

N, FRAME, SECONDS = 10, 20, 30
SEEDS = (7, 59, 313)
TICKS = SECONDS * 1000 // FRAME
CAPTURE_ENCODE, DECODE_RENDER = FRAME + 10, 15
OUT = Path(__file__).resolve().parent

@dataclass(frozen=True)
class Case:
    name: str
    kbps: int = 32
    uplink: int = 1024
    weak: int = 0   # if positive, replaces node 0's uplink only
    overhead: int = 60
    base: int = 80
    mean_jitter: int = 26
    loss: float = .008
    playout: int = 280
    turn_tcp: bool = False
    blackout: int = 0
    queue_limit: int = 600

    @property
    def packet_bits(self):
        return self.kbps * FRAME + self.overhead * 8

    @property
    def load(self):
        return self.packet_bits * (N-1) / FRAME

cell = Case("蜂窝基线")
cases = [
    Case("良好", uplink=3000, base=35, mean_jitter=8, loss=.001, playout=180),
    cell,
    replace(cell, name="IPv6 包头", overhead=80, uplink=512),
    replace(cell, name="全员 TURN/TLS", overhead=98, base=125, mean_jitter=18,
            turn_tcp=True, loss=.003, playout=380),
    replace(cell, name="单端双向断网 1.5 秒", blackout=1500),
    replace(cell, name="单端上行受限", weak=384),
    *(replace(cell, name=f"全员 {u}k", uplink=u) for u in (320,384,448,480,504,512,640)),
    replace(cell, name="384k 短队列", uplink=384, queue_limit=60),
    replace(cell, name="384k 降至 20k", uplink=384, kbps=20),
    replace(cell, name="384k 降至 16k", uplink=384, kbps=16),
]
def percentile(hist):
    target = math.ceil(.95 * sum(hist.values()))
    for d,n in sorted(hist.items()):
        target -= n
        if target <= 0:
            return d

def simulate(c, seeds):
    # One independent FIFO per sender, shared by all nine outgoing copies.
    hist, routes, late_routes = Counter(), Counter(), Counter()
    dropped = offline = lost = maxgap = 0
    for seed in seeds:
        for s in range(N):
            order = random.Random(seed*1000+s)
            net = random.Random(seed*1000+s+100)
            capacity = c.weak if s == 0 and c.weak else c.uplink
            # Exact integer bit-times avoid drift at critical utilization.
            end, previous, gap = 0, [0]*N, [0]*N
            for frame in range(TICKS):
                t = frame*FRAME
                now = (t+CAPTURE_ENCODE)*capacity
                first = order.randrange(N-1)
                for k in range(N-1):
                    r = (s + 1 + (first+k) % (N-1)) % N
                    dt = net.expovariate(1/c.mean_jitter) if c.mean_jitter else 0
                    erased = net.random() < c.loss
                    stall = c.turn_tcp and net.random() < .0025
                    finish = max(now,end) + c.packet_bits
                    works = False
                    if finish-now > c.queue_limit*capacity:
                        dropped += 1
                    else:
                        end = finish
                        arrival = end/capacity + c.base + dt
                        if c.turn_tcp:
                            arrival = previous[r] = max(previous[r],arrival + 160*stall)
                        if c.blackout and (s == 0 or r == 0) and 12000 <= t < 12000 + c.blackout:
                            offline += 1
                        elif erased:
                            lost += 1
                        else:
                            ready = math.ceil(arrival + DECODE_RENDER - t)
                            hist[ready] += 1
                            if ready <= 2000:
                                late_routes[s,r] += 1
                            if ready <= 400:
                                routes[s,r] += 1
                                works = True
                    gap[r] = 0 if works else gap[r]+FRAME
                    maxgap = max(maxgap, gap[r])
    expected = len(seeds)*TICKS*N*(N-1)
    received = sum(hist.values())
    assert received + dropped + offline + lost == expected
    def within(limit):
        return sum(n for delay,n in hist.items() if delay <= limit)
    assert sum(routes.values()) == within(400) <= within(2000) <= received
    assert sum(late_routes.values()) == within(2000)
    def worst_of(counts):
        return min((counts[i,j],i,j) for i in range(N) for j in range(N) if i!=j)
    worst,s,r = worst_of(routes)
    worst2,s2,r2 = worst_of(late_routes)
    def pct(n,den=expected):
        return round(n*100/den,4)
    return dict(scenario=c.name, seed='aggregate' if len(seeds)>1 else seeds[0],
                opus_kbps=c.kbps, overhead_bytes=c.overhead, offered_kbps=c.load,
                uplink_kbps=c.uplink, node0_kbps=c.weak or c.uplink, queue_limit_ms=c.queue_limit,
                propagation_ms=c.base, exp_mean_ms=c.mean_jitter, loss_rate=c.loss, frames=expected,
                fifo_drops=dropped, blackout_loss=offline, network_loss=lost, received=received,
                ready_p95_ms=percentile(hist), fixed_playout_ms=c.playout,
                play_pct=pct(within(c.playout)), within400_pct=pct(within(400)),
                within2000_pct=pct(within(2000)), worst_path=f'{s}→{r}',
                worst400_pct=pct(worst,len(seeds)*TICKS), longest_gap400_ms=maxgap,
                worst2000_path=f'{s2}→{r2}', worst2000_pct=pct(worst2,len(seeds)*TICKS))

def check():
    perfect = replace(cell,mean_jitter=0,base=0,loss=0,uplink=504)
    a = simulate(perfect,(7,))
    assert perfect.load == 504 and a['within400_pct']==100 and a['ready_p95_ms']==65
    b = simulate(replace(perfect,blackout=1500),(7,))
    assert b['blackout_loss']==18*75 and b['within400_pct']==99 and b['longest_gap400_ms']==1500
    c = simulate(replace(perfect,uplink=384),(7,))
    assert c['fifo_drops']>0 and c['within400_pct'] < c['within2000_pct'] < 100

if __name__ == '__main__':
    check()
    rows = []
    for c in cases:
        agg = simulate(c,SEEDS)
        rows.append(agg)
        trials = [simulate(c,(s,)) for s in SEEDS]
        assert agg['received'] == sum(t['received'] for t in trials)
        rows.extend(trials)
        print(c.name, *(agg[k] for k in ['offered_kbps','ready_p95_ms','play_pct','within400_pct','within2000_pct','worst400_pct','longest_gap400_ms']),flush=True)
    with (OUT/'stage.csv').open('w',newline='',encoding='utf-8') as handle:
        w=csv.DictWriter(handle,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    intro = """# 十人全互连语音仿真

所有参数均为合成假设。脚本没有采集真实设备、运营商或浏览器数据。运行 `python3 stage.py` 可重建本页和 [逐组结果](stage.csv)。脚本只依赖 Python 标准库。

## 如何读表

每种情景模拟 3 次，每次 30 秒，种子为 7、59、313。10 人同时连续发语音，共 45 对、90 个方向。每组统计 405,000 次单帧单向投递。各情景使用相同种子，便于配对比较。

- **就绪 P95** 统计成功到达的帧，含采集、编解码、排队、传播和设备开销。丢失帧不计入 P95，必须同时查看送达率。
- **固定播放** 表示预设的总延迟，含抖动缓冲。按时的帧等到指定时间播放，晚帧直接丢弃。固定播放列给出毫秒数和按时播放百分比。
- **400 ms、2 s** 分别模拟改用这两个截止时间的理想送达率，分母均含所有丢包和断网的帧。2 s 结果不能恢复已经在固定播放时错过的声音。
- **最差** 分别在 90 个方向中取最低送达率。**最长缺口** 取所有试验中单方向连续错过 400 ms 的最长时段。未模拟听感上的丢包掩蔽。

| 情景 | 需求 kbps | 就绪 P95 ms | 固定播放 ms / % | 400 ms % | 2 s % | 最差 400 ms % | 最差 2 s % | 最长缺口 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
"""
    table = [
        f"| {r['scenario']} | {r['offered_kbps']:g} | {r['ready_p95_ms']} | "
        f"{r['fixed_playout_ms']} / {r['play_pct']:.2f} | {r['within400_pct']:.2f} | "
        f"{r['within2000_pct']:.2f} | {r['worst400_pct']:.2f} | {r['worst2000_pct']:.2f} | "
        f"{r['longest_gap400_ms']} |"
        for r in rows if r['seed']=='aggregate'
    ]
    notes = """

## 模型与限制

每人每 20 ms 生成九份同帧副本，随机轮换首个收件人。每人的九份副本共用一个先进先出上行队列。若预计离队时间超过队列上限，队列丢弃新包。默认上限 600 ms，另测 60 ms。模型假定下行充足。

- Opus 按固定 32 kbps 模拟，每帧 80 字节。IPv4、UDP、RTP、扩展和认证分别假定 20、8、12、10、10 字节。每端上行需求为 9 × 50 × 140 × 8 = 504,000 bit/s。IPv6 假定多 20 字节。TURN/TLS 假定单帧单记录，共 98 字节开销，含 IPv4 20、TCP 20、TLS 22、TURN 4、RTP 12、扩展 10、认证 10。未计链路层和控制包。
- 采集与编码 30 ms，解码与输出 15 ms。单程网络时间为固定值加独立指数抖动。良好情景上行 3,000 kbps，网络 35 + 均值 8 ms，随机丢包 0.1%。蜂窝基线上行 1,024 kbps，网络 80 + 均值 26 ms，随机丢包 0.8%。
- 全员 TURN/TLS 假定上行 1,024 kbps，网络 125 + 均值 18 ms，后续路径残余丢包 0.3%。每包另有 0.25% 概率停顿 160 ms，同方向后续包须等前包到达。模型只近似队头阻塞。基线和 TURN 的丢包假设不同，不能据此推断谁更可靠。
- 其余情景沿用蜂窝参数。IPv6 设上行 512 kbps。单端受限指终端 0 上行 384 kbps。断网情景强制丢弃第 12 至 13.5 秒间生成的全部涉及终端 0 的包，随后立即恢复。各组上行数值见 CSV。
- 这是固定负荷排队压力测试。504 kbps 的临界值只适用于这里的理想恒定负荷。短队列能减少积压，但无法弥补持续带宽缺口。降码率情景只比较负载，不评估音质。脚本未模拟 WebRTC 自适应、重传、静音抑制、前向纠错、设备耗电、无线切换重连、ICE 失败和下行竞争。十人设备是否达标仍需真机实测。
"""
    (OUT/'stage.md').write_text(intro+'\n'.join(table)+notes,encoding='utf-8')
