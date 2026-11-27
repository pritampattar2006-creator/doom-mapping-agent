"""Laser-light exploration: find the openings that still lead somewhere.

The 64 rays work like laser light in a dark room. SpatialMemory already records every spot the light
has crossed (free) and every surface it hit (wall, door). An *opening* is lit floor that touches
space the light has never reached: there is more path beyond it. Closed doors are not counted yet.

Not used by the agent or by training yet. Demo on a generated level (no PyTorch needed):

    python training/frontier.py --stage 2 --seed 3
"""

from __future__ import annotations

import math
import sys
from collections import deque
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "submission"), str(ROOT / "training"), str(ROOT / "env")]

from spatial_memory import C_DOOR, C_FREE, C_LOCK, C_VISIT, C_WALL, FINE, G_FINE  # noqa: E402

MIN_CELLS = 3  # smaller groups are mostly gaps between far-apart rays
NEIGHBOURS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def frontier_mask(fine: np.ndarray) -> np.ndarray:
    """Lit, unblocked cells that touch a cell no ray has ever reached."""
    blocked = (fine[C_WALL] > 0) | (fine[C_DOOR] > 0) | (fine[C_LOCK] > 0)
    lit = (fine[C_FREE] > 0) | (fine[C_VISIT] > 0)
    dark = ~(lit | blocked)
    touches_dark = np.zeros_like(dark)
    for step in NEIGHBOURS:
        touches_dark |= np.roll(dark, step, axis=(0, 1))
    return lit & ~blocked & touches_dark


