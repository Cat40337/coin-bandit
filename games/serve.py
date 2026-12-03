"""Compatibility entry for the TypeScript development server."""
from pathlib import Path
from subprocess import call
from sys import argv

if __name__ == "__main__":
    raise SystemExit(call(["npm", "run", "dev", "--", *argv[1:]], cwd=Path(__file__).resolve().parents[1]))
