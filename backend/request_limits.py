"""ASGI middleware for upload-body limits and browser request-origin checks."""

from __future__ import annotations

import base64
import binascii
import hmac
import tempfile
from typing import Any

from .config import is_loopback_host


class UploadBodyLimitMiddleware:
    """Bound PDF uploads and small JSON/form requests before FastAPI parses them.

    Starlette parses the full multipart form before the endpoint can inspect its
    `UploadFile`. This middleware caps both declared and streamed bodies, spools
    bounded requests over a small threshold to a private temporary file, and
    replays the body to the parser. Only one upload body is buffered at a time,
    avoiding unbounded disk/memory growth from concurrent large requests.
    """

    def __init__(
        self,
        app,
        *,
        max_body_bytes: int,
        max_question_body_bytes: int = 64 * 1024,
        spool_threshold_bytes: int = 1024 * 1024,
        receive_chunk_bytes: int = 256 * 1024,
    ) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.max_question_body_bytes = max_question_body_bytes
        self.spool_threshold_bytes = spool_threshold_bytes
        self.receive_chunk_bytes = receive_chunk_bytes
        self._upload_active = False

    async def __call__(self, scope: dict[str, Any], receive, send) -> None:
        if scope.get("type") != "http" or scope.get("method") != "POST":
            await self.app(scope, receive, send)
            return

        path = scope.get("path")
        if path in {"/ask", "/extract"}:
            await self._handle_bounded_body(
                scope, receive, send, self.max_question_body_bytes
            )
            return
        if path not in {"/upload-pdf", "/compare-pdf"}:
            await self.app(scope, receive, send)
            return

        # This flag is safe without a thread lock: ASGI middleware runs on one
        # event loop, and no await occurs between the check and setting it.
        if self._upload_active:
            await self._reject(send, status_code=409, message="Another PDF upload or comparison is active.")
            return
        self._upload_active = True
        try:
            await self._handle_bounded_body(scope, receive, send, self.max_body_bytes)
        finally:
            self._upload_active = False

    async def _handle_bounded_body(
        self, scope: dict[str, Any], receive, send, max_body_bytes: int
    ) -> None:
        headers = {key.lower(): value for key, value in scope.get("headers", [])}
        raw_length = headers.get(b"content-length")
        if raw_length:
            try:
                declared_length = int(raw_length)
            except ValueError:
                await self._reject(send, status_code=400, message="Invalid Content-Length header.")
                return
            if declared_length < 0:
                await self._reject(send, status_code=400, message="Invalid Content-Length header.")
                return
            if declared_length > max_body_bytes:
                await self._reject(send)
                return

        # SpooledTemporaryFile uses a private (0600) file after rollover.
        with tempfile.SpooledTemporaryFile(
            max_size=self.spool_threshold_bytes, mode="w+b"
        ) as body_file:
            total = 0
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                if message["type"] != "http.request":
                    continue

                chunk = message.get("body", b"")
                total += len(chunk)
                if total > max_body_bytes:
                    await self._reject(send)
                    return
                if chunk:
                    body_file.write(chunk)
                if not message.get("more_body", False):
                    break

            body_file.seek(0)
            remaining = total
            sent_empty_body = False

            async def replay_receive() -> dict[str, Any]:
                nonlocal remaining, sent_empty_body
                if remaining == 0:
                    if sent_empty_body:
                        return {"type": "http.disconnect"}
                    sent_empty_body = True
                    body_file.close()
                    return {"type": "http.request", "body": b"", "more_body": False}
                chunk_size = min(self.receive_chunk_bytes, remaining)
                chunk = body_file.read(chunk_size)
                remaining -= len(chunk)
                if remaining == 0:
                    # FastAPI has consumed the complete body before invoking the
                    # endpoint; release our duplicate spool while ingestion runs.
                    body_file.close()
                return {
                    "type": "http.request",
                    "body": chunk,
                    "more_body": remaining > 0,
                }

            await self.app(scope, replay_receive, send)

    async def _reject(
        self,
        send,
        *,
        status_code: int = 413,
        message: str = "Request body exceeds the upload limit.",
    ) -> None:
        payload = (
            '{"success":false,"error":"' + message.replace('"', "'") + '"}'
        ).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(payload)).encode("ascii")),
                    (b"cache-control", b"no-store"),
                    (b"x-content-type-options", b"nosniff"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": payload, "more_body": False})


class ApiAuthenticationMiddleware:
    """Optional HTTP Basic auth; remote binds fail closed without a token.

    Local loopback use remains friction-free. When configured, the browser's
    standard Basic-auth challenge protects the UI and every API route without
    adding a client-side secret or changing route payloads.
    """

    def __init__(self, app, *, api_token: str) -> None:
        self.app = app
        self.api_token = api_token.encode("utf-8")

    async def __call__(self, scope: dict[str, Any], receive, send) -> None:
        if scope.get("type") != "http" or scope.get("method") == "OPTIONS":
            await self.app(scope, receive, send)
            return

        server = scope.get("server")
        bind_host = str(server[0]) if server else ""
        # Starlette's in-process test client uses this synthetic interface name.
        if not self.api_token and not (is_loopback_host(bind_host) or bind_host == "testserver"):
            await self._respond(
                send,
                503,
                b'{"success":false,"error":"Remote binding requires API authentication."}',
            )
            return

        if self.api_token:
            values = [value for key, value in scope.get("headers", []) if key.lower() == b"authorization"]
            if len(values) != 1 or not self._authorized(values[0]):
                await self._respond(
                    send,
                    401,
                    b'{"success":false,"error":"Authentication required."}',
                    extra_headers=[
                        (b"www-authenticate", b'Basic realm="DocuLens", charset="UTF-8"')
                    ],
                )
                return

        await self.app(scope, receive, send)

    def _authorized(self, header: bytes) -> bool:
        scheme, separator, encoded = header.partition(b" ")
        if not separator or scheme.lower() != b"basic":
            return False
        try:
            credentials = base64.b64decode(encoded.strip(), validate=True)
        except (binascii.Error, ValueError):
            return False
        username, separator, password = credentials.partition(b":")
        # Compare both fields without short-circuiting to avoid a username timing oracle.
        valid_user = hmac.compare_digest(username, b"doculens")
        valid_token = hmac.compare_digest(password, self.api_token)
        return bool(separator and valid_user and valid_token)

    @staticmethod
    async def _respond(send, status: int, body: bytes, extra_headers: list[tuple[bytes, bytes]] | None = None) -> None:
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
            (b"cache-control", b"no-store"),
            (b"x-content-type-options", b"nosniff"),
        ]
        headers.extend(extra_headers or [])
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body, "more_body": False})


