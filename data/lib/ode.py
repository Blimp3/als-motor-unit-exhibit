"""One fixed-step solver, enough for the small models here."""


def rk4(f, y, t0, dt, steps, keep=1):
    """Classic fourth-order Runge-Kutta. f(t, y) returns the slopes as a list. Returns every `keep`-th state, the first included."""
    y, out, h = list(y), [list(y)], dt / 2
    for i in range(steps):
        t = t0 + i * dt
        a = f(t, y); b = f(t + h, [u + h * v for u, v in zip(y, a)]); c = f(t + h, [u + h * v for u, v in zip(y, b)]); d = f(t + dt, [u + dt * v for u, v in zip(y, c)])
        y = [u + dt / 6 * (p + 2 * q + 2 * r + s) for u, p, q, r, s in zip(y, a, b, c, d)]
        if (i + 1) % keep == 0: out.append(y)
    return out
