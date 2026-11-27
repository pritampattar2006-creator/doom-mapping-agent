"""One command to continue training:  python training/pipeline.py --hours 2

Runs reinforcement learning (training/train.py) from the last checkpoint, or from the submitted weights,
then compares the new weights with the submitted ones on the same unseen levels and installs them only
if they score higher. Create .devforge/STOP to finish early.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "training"), str(ROOT / "submission")]
RL = ROOT / "training" / "checkpoints" / "rl"
BEST = ROOT / "submission" / "weights" / "doomnet.pt"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=float, default=2.0)
    ap.add_argument("--workers", type=int, default=12)
    a = ap.parse_args()
    RL.mkdir(parents=True, exist_ok=True)
    resume = ["--resume"] if (RL / "latest.pt").exists() else ["--init", str(BEST)]
    code = subprocess.call([sys.executable, "-u", "training/train.py", *resume, "--ckdir", str(RL),
                            "--hours", str(a.hours), "--workers", str(a.workers), "--envs-per-worker", "3",
                            "--stage", "3", "--lr", "1.5e-4", "--ent", "0.006", "--bc-coef", "0.2",
                            "--bc-decay", "5000000", "--critic-warmup", "10", "--stage-steps", "100000000"], cwd=ROOT)
    new = RL / "doomnet.pt"
    if code != 0 or not new.exists():
        raise SystemExit("training did not finish; the submitted weights are unchanged")

    import evaluate as E

    levels = E.level_list(8, 0)
    scores = {name: E.summarize(name, E.evaluate("agent", str(path), levels, [0, 1], 8))
              for name, path in (("submitted", BEST), ("newly trained", new))}
    if scores["newly trained"] > scores["submitted"]:
        shutil.copy2(BEST, RL / "previous_submission.pt")
        shutil.copy2(new, BEST)
        print("The new weights score higher and are now the submitted model.")
    else:
        print("The submitted model is still better; it was not changed.")


if __name__ == "__main__":
    main()
