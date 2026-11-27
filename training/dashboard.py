"""Local results page: http://127.0.0.1:8800  (only reachable from this computer).

    python training/dashboard.py

Read-only: it shows what training and testing wrote to disk. The page itself is dashboard.html.
"""

from __future__ import annotations

import csv
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CK = ROOT / "training" / "checkpoints"
RESULTS = ROOT / ".devforge" / "results"
LOG = ROOT / ".devforge" / "logs" / "pipeline.log"
PAGE = Path(__file__).with_name("dashboard.html")
PORT = 8800
# games per tier in pipeline.benchmark: 8 generated levels x 2 seeds, plus two_rooms (tier 2) and
# three Freedoom maps (tier 4)
BENCH_GAMES = {"combat": 16, "explore": 18, "keys": 16, "gauntlet": 22}
_gpu = {"at": 0.0, "temp": None}


def read_log(path: Path) -> list:
    rows: list = []
    if path.exists():
        for r in csv.DictReader(path.open()):  # skip half-written lines and step ranges repeated by a resume
            if r.get("step") and r["step"].isdigit() and None not in r.values() and "" not in r.values():
                while rows and int(rows[-1]["step"]) >= int(r["step"]):
                    rows.pop()
                rows.append(r)
    return rows


def thin(rows: list, limit: int = 400) -> list:
    """Evenly spaced subset that always keeps the newest row."""
    if len(rows) <= limit:
        return rows
    step = len(rows) / limit
    return [rows[int(i * step)] for i in range(limit - 1)] + [rows[-1]]


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):  # missing, or being rewritten right now
        return default


def gpu_temp() -> int | None:
    """Read-only query, at most once every 15 s."""
    if time.time() - _gpu["at"] > 15:
        _gpu["at"] = time.time()
        try:
            out = subprocess.check_output(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader"],
                                          text=True, timeout=10,
                                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            _gpu["temp"] = int(out.split()[0])
        except (OSError, subprocess.SubprocessError, ValueError, IndexError):
            _gpu["temp"] = None
    return _gpu["temp"]


def status() -> dict:
    """Is training writing anything, and when does the current block end?"""
    files = [p for p in (LOG, CK / "distill_log.csv", CK / "rl" / "log.csv") if p.exists()]
    age = time.time() - max((p.stat().st_mtime for p in files), default=0)
    lines = LOG.read_text(encoding="utf-8", errors="replace").splitlines() if LOG.exists() else []
    block, ends = "", None
    for line in reversed(lines):
        m = re.match(r"\[(\d\d):(\d\d)\] (teacher phase for|reinforcement learning round,|benchmarking:) *(.*)", line)
        if not m:
            continue
        block = {"teacher phase for": "Teacher phase", "benchmarking:": "Benchmark"}.get(m[3], "Reinforcement learning")
        hours = re.match(r"([\d.]+) h", m[4])
        if hours:
            start = datetime.now().replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
            if start > datetime.now() + timedelta(minutes=1):
                start -= timedelta(days=1)
            ends = (start + timedelta(hours=float(hours[1]))).strftime("%H:%M")
        break
    return {"live": age < 420, "age": int(age), "block": block, "ends": ends,
            "recent": [x[:200] for x in lines if x.startswith("[")][-6:]}


def snapshot() -> dict:
    return {"distill": thin(read_log(CK / "distill_log.csv")), "rl": thin(read_log(CK / "rl" / "log.csv")),
            "eval": load_json(RESULTS / "eval.json", None), "bench": load_json(RESULTS / "benchmarks.json", []),
            "games": BENCH_GAMES, "status": status(), "gpu": gpu_temp(),
            "now": datetime.now().strftime("%H:%M:%S")}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(RESULTS), **kwargs)

    def _send(self, body: bytes, kind: str):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self._send(PAGE.read_bytes(), "text/html; charset=utf-8")
        if path == "/data.json":
            return self._send(json.dumps(snapshot()).encode(), "application/json")
        return super().do_GET()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = sys.platform != "win32"  # on Windows this would let two servers share the port


if __name__ == "__main__":
    RESULTS.mkdir(parents=True, exist_ok=True)
    print(f"Results page: http://127.0.0.1:{PORT}", flush=True)
    Server(("127.0.0.1", PORT), Handler).serve_forever()
