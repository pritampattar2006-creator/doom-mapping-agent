# StrawHats DOOM agent: architecture

Application folder: `latest/` (clone of the team repository, commit eb96a9c). Start it with `START.bat`.

## 1. Decision loop (runs at evaluation, 1 CPU thread)

```text
 DOOM engine (official wrapper, every 4 tics)
        |  rays 64 | visible entities | vitals | colour frame
        v
 SpatialMemory  (submission/spatial_memory.py, fixed preprocessing, cleared by reset())
   heading from own turns, position from velocity, wall-contact correction
   paints a 2-scale wrap-around map; remembers doors, locked doors, keycards, visits
        |
        v
 +------------+--------------+------------+-----------+-------------+
 | rays 9x64  | entities     | map        | state     | colour      |
 | circular   | set encoder  | 16x21x21   | 49 values | 3x30x40     |
 | 1-D CNN    | 4 attention  | CNN        | MLP       | CNN         |
 |   192      | queries 128  |   192      |   128     |   64        |
 +------------+--------------+------------+-----------+-------------+
        |  concatenate (704) -> fuse layer (256)
        v
   GRU memory (256) ---- concatenated with the fused features (512)
        v
   six action heads: move, strafe, turn, attack, use, weapon
        |  sampled at temperature 0.35
        v
   9 buttons
```

## 2. Training (never runs at evaluation)

```text
 mapgen.py     random levels: combat, exploration, keycards and locks, gauntlet
     |
 sampler.py    parallel game workers, each with its own copy of the policy
     |  vec_env.py + rewards.py (reward from ground truth)
     v
 distill.py    stage 1: imitate teacher.py (scripted, sees ground-truth pose)
 train.py      stage 2: recurrent PPO + curiosity bonus, fading imitation
     |
 evaluate.py   scores weights on held-out levels
     v
 submission/weights/doomnet.pt
```

## 3. Folders

| Path (inside `latest/`) | Role |
| --- | --- |
| `submission/` | What is scored: agent, network, memory, weights |
| `training/` | Training, teacher, maps, benchmark, viewer |
| `env/`, `validate.py` | Official wrapper and checker (not changed by us) |
| `docs/` | Contract, rules, project brief |

## 4. Measured results (160 generated maps, 40 per tier, one game each)

| Model | Score | Exits | Deaths | Kills | Exits by tier 1 / 2 / 3 / 4 (of 40) |
| --- | --- | --- | --- | --- | --- |
| Repository model (eb96a9c) | 221 | 81 | 32 | 523 | 28, 22, 27, 4 |
| **Installed (extra gauntlet-focused round)** | **229** | 79 | 29 | 562 | 25, 24, 25, 5 |

The differences are small enough to be chance. The score is our estimate of the hidden scorer.

## 5. Local training modules (`training/modules/`)

| File | Job |
| --- | --- |
| `guard.py` | GPU temperature and memory limits, stop file, keeps the computer awake |
| `focus.py` | Extra gauntlet maps in training |
| `benchmark.py` | The 160-game comparison above |
| `run_all.py` | Train, benchmark, install only if better |
| `brief.py` | Rebuilds `docs/PROJECT_BRIEF.pdf` |
| `practice.py` | Easy-to-hard gauntlet ladder, replay of failed levels, standing-still penalty |
| `two_phase.py` | Imitation phase, then reinforcement phase, keeping only improvements |
