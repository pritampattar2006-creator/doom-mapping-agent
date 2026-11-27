"""Play the game yourself with the free Freedoom 2 maps: python training/play.py --map 1 --fullscreen"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import vizdoom as vd


ROOT = Path(__file__).resolve().parents[1]
SIZES = ("1920x1080", "1600x900", "1280x720", "1024x768")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--map", type=int, default=1, choices=range(1, 33), metavar="1-32")
    ap.add_argument("--skill", type=int, default=2, choices=range(1, 6))
    ap.add_argument("--size", default="1280x720", choices=SIZES)
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--mute", action="store_true")
    ap.add_argument("--check", action="store_true", help="start hidden, run briefly and quit (self-test)")
    o = ap.parse_args()
    g = vd.DoomGame()
    g.set_doom_game_path(os.path.join(os.path.dirname(vd.__file__), "freedoom2.wad"))
    saves = ROOT / ".devforge" / "game"
    saves.mkdir(parents=True, exist_ok=True)
    g.set_doom_config_path(str(saves / "game.ini"))  # settings stay inside the project
    g.set_doom_skill(o.skill)
    g.set_screen_resolution(getattr(vd.ScreenResolution, "RES_" + o.size.upper()))
    g.set_window_visible(not o.check)
    g.set_sound_enabled(not o.mute and not o.check)
    for effect in (g.set_render_hud, g.set_render_crosshair, g.set_render_weapon, g.set_render_decals,
                   g.set_render_particles, g.set_render_messages, g.set_render_corpses,
                   g.set_render_effects_sprites, g.set_render_screen_flashes):
        effect(True)
    g.set_mode(vd.Mode.ASYNC_PLAYER if o.check else vd.Mode.ASYNC_SPECTATOR)
    g.set_available_buttons([vd.Button.MOVE_FORWARD, vd.Button.MOVE_BACKWARD, vd.Button.MOVE_LEFT,
                             vd.Button.MOVE_RIGHT, vd.Button.TURN_LEFT, vd.Button.TURN_RIGHT, vd.Button.ATTACK,
                             vd.Button.USE, vd.Button.SPEED, vd.Button.SELECT_NEXT_WEAPON,
                             vd.Button.TURN_LEFT_RIGHT_DELTA])
    keys = ("+bind w +forward +bind s +back +bind a +moveleft +bind d +moveright +bind leftarrow +left "
            "+bind rightarrow +right +bind uparrow +forward +bind downarrow +back +bind mouse1 +attack "
            "+bind ctrl +attack +bind space +use +bind e +use +bind shift +speed +bind q weapnext "
            "+bind mwheelup weapprev +bind mwheeldown weapnext +bind tab togglemap "
            + " ".join(f'+bind {n} "slot {n}"' for n in range(1, 8)))
    g.add_game_args(f"+fullscreen {int(o.fullscreen)} +freelook 0 " + keys)
    g.set_doom_map(f"MAP{o.map:02d}")
    g.init()
    number = o.map
    try:
        if o.check:
            g.new_episode()
            g.advance_action(4)
            print("ok", g.get_state().screen_buffer.shape)
            return
        while g.is_running():
            g.set_doom_map(f"MAP{number:02d}")
            g.new_episode()
            while not g.is_episode_finished():
                g.advance_action()
            if not g.is_player_dead():  # level completed: continue with the next one
                number = number % 32 + 1
    except (KeyboardInterrupt, vd.ViZDoomUnexpectedExitException):  # window closed
        pass
    finally:
        g.close()


if __name__ == "__main__":
    main()
