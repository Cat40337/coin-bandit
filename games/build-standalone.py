"""Compatibility entry for the TypeScript build."""
from pathlib import Path
from subprocess import call

if __name__ == "__main__":
    raise SystemExit(call(["npm", "run", "build"], cwd=Path(__file__).resolve().parents[1]))
