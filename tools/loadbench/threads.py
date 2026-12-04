#!/usr/bin/env python3
"""threads.py SID NAME OUT: every 20 ms, the CPU time (user + system, ms) of each thread of the
process NAME in session SID, as `MS_SINCE_1970 TID CPU_MS` lines in OUT, until it ends.
tools/loadbench.sh runs it with LOADBENCH_THREADS=1 for tools/loadbench/timeline.py."""
import os, sys, time

sid, name, out = int(sys.argv[1]), sys.argv[2][:15], sys.argv[3]
tick = 1000 / os.sysconf("SC_CLK_TCK")

def find():
    for p in os.listdir("/proc"):
        if not p.isdigit():
            continue
        try:
            stat = open(f"/proc/{p}/stat").read()
        except OSError:
            continue
        comm, rest = stat[stat.index("(") + 1:stat.rindex(")")], stat[stat.rindex(")") + 2:].split()
        if comm == name and int(rest[3]) == sid:
            return int(p)
    return None

with open(out, "w") as f:
    pid, t_end = None, time.time() + 300
    while pid is None and time.time() < t_end:
        pid = find()
        time.sleep(0.01)
    last = {}
    while pid is not None:
        now = int(time.time() * 1000)
        try:
            tids = os.listdir(f"/proc/{pid}/task")
        except OSError:
            break
        for t in tids:
            try:
                rest = open(f"/proc/{pid}/task/{t}/stat").read().rsplit(")", 1)[1].split()
            except OSError:
                continue
            cpu = int((int(rest[11]) + int(rest[12])) * tick)
            if last.get(t) != cpu:
                f.write(f"{now} {t} {cpu}\n")
                last[t] = cpu
        time.sleep(0.02)