class RequestOriginMiddleware:
    """Reject cross-origin browser mutations to the single shared workspace.

    This is a CSRF defense, not authentication: non-browser API clients without
    an Origin header remain usable. A non-loopback deployment should be placed
    behind an authenticated reverse proxy and set an exact CORS_ORIGINS list.
    """

    def __init__(self, app, *, allowed_origins: list[str]) -> None:
        self.app = app
        self.allowed_origins = {origin.rstrip("/") for origin in allowed_origins}

    async def __call__(self, scope: dict[str, Any], receive, send) -> None:
        if scope.get("type") == "http" and scope.get("method") in {"POST", "PUT", "PATCH", "DELETE"}:
            headers = {key.lower(): value for key, value in scope.get("headers", [])}
            origin_headers = [value for key, value in scope.get("headers", []) if key.lower() == b"origin"]
            fetch_site = headers.get(b"sec-fetch-site", b"").lower()
            origin = origin_headers[0].decode("latin-1").rstrip("/") if len(origin_headers) == 1 else None
            invalid = (
                len(origin_headers) > 1
                or (origin_headers and origin is None)
                or (origin is not None and origin not in self.allowed_origins)
                or (origin is None and fetch_site == b"cross-site")
            )
            if invalid:
                payload = b'{"success":false,"error":"Cross-origin request rejected."}'
                await send(
                    {
                        "type": "http.response.start",
                        "status": 403,
                        "headers": [
                            (b"content-type", b"application/json"),
                            (b"content-length", str(len(payload)).encode("ascii")),
                            (b"cache-control", b"no-store"),
                            (b"x-content-type-options", b"nosniff"),
                        ],
                    }
                )
                await send({"type": "http.response.body", "body": payload, "more_body": False})
                return

        await self.app(scope, receive, send)
