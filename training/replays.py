"""Score the current weights on maps never seen in training and record gameplay.

    python training/replays.py

Compares the trained agent with a random agent. Writes .devforge/results/eval.json and GIF replays.
The numbers are local proxies (exit rate, kills, areas visited), not the organisers' hidden score.
"""

from __future__ import annotations

import json
import os
import random
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "submission"), str(ROOT / "training")]
OUT = ROOT / ".devforge" / "results"

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from agent import DoomAgent  # noqa: E402
from mapgen import spec_for_stage, write_level  # noqa: E402
from rewards import RewardShaper  # noqa: E402
from doom_env import make_env  # noqa: E402
from vec_env import _hires_timer  # noqa: E402


def _make_env(*args, attempts: int = 5, **kwargs):
    """make_env with retries (a full-screen program can briefly block new game screens)."""
    for k in range(attempts):
        try:
            return make_env(*args, **kwargs)
        except Exception:
            if k == attempts - 1:
                raise
            time.sleep(2.0)
from watch import memory_view  # noqa: E402

CATEGORIES = ("combat", "explore", "keys", "gauntlet")
LEVELS_PER_CATEGORY = 5
STAGE = 1


def unseen_maps(folder: Path):
    """Generated levels from seeds far outside the training range, plus campaign maps."""
    import vizdoom as vd

    folder.mkdir(parents=True, exist_ok=True)
    maps = []
    for c, cat in enumerate(CATEGORIES):
        rng = random.Random(987_000 + c)
        found, tries = 0, 0
        while found < LEVELS_PER_CATEGORY and tries < 3000:
            tries += 1
            spec = spec_for_stage(STAGE if cat != "gauntlet" else 2, rng)
            if cat not in spec.tags:
                continue
            seed = 2_000_000_000 + c * 100_000 + tries
            path = folder / f"{cat}_{found}.wad"
            try:
                write_level(path, spec, seed)
            except Exception:
                continue
            maps.append((cat, str(path), "MAP01", 2100))
            found += 1
    iwad = os.path.join(os.path.dirname(vd.__file__), "freedoom2.wad")
    maps += [("campaign", iwad, f"MAP{i:02d}", 2100) for i in (1, 2, 3)]
    return maps


def frame(obs, agent, text):
    game = cv2.resize(obs["rgb"], (480, 360), interpolation=cv2.INTER_NEAREST)
    mem = cv2.cvtColor(memory_view(agent.memory, 360), cv2.COLOR_BGR2RGB)
    img = np.concatenate([game, mem], 1)
    img = np.concatenate([np.zeros((26, img.shape[1], 3), np.uint8), img], 0)
    cv2.putText(img, text, (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
    return Image.fromarray(img).convert("P", palette=Image.ADAPTIVE, colors=128)


def run_episode(env, agent, rng, record=None):
    obs, _ = env.reset(seed=0)
    if agent is not None:
        agent.reset()
    shaper = RewardShaper()
    shaper.reset(env.privileged_state())
    frames, times, step, done = [], [], 0, False
    while not done:
        if agent is None:
            action = rng.integers(0, 2, 9).astype(np.int8)
        else:
            t = time.perf_counter()
            action = agent.act(obs)
            times.append((time.perf_counter() - t) * 1000)
        if record is not None and step % 2 == 0:
            ps = env.privileged_state()
            record.append(frame(obs, agent, f"left: game view   right: agent's memory map    step {step}  "
                                            f"health {ps['health']:.0f}  kills {ps['kills']}"))
        obs, _, term, trunc, _ = env.step(action)
        shaper(env.privileged_state(), action)
        done = term or trunc
        step += 1
    ps = env.privileged_state()
    s = shaper.stats
    return dict(exit=int(ps["exit_reached"]), died=int(ps["dead"]), kills=int(ps["kills"]), areas=s["cells"],
                keys=s["keys"], doors=s["doors"] + s["unlocks"], steps=step,
                ms=float(np.mean(times)) if times else 0.0)


def main():
    _hires_timer()
    OUT.mkdir(parents=True, exist_ok=True)
    maps = unseen_maps(OUT / "maps")
    probe = _make_env(maps[0][1], "MAP01", attempts=150)
    agent = DoomAgent(probe.observation_space, probe.action_space, "cpu")
    probe.close()
    rows, replays = [], {}
    for cat, wad, name, ticks in maps:
        row = {"category": cat, "map": f"{Path(wad).stem}:{name}", "wad": wad}
        env = _make_env(wad, name, episode_ticks=ticks, render_buffers=False, attempts=150)
        row["trained"] = run_episode(env, agent, None)
        row["random"] = run_episode(env, None, np.random.default_rng(0))
        env.close()
        rows.append(row)
        print(cat, row["map"], "trained", row["trained"], flush=True)

    # replay the best map of each category with the screen on
    for cat in (*CATEGORIES, "campaign"):
        group = [r for r in rows if r["category"] == cat]
        if not group:
            continue
        best = max(group, key=lambda r: (r["trained"]["exit"], r["trained"]["kills"], r["trained"]["areas"]))
        wad, name = best["wad"], best["map"].split(":")[1]
        env = _make_env(wad, name, episode_ticks=2100, render_buffers=True, attempts=150)
        frames: list = []
        result = run_episode(env, agent, None, record=frames)
        env.close()
        file = f"replay_{cat}.gif"
        frames[0].save(OUT / file, save_all=True, append_images=frames[1:], duration=150, loop=0, optimize=True)
        replays[cat] = {"file": file} | result

    def summary(who, cat=None):
        g = [r[who] for r in rows if cat is None or r["category"] == cat]
        return {k: round(float(np.mean([x[k] for x in g])), 3) for k in g[0]} | {"maps": len(g)}

    cats = [c for c in (*CATEGORIES, "campaign") if any(r["category"] == c for r in rows)]
    data = {"created": time.strftime("%Y-%m-%d %H:%M"), "steps": int(getattr(agent, "train_steps", 0)),
            "categories": {c: {"trained": summary("trained", c), "random": summary("random", c)} for c in cats},
            "overall": {"trained": summary("trained"), "random": summary("random")},
            "replays": replays, "maps": [{k: v for k, v in r.items() if k != "wad"} for r in rows]}
    try:
        import torch

        data["steps"] = int(torch.load(ROOT / "submission" / "weights" / "doomnet.pt", weights_only=True)["step"])
    except Exception:
        pass
    (OUT / "eval.json").write_text(json.dumps(data, indent=1))
    print(json.dumps(data["overall"], indent=1))


if __name__ == "__main__":
    main()
