# System architecture

Three parts: the **agent** that gets scored, the **training pipeline** that produces its weights, and
the **official harness** that runs and checks it.

## 1. Overview

```mermaid
flowchart LR
    T["training/<br/>learns the network"] -->|writes| W["submission/weights/doomnet.pt"]
    W --> A["submission/<br/>DoomAgent"]
    H["env/ + validate.py<br/>official harness"] <-->|observation / 9 buttons| A
    T -.->|uses| H
    T -.->|imports memory and network| A
```

Dependencies point one way: `training/` imports from `submission/` and `env/`. `submission/` never
imports from `training/`.

## 2. Agent: one decision (every 4 game tics)

```mermaid
flowchart TD
    O["Observation<br/>rays, visible entities, vitals, picture"] --> M["SpatialMemory<br/>position, heading, occupancy map"]
    M --> E["Encoders<br/>rays, entities, map, state, picture"]
    E --> F["Join 768, reduce to 256"]
    F --> G["GRU, 256 units"]
    G --> P["Six action heads<br/>move, strafe, turn, fire, use, next weapon"]
    P --> B["9 buttons"]
    G --> S["Picture sightings<br/>exit, locked-door colour"]
    S -->|stored for later steps| M
```

| File | Job |
| --- | --- |
| `submission/agent.py` | Entry point: loads weights, `reset()` per map, `act()` per decision |
| `submission/spatial_memory.py` | Turns observations into network input; records, never chooses an action |
| `submission/model.py` | The network (`DoomNet`) |
| `submission/weights/doomnet.pt` | Trained weights (Git LFS) |

## 3. Training pipeline

```mermaid
flowchart LR
    G["mapgen.py<br/>levels"] --> V["vec_env.py<br/>environments"]
    V --> S["sampler.py<br/>parallel actors"]
    S --> D["1. distill.py<br/>copy the teacher"]
    D --> X["2. pretrain_exit.py<br/>picture reader"]
    X --> R["3. train.py<br/>reinforcement learning"]
    R --> C["evaluate.py<br/>held-out benchmark"]
```

| Layer | Files |
| --- | --- |
| Levels and environments | `mapgen.py`, `vec_env.py`, `sampler.py` |
| Learning signals | `teacher.py`, `rewards.py` |
| Learners | `distill.py`, `pretrain_exit.py`, `train.py`, `common.py` |
| Measurement | `evaluate.py`, `metrics.py`, `diag_slam.py`, `watch.py` |
| Cloud runs | `aws/` |

Commands and reward terms are in [training/README.md](../training/README.md).

## 4. Play tools (optional)

These are for people to play and watch. Neither training nor scoring uses them.

| File | Job |
| --- | --- |
| `GAME.bat` | Opens the game menu (Windows) |
| `training/launcher.py` | The menu |
| `training/play_game.py` | Play the Freedoom 2 maps yourself |
| `training/random_map.py` | Make a random level, then watch, play or test it |
| `arena_game/` | Separate browser game, independent of the agent |

## 5. Folders

| Path | Role |
| --- | --- |
| `submission/` | The scored agent |
| `training/` | Training pipeline and tools |
| `env/`, `validate.py` | Official wrapper and checker |
| `maps/`, `tests/` | Test map and tests |
| `docs/` | This page, project brief, organisers' rules |
| `Dockerfile`, `docker/` | Official evaluation image |
