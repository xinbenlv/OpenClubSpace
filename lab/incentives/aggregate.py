"""Validate relay.cpp shards, retain each trial and pool paired comparisons."""
import csv
from pathlib import Path

HERE = Path(__file__).resolve().parent
PARTS = ("first", "p5", "p14", "p23", "p33")
SEEDS = (71, 72, 73)
GROUPS = ("all", "actual", "passive", "colluder", "other_willing", "noncolluder")
FIELDS = ("scenario refuse_pct collude_pct honest_pct kbps blocked_pct churn_pct seed "
          "policy group users linked priority blocks in5 in10 flawless gap1s worst_ms "
          "p50 p95 capped_sum_ms buffer_sum_ms played played_base quality_users "
          "buffer_saved_ms matched matched_saved_ms matched_faster both_blocks "
          "both_saved_ms").split()


def cases():
    """Keep the same configuration order and half-open shard bounds as relay.cpp."""
    def config(name, refuse, fraud=0, rate=480, blocked=0, churn=0):
        return name, refuse, fraud, 100 - refuse - fraud, rate, blocked, churn

    for r in (0, 25, 40, 60, 70, 75, 80, 85, 90, 95, 100):
        yield config("refuse", r)
    for a in (5, 10, 20, 30, 40, 50):
        yield config("fixed40", 60 - a, a)
    for a in (5, 10, 20, 30, 40, 0):
        yield config("replace", 50, a)
    for a in (10, 20, 30):
        for name in ("same_branch", "denial", "sleeper"):
            yield config(name, 60 - a, a)
    for r in (40, 60, 75):
        yield config("mobile", r, blocked=5, churn=10)
        yield config("churn", r, churn=10)
        yield config("narrow", r, rate=320, churn=10)
    yield config("joint", 50, 20, blocked=5, churn=10)
    yield config("all_fraud", 0, 100)


def keys(configs):
    for config in configs:
        name, _, fraud, *_ = config
        arms = ["equal", "local"]
        if name in ("sleeper", "churn", "joint") or (name == "fixed40" and fraud == 20):
            arms.append("local_fixed")
        if fraud:
            arms.append("signed")
        for seed in SEEDS:
            for arm in arms:
                for group in GROUPS:
                    yield (*config, seed, arm, group)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read():
    configs, bounds = list(cases()), (0, 5, 14, 23, 33, 43)
    rows = {}
    for part, start, end in zip(PARTS, bounds, bounds[1:]):
        expected = set(keys(configs[start:end]))
        with (HERE / (part + ".csv")).open(newline="") as stream:
            reader = csv.reader(stream)
            require(next(reader) == FIELDS, part + ": header mismatch")
            for line, values in enumerate(reader, 2):
                require(len(values) == len(FIELDS), (part, line, "width"))
                row = {k: v if k in ("scenario", "policy", "group") else int(v)
                       for k, v in zip(FIELDS, values)}
                key = tuple(row[k] for k in FIELDS[:10])
                require(key in expected, (part, line, "unexpected or duplicate", key))
                expected.remove(key)
                rows[key] = row
        require(not expected, (part, "missing", list(expected)[:3]))
    return {key: rows[key] for key in keys(configs)}


def check(rows):
    for key, r in rows.items():
        base = rows[(*key[:8], "equal", key[9])]
        n, b = r["users"], r["blocks"]
        require(n == base["users"] and b == n*100, key)
        require(0 <= r["in5"] <= r["in10"] <= r["linked"] * 100 <= b, key)
        require(0 <= r["played"] <= r["in10"] and r["played_base"] == base["played"], key)
        require(0 <= r["flawless"] <= r["linked"] and
                n - r["linked"] <= r["gap1s"] <= n - r["flawless"], key)
        require(0 <= r["matched_faster"] <= r["matched"] <=
                min(r["quality_users"], base["quality_users"]) <= n, key)
        require(0 <= r["priority"] <= n and
                0 <= r["both_blocks"] <= min(r["in10"], base["in10"]), key)
        require(r["buffer_saved_ms"] == base["buffer_sum_ms"] - r["buffer_sum_ms"], key)
        require(0 <= r["p50"] <= r["p95"] <= 10000 if r["in10"]
                else r["p50"] == r["p95"] == -1, key)
        if key[8] == "equal":
            require(r["matched"] == r["quality_users"] and
                    r["both_blocks"] == r["in10"] and
                    not any(r[k] for k in ("priority", "both_saved_ms", "matched_saved_ms")), key)
        if key[9] == "all":
            groups = [rows[(*key[:-1], g)] for g in GROUPS[1:]]
            require(n == 10000 and groups[1]["users"] == key[1]*100 and
                    groups[2]["users"] == key[2]*100, key)
            for k in FIELDS[10:]:
                if k not in ("worst_ms", "p50", "p95"):
                    require(r[k] == sum(x[k] for x in groups[:4]) ==
                            groups[4][k] + groups[2][k], (key, k))
        # The two sweeps share one identical setting. It is not a fourth seed.
        if key[0] == "replace" and key[2] == 10:
            require(list(r.values())[1:] ==
                    list(rows[("fixed40", *key[1:])].values())[1:], key)


def ratio(x, n, scale=1):
    return round(scale*x/n, 5) if n else ""


def summarize(rows, key):
    batch = [rows[(*key[:7], seed, *key[7:])] for seed in SEEDS]
    base = [rows[(*key[:7], seed, "equal", key[-1])] for seed in SEEDS]
    def total(k):
        return sum(r[k] for r in batch)
    n, b = total("users"), total("blocks")
    rates = [100*r["in10"]/r["blocks"] for r in batch if r["blocks"]]
    return dict(zip(FIELDS[:7] + ["policy", "group"], key),
                trials=len(batch), users=n, avg_linked=ratio(total("linked"), len(batch)),
                priority_pct=ratio(total("priority"), n, 100),
                in5_pct=ratio(total("in5"), b, 100), in10_pct=ratio(total("in10"), b, 100),
                min_in10_pct=round(min(rates), 5) if rates else "",
                max_in10_pct=round(max(rates), 5) if rates else "",
                in10_change_pp=ratio(total("in10") - sum(r["in10"] for r in base), b, 100),
                flawless_pct=ratio(total("flawless"), n, 100),
                gap1s_pct=ratio(total("gap1s"), n, 100),
                worst_ms=max(r["worst_ms"] for r in batch) if n else "",
                buffer_ms=ratio(total("buffer_sum_ms"), n),
                saved_ms=ratio(total("buffer_saved_ms"), n),
                played_pct=ratio(total("played"), b, 100),
                played_change_pp=ratio(total("played") - total("played_base"), b, 100),
                quality_pct=ratio(total("quality_users"), n, 100),
                quality_change_pp=ratio(total("quality_users") -
                                        sum(r["quality_users"] for r in base), n, 100),
                matched=total("matched"), matched_pct=ratio(total("matched"), n, 100),
                matched_saved_ms=ratio(total("matched_saved_ms"), total("matched")),
                matched_faster_pct=ratio(total("matched_faster"), total("matched"), 100),
                both_blocks=total("both_blocks"),
                both_saved_ms=ratio(total("both_saved_ms"), total("both_blocks")))


def write(filename, rows):
    with (HERE / filename).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    data = read()
    check(data)
    unique = dict.fromkeys((*k[:7], *k[8:]) for k in data)
    summary = [summarize(data, k) for k in unique]
    write("trials.csv", list(data.values()))
    write("summary.csv", summary)
    print(f"{len(list(cases()))} settings x {len(SEEDS)} seeds, "
          f"{len(data)} trial rows, {len(summary)} summary rows")
