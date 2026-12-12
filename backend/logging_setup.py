"""Central logging configuration with secret redaction."""

from __future__ import annotations

import logging
import os
import re
import sys

_SECRET_ENV_NAMES = (
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "LLAMA_CLOUD_API_KEY",
    "DOCULENS_API_TOKEN",
)

_SECRET_PATTERNS = [
    re.compile(r"(gsk_[A-Za-z0-9]{6})[A-Za-z0-9_-]+"),
    re.compile(r"(AIza[A-Za-z0-9]{4})[A-Za-z0-9_-]+"),
    re.compile(r"(llx-[A-Za-z0-9]{4})[A-Za-z0-9_-]+"),
    re.compile(r"(?i)(api[_-]?key[\"'\s:=]+)([^\s\"',]+)"),
]


class SecretRedactingFilter(logging.Filter):
    """Redact configured credentials and known key patterns in logs/tracebacks."""

    @staticmethod
    def _redact(text: str, secrets: tuple[str, ...]) -> str:
        redacted = text
        for secret in secrets:
            redacted = redacted.replace(secret, "…REDACTED")
        for pattern in _SECRET_PATTERNS:
            redacted = pattern.sub(lambda match: match.group(1) + "…REDACTED", redacted)
        return redacted

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        secrets = tuple(
            sorted(
                {
                    value.strip()
                    for name in _SECRET_ENV_NAMES
                    if len(value := os.getenv(name, "").strip()) >= 8
                },
                key=len,
                reverse=True,
            )
        )
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - defensive
            return True
        redacted = self._redact(message, secrets)
        if redacted != message:
            record.msg = redacted
            record.args = ()

        exception_text = record.exc_text
        if record.exc_info:
            # Formatter would append the traceback after filters ran. Materialize
            # and sanitize it here so credentials in SDK exception messages cannot
            # bypass the record-message redaction.
            exception_text = logging.Formatter().formatException(record.exc_info)
            record.exc_info = None
        if exception_text:
            record.exc_text = self._redact(exception_text, secrets)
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
