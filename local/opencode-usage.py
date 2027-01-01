#!/usr/bin/env python3
"""Read-only drill-down of local OpenCode token/cost usage. No API keys or network.

    python3 local/opencode-usage.py --days 2
"""
import argparse
import collections
import datetime
import json
import sqlite3
from pathlib import Path

DB = Path.home() / ".local/share/opencode/opencode.db"
# Muse Spark estimate rates (USD per 1M tokens), matching docs/cost-control.md
RATES = {"promptPerM": 1.25, "cachedPerM": 0.15, "completionPerM": 4.25}


def load(days, limit):
    cut = int((datetime.datetime.now() - datetime.timedelta(days=days)).timestamp() * 1000)
    con = sqlite3.connect("file:" + str(DB) + "?mode=ro", uri=True, timeout=5)
    try:
        sessions = con.execute(
            "SELECT id, title, model, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, time_created, time_updated "
            "FROM session_v2 WHERE time_updated >= ? ORDER BY time_updated DESC LIMIT ?", (cut, limit)
        ).fetchall()
        messages = con.execute(
            "SELECT session_id, time_created, data FROM session_message WHERE time_created >= ?", (cut,)
        ).fetchall()
    finally:
        con.close()
    return sessions, messages


def bucket():
    return dict(cost=0.0, calls=0, inp=0, out=0, rsn=0, cr=0)


def add(b, cost, inp, out, rsn, cr):
    b["cost"] += cost; b["calls"] += 1
    b["inp"] += inp; b["out"] += out; b["rsn"] += rsn; b["cr"] += cr


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=float, default=2)
    ap.add_argument("--limit", type=int, default=100)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    if not DB.exists():
        print("OpenCode DB not found:", DB)
        return
    sessions, messages = load(args.days, args.limit)
    models, days, hours, sess = collections.defaultdict(bucket), collections.defaultdict(bucket), collections.defaultdict(bucket), collections.defaultdict(bucket)
    top = []
    for sid, tc, raw in messages:
        try:
            d = json.loads(raw)
        except ValueError:
            continue
        m = d.get("model")
        if not m:
            continue
        tok = d.get("tokens") or {}
        cache = tok.get("cache") or {}
        cost = float(d.get("cost") or 0)
        inp = int(tok.get("input") or 0); out = int(tok.get("output") or 0); rsn = int(tok.get("reasoning") or 0); cr = int(cache.get("read") or 0)
        model = f"{m.get('providerID','?')}/{m.get('id','?')}"
        dt = datetime.datetime.fromtimestamp(tc / 1000)
        for table, k in ((models, model), (days, dt.strftime("%Y-%m-%d")), (hours, dt.strftime("%m-%d %H:00")), (sess, sid)):
            add(table[k], cost, inp, out, rsn, cr)
        if cost > 0:
            top.append((cost, dt, sid, model, inp, out + rsn, cr))

    titles = {r[0]: r[1] for r in sessions}
    if args.json:
        print(json.dumps({
            "days": args.days,
            "sessions": [{"id": r[0], "task": r[1], "costUsd": r[3], "inputTokens": r[4], "outputTokens": r[5], "reasoningTokens": r[6], "cachedInputTokens": r[7]} for r in sessions],
            "byModel": dict(models), "byDay": dict(days), "byHour": dict(hours),
        }, indent=2, default=str))
        return

    total = sum(b["cost"] for b in models.values())
    print(f"OpenCode usage — last {args.days:g} day(s)  (read-only: {DB})")
    print(f"Total billed/estimated: ${total:.6f} · {sum(b['calls'] for b in models.values())} assistant calls · {len(sessions)} active sessions")
    print("\nBY MODEL")
    for k, v in sorted(models.items(), key=lambda x: -x[1]["cost"]):
        print(f"  {k:32s} ${v['cost']:9.6f}  calls={v['calls']:4d}  in={v['inp']:10,d}  out={v['out']:8,d}  rsn={v['rsn']:7,d}  cache_read={v['cr']:12,d}")
    print("\nBY DAY")
    for k, v in sorted(days.items()):
        print(f"  {k}  ${v['cost']:9.6f}  calls={v['calls']:4d}  in={v['inp']:10,d}  out={v['out']:8,d}  rsn={v['rsn']:7,d}  cache_read={v['cr']:12,d}")
    print("\nBY HOUR (top 10 by cost)")
    for k, v in sorted(hours.items(), key=lambda x: -x[1]["cost"])[:10]:
        print(f"  {k}  ${v['cost']:9.6f}  calls={v['calls']:4d}  in={v['inp']:10,d}  cache_read={v['cr']:12,d}")
    print("\nSESSIONS UPDATED IN WINDOW")
    for r in sessions:
        m = json.loads(r[2]) if r[2] and r[2].startswith("{") else {}
        print(f"  {r[0][:20]}  ${r[3] or 0:9.6f}  in={r[4] or 0:10,d}  out={r[5] or 0:8,d}  rsn={r[6] or 0:7,d}  cr={r[7] or 0:12,d}  {m.get('id','?')}/{m.get('providerID','?')}  {r[1][:60]}")
    print("\nTOP 8 SINGLE PAID CALLS")
    for c, dt, sid, model, inp, out, cr in sorted(top, reverse=True)[:8]:
        print(f"  ${c:9.6f}  {dt:%m-%d %H:%M}  {model:28s}  in={inp:9,d}  out+rsn={out:7,d}  cr={cr:12,d}  {sid[:20]}")
    # rate breakdown for Muse Spark estimate
    paid = models.get("meta/muse-spark-1.1")
    if paid:
        ci = paid["inp"] * RATES["promptPerM"] / 1e6
        cc = paid["cr"] * RATES["cachedPerM"] / 1e6
        co = (paid["out"] + paid["rsn"]) * RATES["completionPerM"] / 1e6
        print(f"\nMUSE SPARK ESTIMATE BREAKDOWN  input=${ci:.4f} ({ci/(ci+cc+co)*100:.1f}%)  cached=${cc:.4f} ({cc/(ci+cc+co)*100:.1f}%)  output+reasoning=${co:.4f} ({co/(ci+cc+co)*100:.1f}%)  cache_hit={paid['cr']/(paid['cr']+paid['inp'])*100:.1f}%")


if __name__ == "__main__":
    main()
