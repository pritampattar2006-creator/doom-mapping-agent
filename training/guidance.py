"""Training only: potential-based guidance toward the next goal, F = gamma * phi(s') - phi(s).

phi(s) = -k * path length (in grid cells) to the exit, or to a reachable keycard while the exit is locked.
phi = 0 when the episode ends. This form does not change which behaviour is optimal (Ng et al., 1999).
The agent never sees the layout or this distance.
"""
import math
from collections import deque

LOCKS = {"B": (0, 3), "Y": (1, 4), "R": (2, 5)}  # door letter -> indices in the six key flags
KEY_THINGS = {5: "B", 6: "Y", 13: "R"}


class Guide:
    def __init__(self, layout, gamma=0.995, k=0.02):
        self.L, self.gamma, self.k = layout, gamma, k
        self.cache, self.prev = {}, None

    def _distances(self, held):
        L = self.L
        open_ = lambda r, c: L.g[r][c] != "#" and (L.g[r][c] not in LOCKS or L.g[r][c] in held)
        cells = [(r, c) for r in range(L.h) for c in range(L.w)]
        exits = [x for x in cells if L.g[x[0]][x[1]] == "E"]
        keys = [(r, c) for t, r, c, _ in L.things if t in KEY_THINGS and KEY_THINGS[t] not in held]

        def flood(goals):
            d = {g: 0 for g in goals}
            q = deque(goals)
            while q:
                r, c = q.popleft()
                for n in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                    if n not in d and 0 <= n[0] < L.h and 0 <= n[1] < L.w and open_(*n):
                        d[n] = d[(r, c)] + 1
                        q.append(n)
            return d

        to_exit = flood([e for e in exits if open_(*e)])
        return to_exit, flood(keys) if keys else {}

    def phi(self, ps):
        held = frozenset(col for col, (a, b) in LOCKS.items() if ps["keys"][a] > 0 or ps["keys"][b] > 0)
        if held not in self.cache:
            self.cache[held] = self._distances(held)
        to_exit, to_key = self.cache[held]
        cell = (int(math.floor(-ps["y"] / 64)), int(math.floor(ps["x"] / 64)))
        d = to_exit.get(cell)
        if d is None:  # exit locked from here: head for a key, which counts as further than any exit path
            d = to_key[cell] + 40 if cell in to_key else 80
        return -self.k * d

    def __call__(self, ps, done):
        now = 0.0 if done else self.phi(ps)
        r = 0.0 if self.prev is None else self.gamma * now - self.prev
        self.prev = now
        return r
