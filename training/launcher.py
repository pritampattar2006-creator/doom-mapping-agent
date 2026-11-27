"""Game menu: play, watch the trained agent, open the results page, or continue training."""

from __future__ import annotations

import subprocess
import sys
import tkinter as tk
import webbrowser
from pathlib import Path
from tkinter import messagebox, ttk

import dashboard  # standard library only; provides the training status and benchmark history

ROOT = Path(__file__).resolve().parents[1]
PY = str(Path(sys.executable).with_name("python.exe"))
BG, CARD, INK, MUTED, RED, DARK = "#0f0f10", "#1b1b1d", "#f4f2ee", "#a9a69f", "#d03b2f", "#2a2a2d"
SKILLS = ["1  Very easy", "2  Easy", "3  Normal", "4  Hard", "5  Nightmare"]
NEW_CONSOLE = getattr(subprocess, "CREATE_NEW_CONSOLE", 0)
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class Menu(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("StrawHats DOOM")
        self.configure(bg=BG, padx=36, pady=24)
        self.resizable(False, False)
        self.server = None
        style = ttk.Style(self)
        style.theme_use("clam")
        style.configure("TCombobox", fieldbackground=DARK, background=DARK, foreground=INK, arrowcolor=INK,
                        bordercolor=DARK, padding=6)
        style.map("TCombobox", fieldbackground=[("readonly", DARK)], foreground=[("readonly", INK)])

        self.label("STRAWHATS", 34, RED, bold=True).pack()
        self.label("DOOM  ·  play it yourself or watch the AI", 12, MUTED).pack(pady=(0, 18))

        card = tk.Frame(self, bg=CARD, padx=18, pady=14)
        card.pack(fill="x")
        self.map = self.choice(card, "Level", [f"Level {i}" for i in range(1, 33)], 0, 0)
        self.skill = self.choice(card, "Difficulty", SKILLS, 1, 1)
        self.size = self.choice(card, "Picture size", ["1920x1080", "1600x900", "1280x720", "1024x768"], 0, 2)
        self.full = tk.BooleanVar(value=True)
        self.sound = tk.BooleanVar(value=True)
        for col, (text, var) in enumerate((("Full screen", self.full), ("Sound", self.sound))):
            tk.Checkbutton(card, text=text, variable=var, bg=CARD, fg=INK, selectcolor=DARK, activebackground=CARD,
                           activeforeground=INK, font=("Segoe UI", 11)).grid(row=3, column=col, sticky="w", pady=(8, 0))

        self.button("▶   PLAY GAME", self.play, RED, 16).pack(fill="x", pady=(16, 6))
        self.button("Vault Breach arena: 12 maps, bots, survival", self.arena).pack(fill="x", pady=3)
        self.button("Watch the AI play", self.watch).pack(fill="x", pady=3)
        self.button("Training results and replays", self.results).pack(fill="x", pady=3)
        self.button("Continue training the AI (2 hours)", self.train).pack(fill="x", pady=3)
        self.button("Random maps: make, watch or play", self.random_window).pack(fill="x", pady=3)
        self.maker = None

        self.label("W A S D move  ·  arrows or mouse turn  ·  click or Ctrl fire\n"
                   "Space or E open doors  ·  1-7 or wheel change weapon\n"
                   "Shift run  ·  Tab map  ·  Esc game menu", 10, MUTED).pack(pady=(16, 0))
        self.state_line = self.label("", 10, INK)
        self.state_line.pack(pady=(10, 0))
        self.refresh()
        self.protocol("WM_DELETE_WINDOW", self.quit_all)

    def label(self, text, size, colour, bold=False):
        return tk.Label(self, text=text, bg=BG, fg=colour, justify="center",
                        font=("Segoe UI", size, "bold" if bold else "normal"))

    def choice(self, parent, text, values, default, row):
        tk.Label(parent, text=text, bg=CARD, fg=MUTED, font=("Segoe UI", 11)).grid(row=row, column=0, sticky="w", pady=4)
        box = ttk.Combobox(parent, values=values, state="readonly", width=20, font=("Segoe UI", 11))
        box.current(default)
        box.grid(row=row, column=1, sticky="e", padx=(24, 0), pady=4)
        return box

    def button(self, text, command, colour=DARK, size=12, parent=None):
        b = tk.Button(parent or self, text=text, command=command, bg=colour, fg=INK, activebackground="#e5594d",
                      activeforeground=INK, relief="flat", cursor="hand2", pady=9, font=("Segoe UI", size, "bold"))
        light = "#e5594d" if colour == RED else "#3b3b40"
        b.bind("<Enter>", lambda _: b.config(bg=light))
        b.bind("<Leave>", lambda _: b.config(bg=colour))
        return b

    def start(self, *args, flags=NO_WINDOW):
        return subprocess.Popen([PY, *args], cwd=ROOT, creationflags=flags)

    def play(self):
        args = ["training/play_game.py", "--map", str(self.map.current() + 1), "--skill", str(self.skill.current() + 1),
                "--size", self.size.get()]
        args += ["--fullscreen"] if self.full.get() else []
        args += [] if self.sound.get() else ["--mute"]
        self.start(*args)

    def random_window(self):
        """Small second window for new random levels."""
        if self.maker is not None and self.maker.winfo_exists():
            self.maker.lift()
            return
        self.maker = top = tk.Toplevel(self, bg=BG, padx=24, pady=18)
        top.title("Random maps")
        top.resizable(False, False)
        card = tk.Frame(top, bg=CARD, padx=18, pady=12)
        card.pack(fill="x")
        self.kind = self.choice(card, "Map type", ["Any", "Combat", "Explore", "Keys", "Gauntlet"], 0, 0)
        self.hard = self.choice(card, "Map difficulty", ["1", "2", "3", "4", "5"], 1, 1)
        tk.Label(card, text="Map number (empty = new)", bg=CARD, fg=MUTED,
                 font=("Segoe UI", 11)).grid(row=2, column=0, sticky="w", pady=4)
        self.seed = tk.Entry(card, width=22, bg=DARK, fg=INK, insertbackground=INK, relief="flat",
                             font=("Segoe UI", 11))
        self.seed.grid(row=2, column=1, sticky="e", padx=(24, 0), pady=4, ipady=4)
        for text, action in (("Watch the AI", "watch"), ("Play it yourself", "play"), ("Show the map picture", "map"),
                             ("Test the AI on many new maps (report)", "test")):
            self.button(text, lambda a=action: self.random_map(a), parent=top).pack(fill="x", pady=3)

    def random_map(self, action):
        number = self.seed.get().strip()
        if number and not number.isdigit():
            messagebox.showinfo("Map number", "Use digits only, or leave the box empty for a new map.")
            return
        args = ["training/random_map.py", "--action", action, "--type", self.kind.get().lower(),
                "--level", self.hard.get(), "--skill", str(self.skill.current() + 1), "--size", self.size.get()]
        args += ["--seed", number] if number else []
        args += ["--fullscreen"] if self.full.get() else []
        args += ["--open"] if action == "test" else []
        # a console window shows what was made, and any error, until the map is closed
        subprocess.Popen(["cmd", "/c", PY, *args, "||", "pause"], cwd=ROOT, creationflags=NEW_CONSOLE)

    def arena(self):
        webbrowser.open((ROOT / "arena_game" / "index.html").as_uri())

    def refresh(self):
        """Status line: is training writing, and the best benchmark so far."""
        status = dashboard.status()
        text = f"Training: {status['block'] or 'running'}" if status["live"] else "Training: stopped"
        bench = dashboard.load_json(dashboard.RESULTS / "benchmarks.json", [])
        if bench:
            text += f"  ·  best benchmark score {max(b['score'] for b in bench):.2f}"
        self.state_line.config(text=text)
        self.after(15000, self.refresh)

    def training_running(self):
        """True if a training pipeline process exists (or if that cannot be checked)."""
        query = ("@(Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | Where-Object "
                 r"{ $_.CommandLine -match 'pipeline\.py|run\.py\W+(train|distill)' }).Count")
        try:
            out = subprocess.check_output(["powershell", "-NoProfile", "-Command", query], text=True, timeout=30,
                                          creationflags=NO_WINDOW)
            return int(out.strip()) > 0
        except (OSError, subprocess.SubprocessError, ValueError):
            return True

    def watch(self):
        if not (ROOT / "submission" / "weights" / "doomnet.pt").exists():
            messagebox.showinfo("Not ready", "The AI has no saved weights yet. Try again after training.")
            return
        self.start("training/watch.py", "--stage", "1", "--episodes", "5", flags=NEW_CONSOLE)

    def results(self):
        if self.server is None or self.server.poll() is not None:
            self.server = self.start("training/dashboard.py")  # exits quietly if the page is already running
        self.after(1200, lambda: webbrowser.open("http://127.0.0.1:8800"))

    def train(self):
        if self.training_running():
            messagebox.showinfo("Already training", "A training run is active (or could not be ruled out), so a "
                                "second one was not started.\nOpen “Training results and replays” to follow it.")
            return
        if messagebox.askyesno("Continue training", "Train for 2 more hours?\n\nKeep the laptop plugged in "
                               "and ventilated. Training pauses above 80 °C. Do not start it twice."):
            self.start("training/pipeline.py", "--hours", "2", flags=NEW_CONSOLE)

    def quit_all(self):
        if self.server is not None and self.server.poll() is None:
            self.server.terminate()
        self.destroy()


if __name__ == "__main__":
    Menu().mainloop()
