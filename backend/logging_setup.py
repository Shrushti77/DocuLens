"""Central logging configuration with secret redaction."""

from __future__ import annotations

import logging
import re
import sys

_SECRET_PATTERNS = [
    re.compile(r"(gsk_[A-Za-z0-9]{6})[A-Za-z0-9_-]+"),
    re.compile(r"(AIza[A-Za-z0-9]{4})[A-Za-z0-9_-]+"),
    re.compile(r"(llx-[A-Za-z0-9]{4})[A-Za-z0-9_-]+"),
    re.compile(r"(?i)(api[_-]?key[\"'\s:=]+)([^\s\"',]+)"),
]


class SecretRedactingFilter(logging.Filter):
    """Masks anything that looks like an API key before it reaches stdout."""

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - defensive
            return True
        redacted = message
        for pattern in _SECRET_PATTERNS:
            redacted = pattern.sub(lambda m: m.group(1) + "…REDACTED", redacted)
        if redacted != message:
            record.msg = redacted
            record.args = ()
        return True


_CONFIGURED = False


def configure_logging(level: str = "INFO") -> None:
    global _CONFIGURED
    if _CONFIGURED:
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter(
            fmt="%(asctime)s | %(levelname)-7s | %(name)-18s | %(message)s",
            datefmt="%H:%M:%S",
        )
    )
    handler.addFilter(SecretRedactingFilter())
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    root.handlers = [handler]
    # Third-party chatter we never need.
    for noisy in ("httpx", "urllib3", "huggingface_hub", "sentence_transformers", "transformers"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    _CONFIGURED = True


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)
