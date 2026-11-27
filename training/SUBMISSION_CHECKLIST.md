# Track 1 checklist and how to run

## Run it (Windows)

| What | How |
| --- | --- |
| Game menu (play, watch the AI, results, continue training) | double-click `GAME.bat` |
| Train | `source ./env.sh` then `.venv/Scripts/python.exe training/run.py --resume --hours 2 --workers 14 --envs-per-worker 3` |
| Test on unseen maps | `.venv/Scripts/python.exe training/evaluate.py` |
| Results page (this computer only) | `.venv/Scripts/python.exe training/dashboard.py`, then http://127.0.0.1:8800 |
| 2-page brief | `.venv/Scripts/python.exe training/brief.py` writes `docs/PROJECT_BRIEF.pdf` |
| Official validator | `source ./env.sh` (sets UTF-8 output) then `.venv/Scripts/python.exe validate.py` |
| Delete everything installed and trained | double-click `WIPE_ALL.bat` |

Use `training/run.py` on Windows: game workers then start without loading PyTorch.

## Safety

Training only reads the GPU temperature. It pauses above 80 C, uses at most 70 % of GPU memory, and changes no
driver, clock, voltage, fan or power setting.

## Track requirements

| Requirement | Where |
| --- | --- |
| Sensory and state representation | `submission/spatial_memory.py` |
| Custom architecture and spatial memory, variable number of enemies | `submission/model.py`, `submission/spatial_memory.py` |
| Reinforcement learning, reward shaping, exploration | `training/train.py` (PPO, RND), `training/rewards.py` |
| Training maps | `training/mapgen.py` (procedural), template maps, Freedoom 2 |
| Stateful `DoomAgent` | `submission/agent.py` |
| Weights through Git LFS, repository under 1 GB | `submission/weights/doomnet.pt` |
| No extra evaluation packages | `submission/requirements.txt` is empty; game-viewer packages are for training only |
| 2-page project brief | `docs/PROJECT_BRIEF.pdf` |
| Training code in the repository | `training/` |

The `Dockerfile` in the repository comes from the starter template and is not part of the submission.

## Rule notes

Actions are sampled from the trained network. The spatial memory is hand-written preprocessing: it integrates the
agent's own motion and paints what the rays see. It contains no path planning and never chooses a button.

## References (ideas only; the code here was written for this project)

- Schulman et al., *Proximal Policy Optimization Algorithms*, 2017
- Schulman et al., *High-Dimensional Continuous Control Using Generalized Advantage Estimation*, 2016
- Burda et al., *Exploration by Random Network Distillation*, 2019
- Zaheer et al., *Deep Sets*, 2017, and Lee et al., *Set Transformer*, 2019 (handling a variable set of entities)
- ViZDoom (https://github.com/Farama-Foundation/ViZDoom) and Freedoom (https://freedoom.github.io)
