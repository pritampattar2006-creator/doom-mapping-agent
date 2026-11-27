"""Builds the 2-page project brief (docs/PROJECT_BRIEF.pdf) from the benchmark history and logs.

    python training/brief.py
"""

from __future__ import annotations

import csv
import json
import sys
import textwrap
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "submission"))

import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.backends.backend_pdf import PdfPages  # noqa: E402

from model import DoomNet  # noqa: E402

A4 = (8.27, 11.69)
BLUE, INK, MUTED, GRID = "#2a78d6", "#0b0b0b", "#52514e", "#e1e0d9"
TIERS = (("combat", "1 Combat"), ("explore", "2 Exploration"), ("keys", "3 Keys and locks"),
         ("gauntlet", "4 Gauntlet"))


def read_log(path: Path) -> list[dict]:
    """CSV log; after a resume a step range repeats, so keep only the continued run."""
    rows: list[dict] = []
    if path.exists():
        for r in csv.DictReader(path.open()):
            if r.get("step") and r["step"].isdigit() and None not in r.values():
                while rows and int(rows[-1]["step"]) >= int(r["step"]):
                    rows.pop()
                rows.append(r)
    return rows


class Page:
    def __init__(self):
        self.fig = plt.figure(figsize=A4)
        self.y = 0.955

    def title(self, text, size=17):
        self.fig.text(0.07, self.y, text, fontsize=size, weight="bold", color=INK, va="top")
        self.y -= size / 540

    def head(self, text):
        self.y -= 0.005
        self.title(text, 11)

    def para(self, text, bullet=False):
        lines = textwrap.wrap(text, 106 if bullet else 110)
        for i, line in enumerate(lines):
            prefix = ("•  " if i == 0 else "    ") if bullet else ""
            self.fig.text(0.075 if bullet else 0.07, self.y, prefix + line, fontsize=8.6, color=INK, va="top")
            self.y -= 0.0132
        self.y -= 0.0025


def table(fig, box, rows, columns, widths):
    ax = fig.add_axes(box)
    ax.axis("off")
    t = ax.table(cellText=rows, colLabels=columns, bbox=(0, 0, 1, 1), cellLoc="right", colWidths=widths)
    t.auto_set_font_size(False)
    t.set_fontsize(8)
    for (r, _), cell in t.get_celld().items():
        cell.set_edgecolor(GRID)
        if r == 0:
            cell.set_text_props(weight="bold")


