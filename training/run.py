"""Training launcher: python training/run.py [train|distill] [options]

Windows starts each game worker by re-importing the launched script. This one imports nothing heavy,
so the workers never load PyTorch and start many times faster.
"""

import importlib
import sys
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    phase = sys.argv.pop(1) if len(sys.argv) > 1 and sys.argv[1] in ("train", "distill") else "train"
    importlib.import_module(phase).main()
