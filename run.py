"""Convenience launcher: `python run.py` from the project root.

Equivalent to `uvicorn backend.main:app --host 0.0.0.0 --port 8000`.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import uvicorn  # noqa: E402

from backend.config import settings  # noqa: E402


def main() -> None:
    reload_enabled = os.getenv("DOCULENS_RELOAD", "0") == "1"
    uvicorn.run(
        "backend.main:app",
        host=settings.host,
        port=settings.port,
        reload=reload_enabled,
        log_level=settings.log_level.lower(),
    )


if __name__ == "__main__":
    main()
