"""[과제 목적] 같은 실험 CSV와 PCM WAV에서 결과 그래프를 다시 만든다."""

from collections import defaultdict
from pathlib import Path
import csv
import wave

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[1] / "results"
COLORS = ["#ac514a", "#27716a", "#2b5e8e"]
INK, PAPER, GRID = "#233e49", "#fffcf3", "#d5e0d5"
plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "font.size": 11,
    "axes.labelcolor": INK,
    "axes.edgecolor": INK,
    "axes.titlecolor": INK,
    "text.color": INK,
    "figure.facecolor": PAPER,
    "axes.facecolor": PAPER,
    "savefig.facecolor": PAPER,
})


def read_groups(name, *keys):
    groups = defaultdict(list)
    with (ROOT / name).open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            parsed = {column: value if column == "method" else float(value) for column, value in row.items()}
            key = tuple(parsed[field] for field in keys)
            groups[key[0] if len(key) == 1 else key].append(parsed)
    return groups


def values(rows, key):
    return [row[key] for row in rows]


def setup(ax, title, xlabel, ylabel):
    ax.set_title(title, fontsize=15, loc="left", fontweight="bold", pad=10)
    ax.set_xlabel(xlabel)
    ax.set_ylabel(ylabel)
    ax.grid(color=GRID, linewidth=.7)
    ax.spines[["top", "right"]].set_visible(False)
    ax.set_axisbelow(True)


def save(fig, name):
    fig.savefig(ROOT / name, dpi=170)
    plt.close(fig)


def plot_a():
    rates = read_groups("experiment_A.csv", "hz")
    fig, (traj, error) = plt.subplots(2, 1, figsize=(8.8, 6.2), layout="constrained")
    for (hz, rows), color in zip(sorted(rates.items()), COLORS):
        traj.plot(values(rows, "x"), values(rows, "y"), label=f"{int(hz)} Hz", color=color, linewidth=2)
        error.plot(values(rows, "t"), values(rows, "error"), label=f"{int(hz)} Hz", color=color, linewidth=2)
    reference = rates[max(rates)]
    traj.plot(values(reference, "theory_x"), values(reference, "theory_y"),
              color=INK, linestyle="--", label="Analytical", linewidth=1.4)
    setup(traj, "A  |  Numerical and analytical trajectories", "Horizontal position x (m)", "Height y (m)")
    setup(error, "Position error over time", "Time (s)", "Euclidean error (m)")
    traj.legend(loc="lower center", frameon=False, ncol=4)
    error.legend(loc="upper left", frameon=False, ncol=3)
    save(fig, "integration_error.png")


def plot_b():
    curves = read_groups("experiment_B.csv", "method", "hz")
    fig, (traj, error) = plt.subplots(2, 1, figsize=(8.8, 6.5), layout="constrained")
    for method, label, color in [("euler", "Semi-implicit Euler", COLORS[0]), ("midpoint", "Midpoint RK2", COLORS[1])]:
        at120 = curves[method, 120]
        traj.plot(values(at120, "x"), values(at120, "y"), label=label, color=color, linewidth=2)
        for hz, style in [(30, ":"), (60, "--"), (120, "-")]:
            rows = curves[method, hz][1:]
            error.semilogy(values(rows, "t"), values(rows, "error"),
                           color=color, linestyle=style, label=f"{label}, {hz} Hz")
    reference = curves["euler", 120]
    traj.plot(values(reference, "theory_x"), values(reference, "theory_y"),
              color=INK, linestyle="--", label="Analytical", linewidth=1.4)
    setup(traj, "B  |  Constant wind and linear drag (120 Hz)", "Horizontal position x (m)", "Height y (m)")
    setup(error, "Error by method and time step", "Time (s)", "Position error (m, logarithmic scale)")
    traj.legend(loc="lower center", frameon=False, ncol=3)
    error.legend(loc="lower right", frameon=False, ncol=2, fontsize=8)
    save(fig, "integrator_comparison.png")


def plot_wind():
    winds = read_groups("wind_distances.csv", "wx")
    fig, ax = plt.subplots(figsize=(8.8, 4.4), layout="constrained")
    for (wind, rows), color in zip(sorted(winds.items()), COLORS):
        ax.plot(values(rows, "x"), values(rows, "y"), color=color,
                label=f"wx = {wind:+g} m/s,  x = {rows[-1]['x']:.2f} m", linewidth=2.4)
        ax.scatter(rows[-1]["x"], rows[-1]["y"], color=color, s=25, zorder=3)
    setup(ax, "Three horizontal winds, one launch", "Horizontal position x (m)", "Height y (m)")
    ax.legend(loc="upper right", frameon=True, facecolor=PAPER, edgecolor=GRID)
    save(fig, "wind_trajectories.png")


def plot_wave():
    with wave.open(str(ROOT / "launch.wav"), "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth()) != (1, 2):
            raise ValueError("44.1 kHz mono signed 16-bit PCM required")
        rate = wav.getframerate()
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2") / 32768
    t = np.arange(samples.size) / rate
    segment = t < .020
    fig, (whole, zoom) = plt.subplots(2, 1, figsize=(8.8, 5.4), layout="constrained")
    whole.plot(t, samples, color=COLORS[1], label="Launch PCM", linewidth=.8)
    zoom.plot(t[segment] * 1000, samples[segment], color=COLORS[0], label="Launch PCM", linewidth=1.6)
    setup(whole, "Launch sound  |  Amplitude envelope", "Time (s)", "Normalized amplitude")
    setup(zoom, "First 20 milliseconds", "Time (ms)", "Normalized amplitude")
    for ax in (whole, zoom):
        ax.legend(loc="upper right", frameon=False)
    save(fig, "launch_waveform.png")


def plot_chaos_dash():
    data = ROOT / "chaos_dash_experiment.csv"
    if not data.is_file():
        return
    with data.open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    speeds = sorted({int(row["speedMps"]) for row in rows})
    dashes = ["none", "12", "40", "70"]
    matrices = [[[int(next(row[field] for row in rows if int(row["speedMps"]) == speed
                          and row["requestedDashTick"] == dash)) for speed in speeds]
                  for dash in dashes] for field in ["collected", "destroyed"]]
    fig, axes = plt.subplots(1, 2, figsize=(11, 4), layout="constrained")
    for ax, values, title, colors, limit in zip(
        axes, matrices, ["Parcels recovered", "Gate destroyed"],
        ["YlGn", "YlOrBr"], [2, 1],
    ):
        heat = ax.imshow(values, cmap=colors, vmin=0, vmax=limit + .45, aspect="auto")
        fig.colorbar(heat, ax=ax, ticks=range(limit + 1), shrink=.85)
        ax.set_xticks(range(len(speeds)), speeds)
        ax.set_yticks(range(len(dashes)), ["None", "12", "40", "70"])
        ax.set_xlabel("Initial speed (m/s)")
        ax.set_ylabel("Dash command tick at 120 Hz")
        ax.set_title(title, weight="bold", loc="left", pad=10)
        for y, row in enumerate(values):
            for x, value in enumerate(row):
                ax.text(x, y, str(value), ha="center", va="center",
                        color="white" if value == limit else INK, weight="bold")
    fig.suptitle("Stage 3 | 10° launch into a -1.5 m/s headwind", fontsize=16, weight="bold")
    save(fig, "chaos_dash_conditions.png")


if __name__ == "__main__":
    plot_a()
    plot_b()
    plot_wind()
    plot_wave()
    plot_chaos_dash()