def main():
    params = sum(p.numel() for p in DoomNet().parameters())
    ck = ROOT / "training" / "checkpoints"
    teacher, rl = read_log(ck / "distill_log.csv"), read_log(ck / "rl" / "log.csv")
    hist_file = ROOT / ".devforge" / "results" / "benchmarks.json"
    history = json.loads(hist_file.read_text()) if hist_file.exists() else []
    out = ROOT / "docs" / "PROJECT_BRIEF.pdf"

    with PdfPages(out) as pdf:
        p = Page()
        p.title("StrawHats: a DOOM agent that remembers the map")
        p.para("Yugaantar 2026, DevForge Track 1: \"Can It Play DOOM?\"")
        p.head("What is different")
        p.para("The observation has no global coordinates, so the agent builds its own private map from its turns, "
               "velocity and 360 degree rays. Locked doors and keycards stay remembered after they leave view, which "
               "makes backtracking possible. A teacher that may only plan over what has already been seen shows the "
               "network how to chain these steps; reinforcement learning then improves on it. At evaluation every "
               "action is sampled from the neural network.")
        p.head("1. Sensory and state representation")
        for t in ("Rays: 9 channels x 64 directions (distance, proximity, hit type, already-visited fraction).",
                  "Colour thumbnail: 30 x 40 pixels read by a small CNN, so exit pads and keycard colours can be seen.",
                  "Entities: a variable-size set of up to 32 visible objects with class and relative motion.",
                  "State vector (49): vitals, keys, previous action, pointers to the nearest remembered door, locked "
                  "door and keycard."):
            p.para(t, bullet=True)
        p.head("2. Spatial memory")
        p.para("Heading is tracked from the agent's own turn actions and position from its velocity, then corrected "
               "by matching the current wall hits against remembered walls. Rays paint free space, walls and doors "
               "into a wrap-around grid at two scales; keycards, pickups and visit counts are added, and opened doors "
               "are forgotten. The network reads two heading-aligned 21 x 21 crops (16 channels). The memory is fixed "
               "preprocessing: it contains no path planning, never chooses a button and is cleared by reset().")
        p.head(f"3. Network ({params / 1e6:.2f} million parameters)")
        for t in ("Circular 1-D convolutions over the ray ring, so directions behind the player wrap around.",
                  "Entity set encoder: per-entity network, then learned attention queries over the visible set.",
                  "CNNs over the memory map and the colour thumbnail, state MLP; a 256-unit GRU for memory.",
                  "Six action heads (move, strafe, turn, attack, use, weapon), value head and auxiliary heads."):
            p.para(t, bullet=True)
        p.head("4. Training and exploration")
        for t in ("Teacher to student (DAgger): a scripted teacher, used in training only, plans over cells already "
                  "seen; the student imitates it. Rare actions (fire, use, weapon) get higher loss weight.",
                  "Own recurrent PPO with an asynchronous actor pool (no Stable-Baselines3), fading imitation term.",
                  "Exploration: Random Network Distillation curiosity plus a reward for each new area.",
                  "Procedural curriculum of combat, exploration, keycard and locked door, and gauntlet levels.",
                  "Tried, not adopted (lower benchmark after a short fine-tune): damage and miss rewards, potential-"
                  "based path guidance, replay of weak levels, and a value-iteration planner on the memory map."):
            p.para(t, bullet=True)
        p.head("Engineering")
        p.para("The decision time measured by the validator is about 9 ms (budget about 40 ms). No network access "
               "or file writes at evaluation.")
        pdf.savefig(p.fig)
        plt.close(p.fig)

        p = Page()
        p.title("Results", 15)
        bench = ROOT / ".devforge" / "bench_fixed"
        runs = [(label, json.loads((bench / f"result_{key}.json").read_text())) for label, key in (
            ("earlier model", "ours_sampled"), ("previous model", "v3_sampled"), ("latest model", "latest_12M"),
            ("+ training changes", "v3_improved"), ("+ planner", "v4_planner"))]
        p.para("All models played the same 40 generated maps twice (80 games, 10 maps per tier). These maps were "
               "not used to build any of them. The weighted score is our estimate of the hidden scorer.")
        rows = [[n, f"{r['score']:.0f}", f"{r['exits']}/80", f"{r['death']:.0%}", f"{r['kills']}/{r['monsters']}",
                 *[f"{r['tiers'][t]['exits']}/20" for t in "1234"]] for n, r in runs]
        p.y -= 0.01
        table(p.fig, (0.06, p.y - 0.14, 0.88, 0.13), rows,
              ["model", "score", "exits", "died", "kills", "T1", "T2", "T3", "T4"], [0.25] + [0.094] * 8)
        p.y -= 0.165
        s_ = runs[2][1]
        z, k, n = 1.96, s_["exits"], 80
        mid = (k / n + z * z / (2 * n)) / (1 + z * z / n)
        half = z * (k / n * (1 - k / n) / n + z * z / (4 * n * n)) ** 0.5 / (1 + z * z / n)
        p.para(f"Latest model: exit reached in {k} of {n} games (95 % range {mid - half:.0%} to {mid + half:.0%}), "
               f"died in {s_['death']:.0%}, killed {s_['kills']} of {s_['monsters']} monsters.")
        p.head("Limits")
        p.para("No model finished a full gauntlet (tier 4) map. Training variations were fine-tuned for only about "
               "10 to 12 minutes, so their lower scores do not show that the ideas are worse over a long run. The "
               "maps share one generator with training, so unfamiliar community maps may be harder.")
        pdf.savefig(p.fig)
        plt.close(p.fig)
    print(out)


if __name__ == "__main__":
    main()
