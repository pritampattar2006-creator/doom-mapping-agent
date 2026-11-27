"""Make a new random level, then watch the AI on it, play it yourself, or just look at the map.

    python training/random_map.py                              # random type, watch the AI
    python training/random_map.py --type keys --level 3 --action play
    python training/random_map.py --seed 1234 --action map     # the same seed gives the same map
    python training/random_map.py --action test --games 25     # AI on 25 new maps of each type, with a report

Levels and map pictures are saved in .devforge/maps/random/.
"""

from __future__ import annotations

import argparse
import os
import random
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "training"), str(ROOT / "env")]
OUT = ROOT / ".devforge" / "maps" / "random"
REPORT = ROOT / ".devforge" / "results" / "random_test"
TYPES = ("combat", "explore", "keys", "gauntlet")
SIZES = ("1920x1080", "1600x900", "1280x720", "1024x768")
# map picture colours (blue, green, red)
CELLS = {"#": (40, 40, 40), ".": (170, 170, 170), "D": (60, 170, 60), "B": (220, 110, 40), "Y": (40, 210, 235),
         "R": (50, 50, 220), "E": (200, 60, 200)}
KEY_THINGS = {5: "B", 6: "Y", 13: "R"}


def build(kind: str, level: int, seed: int):
    """Write one level. Returns (wad path, layout, spec). The same arguments give the same level."""
    from mapgen import MONSTERS, spec_for_stage, write_level

    rng = random.Random(seed)
    if kind == "any":
        kind = rng.choice(TYPES)
    stage = level - 1
    spec = None
    for tries in range(4000):  # some types only appear from a higher stage on
        candidate = spec_for_stage(min(stage + tries // 1000, 4), rng)
        if candidate.tags[0] == kind and candidate.exit:
            spec = candidate
            break
    if spec is None:
        raise SystemExit(f"could not make a {kind} level at difficulty {level}")
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{kind}_L{level}_{seed}.wad"
    layout = write_level(path, spec, seed)
    monsters = sum(t in {m[0] for m in MONSTERS} for t, *_ in layout.things)
    print(f"new {kind} level, difficulty {level}, seed {seed}: {layout.w}x{layout.h} cells, "
          f"{len(layout.rooms)} rooms, {monsters} monsters, {spec.locks} locked door(s)\n{path}", flush=True)
    return path, layout, spec


def picture(layout, path: Path, title: str, size: int = 720) -> Path:
    """Top-down picture of the whole level (for people; the agent never sees it)."""
    import cv2
    import numpy as np
    from mapgen import MONSTERS

    cell = max(6, size // max(layout.w, layout.h))
    img = np.zeros((layout.h * cell + 50, layout.w * cell, 3), np.uint8)
    for r in range(layout.h):
        for c in range(layout.w):
            img[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell] = CELLS.get(layout.g[r][c], CELLS["."])
    monster_ids = {m[0] for m in MONSTERS}
    for thing, r, c, _ in layout.things:
        centre = (c * cell + cell // 2, r * cell + cell // 2)
        if thing == 1:
            cv2.circle(img, centre, cell // 2, (0, 140, 255), -1)
        elif thing in KEY_THINGS:
            cv2.rectangle(img, (centre[0] - cell // 3, centre[1] - cell // 3),
                          (centre[0] + cell // 3, centre[1] + cell // 3), CELLS[KEY_THINGS[thing]], -1)
        elif thing in monster_ids:
            cv2.circle(img, centre, max(2, cell // 4), (0, 0, 160), -1)
        else:
            cv2.circle(img, centre, max(1, cell // 6), (255, 255, 255), -1)
    y = layout.h * cell + 18
    cv2.putText(img, title, (6, y), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(img, "orange start  pink exit  green door  squares keys  red dots monsters", (6, y + 22),
                cv2.FONT_HERSHEY_SIMPLEX, 0.38, (190, 190, 190), 1, cv2.LINE_AA)
    out = path.with_suffix(".png")
    cv2.imwrite(str(out), img)
    return out


def play(path: Path, skill: int, size: str, fullscreen: bool, check: bool) -> bool:
    """Open the level for a person. Returns True if the exit was reached."""
    import vizdoom as vd

    g = vd.DoomGame()
    g.set_doom_game_path(os.path.join(os.path.dirname(vd.__file__), "freedoom2.wad"))
    g.set_doom_scenario_path(str(path))
    g.set_doom_map("MAP01")
    saves = ROOT / ".devforge" / "game"
    saves.mkdir(parents=True, exist_ok=True)
    g.set_doom_config_path(str(saves / "game.ini"))
    g.set_doom_skill(skill)
    g.set_screen_resolution(getattr(vd.ScreenResolution, "RES_" + size.upper()))
    g.set_window_visible(not check)
    g.set_sound_enabled(not check)
    for effect in (g.set_render_hud, g.set_render_crosshair, g.set_render_weapon, g.set_render_decals,
                   g.set_render_particles, g.set_render_messages, g.set_render_corpses,
                   g.set_render_effects_sprites, g.set_render_screen_flashes):
        effect(True)
    g.set_mode(vd.Mode.ASYNC_PLAYER if check else vd.Mode.ASYNC_SPECTATOR)
    g.set_available_buttons([vd.Button.MOVE_FORWARD, vd.Button.MOVE_BACKWARD, vd.Button.MOVE_LEFT,
                             vd.Button.MOVE_RIGHT, vd.Button.TURN_LEFT, vd.Button.TURN_RIGHT, vd.Button.ATTACK,
                             vd.Button.USE, vd.Button.SPEED, vd.Button.SELECT_NEXT_WEAPON,
                             vd.Button.TURN_LEFT_RIGHT_DELTA])
    keys = ("+bind w +forward +bind s +back +bind a +moveleft +bind d +moveright +bind leftarrow +left "
            "+bind rightarrow +right +bind uparrow +forward +bind downarrow +back +bind mouse1 +attack "
            "+bind ctrl +attack +bind space +use +bind e +use +bind shift +speed +bind q weapnext "
            "+bind mwheelup weapprev +bind mwheeldown weapnext +bind tab togglemap "
            + " ".join(f'+bind {n} "slot {n}"' for n in range(1, 8)))
    g.add_game_args(f"+fullscreen {int(fullscreen)} +freelook 0 " + keys)
    try:
        g.init()
        g.new_episode()
        if check:
            g.advance_action(4)
            print("ok", g.get_state().screen_buffer.shape)
            return False
        while not g.is_episode_finished():
            g.advance_action()
        return not g.is_player_dead()
    except (KeyboardInterrupt, vd.ViZDoomUnexpectedExitException):
        if check:
            raise
        return False  # window closed
    finally:
        g.close()


def one_game(job):
    """Run the submitted agent on one new level, without a window. Used by the test action."""
    kind, level, seed, record = job
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    os.chdir(ROOT)
    sys.path[:0] = [str(ROOT / "submission")]
    import contextlib
    import io

    from agent import DoomAgent
    from doom_env import make_env
    from metrics import EpisodeMetrics
    from vec_env import _hires_timer

    _hires_timer()
    with contextlib.redirect_stdout(io.StringIO()):
        path, layout, spec = build(kind, level, seed)
    ticks = 4200 if kind in ("keys", "gauntlet") else 2800
    for attempt in range(5):  # the engine sometimes fails to start when many programs are running
        try:
            env = make_env(str(path), "MAP01", episode_ticks=ticks, render_buffers=True)
            break
        except Exception:
            if attempt == 4:
                return dict(type=kind, seed=seed, outcome="engine did not start")
            time.sleep(2 + attempt * 3)
    obs, info = env.reset(seed=seed)
    agent = DoomAgent(env.observation_space, env.action_space, "cpu")
    metrics = EpisodeMetrics(env, layout)
    frames, done, step, keys = [], False, 0, 0
    while not done:
        action = agent.act(obs)
        obs, _, term, trunc, info = env.step(action)
        metrics.step(action)
        done = term or trunc
        keys = max(keys, int(obs["vitals"][8:14].sum()))
        if record and step % 4 == 0:
            frames.append(frame_picture(obs, agent, f"{kind}  seed {seed}  health {max(0, obs['vitals'][0]):.0f}"))
        step += 1
    state = env.privileged_state()
    result = metrics.result(state["kills"])
    env.close()
    if frames:
        frames[0].save(REPORT / f"{kind}.gif", save_all=True, append_images=frames[1:], duration=180, loop=0)
    outcome = "exit" if info.get("exit_reached") else ("died" if state["dead"] else "time up")
    return dict(type=kind, seed=seed, outcome=outcome, kills=int(state["kills"]), monsters=result["monsters"],
                keys=keys, locks=spec.locks, weapon_changes=result["wpn_switches"], rooms=result["rooms_seen"],
                rooms_total=len(layout.rooms), seconds=round(step * 4 / 35))


def frame_picture(obs, agent, text):
    """Game view beside the agent's own memory map."""
    import cv2
    import numpy as np
    from PIL import Image
    from watch import memory_view

    game = cv2.resize(cv2.cvtColor(obs["rgb"], cv2.COLOR_RGB2BGR), (320, 240), interpolation=cv2.INTER_NEAREST)
    own = cv2.resize(memory_view(agent.memory), (240, 240), interpolation=cv2.INTER_NEAREST)
    img = np.concatenate([game, own], 1)
    img = np.concatenate([np.zeros((22, img.shape[1], 3), np.uint8), img], 0)
    cv2.putText(img, text, (6, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 255, 255), 1, cv2.LINE_AA)
    rgb = np.ascontiguousarray(img[:, :, ::-1])
    return Image.fromarray(rgb).convert("P", palette=Image.ADAPTIVE, colors=96)


def test(kinds, level: int, games: int, first_seed: int, procs: int) -> Path:
    import json
    import multiprocessing as mp

    REPORT.mkdir(parents=True, exist_ok=True)
    jobs = [(kind, level, first_seed + i, i == 0) for kind in kinds for i in range(games)]
    rows = []
    print(f"testing {len(jobs)} new maps, difficulty {level}, first seed {first_seed}", flush=True)
    with mp.get_context("spawn").Pool(procs) as pool:
        for row in pool.imap_unordered(one_game, jobs):
            rows.append(row)
            print(f"{len(rows):3d}/{len(jobs)}  {row['type']:8s} seed {row['seed']}: {row['outcome']}", flush=True)
            (REPORT / "report.json").write_text(json.dumps(dict(level=level, first_seed=first_seed, games=rows), indent=1))
    page = report_page(rows, kinds, level, first_seed)
    print(f"report: {page}", flush=True)
    return page


def report_page(rows, kinds, level, first_seed) -> Path:
    head = ("Map type", "Games", "Reached exit", "Died", "Time up", "Monsters killed", "Got a key (locked maps)",
            "Rooms visited", "Weapon changes")
    table, notes = [], []

    def share(a, b):
        return f"{a} of {b} ({100 * a / b:.0f}%)" if b else "-"

    for kind in (*kinds, *(("all",) if len(kinds) > 1 else ())):
        group = [r for r in rows if (kind == "all" or r["type"] == kind) and "kills" in r]
        if not group:
            continue
        n = len(group)
        locked = [r for r in group if r["locks"]]
        table.append((kind, n, share(sum(r["outcome"] == "exit" for r in group), n),
                      share(sum(r["outcome"] == "died" for r in group), n),
                      share(sum(r["outcome"] == "time up" for r in group), n),
                      share(sum(r["kills"] for r in group), sum(r["monsters"] for r in group)),
                      share(sum(r["keys"] > 0 for r in locked), len(locked)),
                      share(sum(r["rooms"] for r in group), sum(r["rooms_total"] for r in group)),
                      sum(r["weapon_changes"] for r in group)))
    failed = sum("kills" not in r for r in rows)
    if failed:
        notes.append(f"{failed} games did not start and are left out.")

    def cells(tag, row):
        return "".join(f"<{tag}>{v}</{tag}>" for v in row)

    videos = "".join(f"<figure><img src='{k}.gif' alt='{k} replay'><figcaption>First {k} map</figcaption></figure>"
                     for k in kinds if (REPORT / f"{k}.gif").exists())
    page = REPORT / "report.html"
    page.write_text(
        "<!doctype html><meta charset='utf-8'><title>Random map test</title><style>body{font:15px system-ui;"
        "background:#111;color:#eee;margin:24px}table{border-collapse:collapse}td,th{border:1px solid #444;"
        "padding:6px 10px;text-align:left}figure{display:inline-block;margin:12px 12px 0 0}img{max-width:100%}</style>"
        f"<h1>Bot on new random maps</h1><p>Difficulty {level}, seeds from {first_seed}, "
        f"{time.strftime('%d %b %H:%M')}. One attempt per map.</p><table><tr>{cells('th', head)}</tr>"
        + "".join(f"<tr>{cells('td', r)}</tr>" for r in table) + "</table>"
        + "".join(f"<p>{n}</p>" for n in notes) + videos, encoding="utf-8")
    print(" | ".join(head))
    for r in table:
        print(" | ".join(str(v) for v in r), flush=True)
    return page


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--type", default="any", choices=("any", *TYPES))
    ap.add_argument("--level", type=int, default=2, choices=range(1, 6), metavar="1-5")
    ap.add_argument("--seed", type=int, default=None, help="leave out for a new map every time")
    ap.add_argument("--action", default="watch", choices=("watch", "play", "map", "test"))
    ap.add_argument("--games", type=int, default=10, help="test action: maps per type")
    ap.add_argument("--procs", type=int, default=3, help="test action: games run at the same time")
    ap.add_argument("--open", action="store_true", help="test action: open the report when done")
    ap.add_argument("--skill", type=int, default=2, choices=range(1, 6))
    ap.add_argument("--size", default="1280x720", choices=SIZES)
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--check", action="store_true", help="play action: start hidden, run briefly and quit")
    o = ap.parse_args()
    seed = o.seed if o.seed is not None else random.randrange(1, 1_000_000)
    if o.action == "test":
        page = test(TYPES if o.type == "any" else (o.type,), o.level, o.games, seed, o.procs)
        if o.open and hasattr(os, "startfile"):
            os.startfile(page)
        return
    while True:
        path, layout, spec = build(o.type, o.level, seed)
        image = picture(layout, path, f"{spec.tags[0]}  difficulty {o.level}  seed {seed}")
        print(f"map picture: {image}", flush=True)
        if o.action == "map":
            if hasattr(os, "startfile"):
                os.startfile(image)
            return
        if o.action == "watch":
            raise SystemExit(subprocess.call([sys.executable, "-u", str(ROOT / "training" / "watch.py"),
                                              "--wad", str(path), "--episodes", "1",
                                              "--record", str(path.with_suffix(".mp4"))], cwd=ROOT))
        if not play(path, o.skill, o.size, o.fullscreen, o.check):
            return
        seed += 1  # level finished: on to a fresh one


if __name__ == "__main__":
    main()
