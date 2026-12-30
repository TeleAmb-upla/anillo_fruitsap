#!/usr/bin/env python3
"""Deriva cuarteles desde la huella válida de las ortofotos RGB de dron."""
from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.data_prep.predio_registry import ensure_all_footprints  # noqa: E402


if __name__ == "__main__":
    ensure_all_footprints()