def openings(memory) -> list[dict]:
    """Groups of frontier cells, best first. score = size / (1 + distance in cells)."""
    todo = {(int(i), int(j)) for i, j in zip(*np.nonzero(frontier_mask(memory.fine)))}
    me_i, me_j = math.floor(memory.x / FINE), math.floor(memory.y / FINE)
    found = []
    while todo:
        first = todo.pop()
        group, queue = [first], deque([first])
        while queue:
            i, j = queue.popleft()
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    n = ((i + di) % G_FINE, (j + dj) % G_FINE)
                    if n in todo:
                        todo.remove(n)
                        group.append(n)
                        queue.append(n)
        if len(group) < MIN_CELLS:
            continue
        # offsets from the agent on the wrapped grid
        off = np.array([((i - me_i + G_FINE // 2) % G_FINE - G_FINE // 2,
                         (j - me_j + G_FINE // 2) % G_FINE - G_FINE // 2) for i, j in group], float)
        centre = off.mean(0)
        di, dj = off[np.argmin(((off - centre) ** 2).sum(1))]  # a real cell near the middle
        x, y = (me_i + di + 0.5) * FINE, (me_j + dj + 0.5) * FINE
        dist = math.hypot(x - memory.x, y - memory.y)
        bearing = math.degrees(math.atan2(y - memory.y, x - memory.x) - memory.th)
        found.append(dict(x=x, y=y, size=len(group), distance=dist, bearing=(bearing + 180) % 360 - 180,
                          score=len(group) / (1.0 + dist / FINE)))
    return sorted(found, key=lambda o: -o["score"])


def demo(stage: int, seed: int, steps: int) -> None:
    """The scripted teacher walks a level; openings are read from the agent's own memory only."""
    import os
    import random

    import cv2
    from doom_env import make_env
    from mapgen import spec_for_stage, write_level
    from spatial_memory import SpatialMemory
    from teacher import Teacher
    from vec_env import _hires_timer

    out = ROOT / ".devforge" / "results" / "frontier"
    out.mkdir(parents=True, exist_ok=True)
    os.chdir(ROOT)
    _hires_timer()
    rng = random.Random(seed)
    spec = spec_for_stage(stage, rng)
    while spec.tags[0] != "explore":
        spec = spec_for_stage(stage, rng)
    wad = str(out / f"level_{seed}.wad")
    layout = write_level(wad, spec, seed)
    env = make_env(wad, episode_ticks=4200, render_buffers=False)
    obs, _ = env.reset(seed=seed)
    teacher, memory = Teacher(layout, seed=seed), SpatialMemory()
    start = env.privileged_state()
    th0 = math.radians(start["angle"])
    memory.update(obs, None)
    floor = [(r, c) for r in range(layout.h) for c in range(layout.w) if layout.g[r][c] != "#"]

    def real_cell(x, y):  # agent frame -> level cell, only for checking the answer
        wx = start["x"] + math.cos(th0) * x - math.sin(th0) * y
        wy = start["y"] + math.sin(th0) * x + math.cos(th0) * y
        return teacher.cell_of(wx, wy)

    panels, done = [], False
    for step in range(1, steps + 1):
        action = teacher.act(obs, env.privileged_state())
        obs, _, term, trunc, _ = env.step(action)
        done = term or trunc
        memory.update(obs, action)
        if step % (steps // 3) == 0 or done:
            found = openings(memory)
            unseen = [c for c in floor if not teacher.seen[c]]
            right = sum(any(max(abs(r - u), abs(c - v)) <= 2 for u, v in unseen)
                        for r, c in (real_cell(o["x"], o["y"]) for o in found))
            print(f"step {step:4d}: {len(found)} openings, {right} lead to floor not seen yet; "
                  f"level explored {1 - len(unseen) / len(floor):.0%}")
            for o in found[:3]:
                print(f"    {o['distance']:5.0f} units away, {o['bearing']:+4.0f} deg, {o['size']} cells wide")
            panels.append(picture(cv2, memory, found, step))
        if done:
            break
    env.close()
    cv2.imwrite(str(out / f"openings_{seed}.png"), np.concatenate(panels, 1))
    print(f"picture: {out / f'openings_{seed}.png'}")


def picture(cv2, memory, found, step, half=32, size=420):
    """North-up view of the memory: grey lit, white wall, green door, yellow openings."""
    me_i, me_j = math.floor(memory.x / FINE), math.floor(memory.y / FINE)
    # recentre on the agent so the wrapped grid draws as one piece
    view = np.roll(memory.fine, (G_FINE // 2 - me_i, G_FINE // 2 - me_j), axis=(1, 2))
    lo, hi = G_FINE // 2 - half, G_FINE // 2 + half
    img = np.zeros((G_FINE, G_FINE, 3), np.uint8)
    img[view[C_FREE] > 0] = (75, 75, 75)
    img[view[C_VISIT] > 0] = (150, 90, 40)
    img[frontier_mask(view)] = (0, 215, 255)
    img[view[C_WALL] > 0] = (235, 235, 235)
    img[view[C_DOOR] > 0] = (60, 200, 60)
    img[view[C_LOCK] > 0] = (60, 60, 230)
    img = np.flipud(img[lo:hi, lo:hi].transpose(1, 0, 2))
    scale = size / (2 * half)
    img = cv2.resize(np.ascontiguousarray(img), (size, size), interpolation=cv2.INTER_NEAREST)

    def px(x, y):
        return int((x / FINE - me_i + half) * scale), int(size - (y / FINE - me_j + half) * scale)

    for n, o in enumerate(found[:3], 1):
        cv2.circle(img, px(o["x"], o["y"]), 11, (0, 0, 255), 2)
        cv2.putText(img, str(n), px(o["x"] + 70, o["y"]), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
    cv2.circle(img, px(memory.x, memory.y), 6, (255, 0, 255), -1)
    cv2.putText(img, f"step {step}", (8, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
    cv2.rectangle(img, (0, 0), (size - 1, size - 1), (120, 120, 120), 1)
    return img


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", type=int, default=2)
    ap.add_argument("--seed", type=int, default=3)
    ap.add_argument("--steps", type=int, default=240)
    a = ap.parse_args()
    demo(a.stage, a.seed, a.steps)
