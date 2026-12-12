"""Focused, offline regression tests for the security hardening work.

Run with: python -m unittest discover -s tests -p 'test_hardening.py'
"""

from __future__ import annotations

import asyncio
import base64
import io
import logging
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from typing import Any

from backend.config import PipelineConfigurationError, Settings
from backend.request_limits import (
    ApiAuthenticationMiddleware,
    RequestOriginMiddleware,
    UploadBodyLimitMiddleware,
)
from backend.security import UploadError, copy_file_private, read_upload_to_temp


class MiddlewareTests(unittest.TestCase):
    def _run_asgi(self, middleware, scope: dict[str, Any], messages: list[dict[str, Any]]):
        received: list[bytes] = []
        sent: list[dict[str, Any]] = []
        called = False

        async def receive():
            if messages:
                return messages.pop(0)
            return {"type": "http.disconnect"}

        async def send(message):
            sent.append(message)

        async def downstream(inner_scope, inner_receive, inner_send):
            nonlocal called
            called = True
            while True:
                message = await inner_receive()
                if message["type"] != "http.request":
                    break
                received.append(message.get("body", b""))
                if not message.get("more_body", False):
                    break
            await inner_send({"type": "http.response.start", "status": 200, "headers": []})
            await inner_send({"type": "http.response.body", "body": b"ok", "more_body": False})

        middleware.app = downstream
        asyncio.run(middleware(scope, receive, send))
        return called, b"".join(received), sent

    @staticmethod
    def _scope(
        path: str,
        headers: list[tuple[bytes, bytes]] | None = None,
        server: tuple[str, int] = ("127.0.0.1", 8000),
    ):
        return {
            "type": "http",
            "method": "POST",
            "path": path,
            "headers": headers or [],
            "server": server,
        }

    def test_upload_body_is_replayed_exactly(self):
        content = b"--boundary\r\nPDF payload\r\n--boundary--\r\n"
        messages = [
            {"type": "http.request", "body": content[:9], "more_body": True},
            {"type": "http.request", "body": content[9:], "more_body": False},
        ]
        middleware = UploadBodyLimitMiddleware(lambda *_: None, max_body_bytes=128)
        called, replayed, sent = self._run_asgi(
            middleware,
            self._scope("/upload-pdf", [(b"content-length", str(len(content)).encode())]),
            messages,
        )
        self.assertTrue(called)
        self.assertEqual(replayed, content)
        self.assertEqual(sent[0]["status"], 200)

    def test_declared_oversize_is_rejected_before_parsing(self):
        middleware = UploadBodyLimitMiddleware(lambda *_: self.fail("downstream must not run"), max_body_bytes=10)
        called, _replayed, sent = self._run_asgi(
            middleware,
            self._scope("/upload-pdf", [(b"content-length", b"11")]),
            [{"type": "http.request", "body": b""}],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 413)

    def test_streamed_oversize_is_rejected(self):
        middleware = UploadBodyLimitMiddleware(lambda *_: self.fail("downstream must not run"), max_body_bytes=5)
        called, _replayed, sent = self._run_asgi(
            middleware,
            self._scope("/upload-pdf"),
            [
                {"type": "http.request", "body": b"123", "more_body": True},
                {"type": "http.request", "body": b"456", "more_body": False},
            ],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 413)

    def test_ask_body_has_a_separate_small_limit(self):
        middleware = UploadBodyLimitMiddleware(
            lambda *_: self.fail("downstream must not run"),
            max_body_bytes=100,
            max_question_body_bytes=8,
        )
        called, _replayed, sent = self._run_asgi(
            middleware,
            self._scope("/ask", [(b"content-length", b"9")]),
            [{"type": "http.request", "body": b"123456789", "more_body": False}],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 413)

    def test_concurrent_upload_body_is_rejected(self):
        async def run_concurrently():
            middleware = UploadBodyLimitMiddleware(lambda *_: None, max_body_bytes=100)
            first_entered_receive = asyncio.Event()
            release_first = asyncio.Event()
            responses: list[list[dict[str, Any]]] = [[], []]
            app_calls = [0]

            async def downstream(scope, receive, send):
                app_calls[0] += 1
                await receive()
                await send({"type": "http.response.start", "status": 200, "headers": []})
                await send({"type": "http.response.body", "body": b"ok"})

            middleware.app = downstream

            async def first_receive():
                first_entered_receive.set()
                await release_first.wait()
                return {"type": "http.request", "body": b"x", "more_body": False}

            async def second_receive():
                return {"type": "http.request", "body": b"x", "more_body": False}

            async def send_to(index):
                async def send(message):
                    responses[index].append(message)
                return send

            first = asyncio.create_task(
                middleware(self._scope("/upload-pdf"), first_receive, await send_to(0))
            )
            await first_entered_receive.wait()
            await middleware(self._scope("/upload-pdf"), second_receive, await send_to(1))
            release_first.set()
            await first
            return app_calls[0], responses

        app_calls, responses = asyncio.run(run_concurrently())
        self.assertEqual(app_calls, 1)
        self.assertEqual(responses[1][0]["status"], 409)

    def test_basic_auth_challenges_and_accepts_valid_credentials(self):
        token = "t" * 32
        middleware = ApiAuthenticationMiddleware(lambda *_: None, api_token=token)
        called, _body, sent = self._run_asgi(
            middleware,
            self._scope("/api/health", server=("127.0.0.1", 8000)),
            [],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 401)
        self.assertIn((b"www-authenticate", b'Basic realm="DocuLens", charset="UTF-8"'), sent[0]["headers"])

        credentials = base64.b64encode(f"doculens:{token}".encode())
        middleware = ApiAuthenticationMiddleware(lambda *_: None, api_token=token)
        called, _body, sent = self._run_asgi(
            middleware,
            self._scope(
                "/api/health",
                [(b"authorization", b"Basic " + credentials)],
            ),
            [],
        )
        self.assertTrue(called)
        self.assertEqual(sent[0]["status"], 200)

    def test_remote_binding_without_authentication_fails_closed(self):
        middleware = ApiAuthenticationMiddleware(lambda *_: self.fail("downstream must not run"), api_token="")
        called, _body, sent = self._run_asgi(
            middleware,
            {**self._scope("/"), "server": ("0.0.0.0", 8000)},
            [],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 503)

    def test_cross_origin_mutation_is_rejected_and_local_origin_allowed(self):
        allowed = ["http://localhost:5173"]
        bad = RequestOriginMiddleware(lambda *_: None, allowed_origins=allowed)
        called, _body, sent = self._run_asgi(
            bad,
            self._scope("/reset-session", [(b"origin", b"https://attacker.example")]),
            [],
        )
        self.assertFalse(called)
        self.assertEqual(sent[0]["status"], 403)

        good = RequestOriginMiddleware(lambda *_: None, allowed_origins=allowed)
        called, _body, sent = self._run_asgi(
            good,
            self._scope("/reset-session", [(b"origin", b"http://localhost:5173")]),
            [],
        )
        self.assertTrue(called)
        self.assertEqual(sent[0]["status"], 200)


class LoggingRedactionTests(unittest.TestCase):
    def test_configured_secrets_are_removed_from_log_messages_and_tracebacks(self):
        from backend.logging_setup import SecretRedactingFilter

        secret = "doculens-test-secret-" + "x" * 32
        stream = io.StringIO()
        logger = logging.getLogger("doculens.test.secret-redaction")
        handler = logging.StreamHandler(stream)
        handler.setFormatter(logging.Formatter("%(message)s"))
        handler.addFilter(SecretRedactingFilter())
        old_level, old_propagate = logger.level, logger.propagate
        logger.setLevel(logging.ERROR)
        logger.propagate = False
        logger.addHandler(handler)
        try:
            with patch.dict(os.environ, {"DOCULENS_API_TOKEN": secret}):
                try:
                    raise RuntimeError(f"provider traceback leaked {secret}")
                except RuntimeError:
                    logger.exception("provider request included %s", secret)
        finally:
            logger.removeHandler(handler)
            logger.setLevel(old_level)
            logger.propagate = old_propagate
            handler.close()

        output = stream.getvalue()
        self.assertNotIn(secret, output)
        self.assertIn("…REDACTED", output)
        self.assertIn("RuntimeError", output)


class FilesystemHardeningTests(unittest.TestCase):
    def test_upload_temp_file_is_private_and_oversize_is_removed(self):
        with tempfile.TemporaryDirectory() as raw_dir:
            directory = Path(raw_dir) / "tmp"
            directory.mkdir(mode=0o700)
            path = read_upload_to_temp(io.BytesIO(b"abc"), "report.pdf", 3, directory)
            try:
                if os.name == "posix":
                    self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                self.assertEqual(path.read_bytes(), b"abc")
            finally:
                path.unlink(missing_ok=True)

            with self.assertRaises(UploadError) as caught:
                read_upload_to_temp(io.BytesIO(b"abcd"), "report.pdf", 3, directory)
            self.assertEqual(caught.exception.status_code, 413)
            self.assertEqual(list(directory.iterdir()), [])

    def test_persisted_files_and_directories_are_hardened(self):
        with tempfile.TemporaryDirectory() as raw_dir:
            data_dir = Path(raw_dir) / "data"
            settings = Settings(data_dir=data_dir)
            settings.vectorstore_dir.mkdir(parents=True)
            settings.document_pdf.write_bytes(b"pdf")
            settings.document_meta.write_text("{}", encoding="utf-8")
            old_index = settings.vectorstore_dir / "index.pkl"
            old_index.write_bytes(b"legacy")
            if os.name == "posix":
                for path in (data_dir, settings.vectorstore_dir, settings.document_pdf, settings.document_meta, old_index):
                    path.chmod(0o755 if path.is_dir() else 0o644)

            settings.ensure_dirs()

            if os.name == "posix":
                self.assertEqual(data_dir.stat().st_mode & 0o777, 0o700)
                self.assertEqual(settings.vectorstore_dir.stat().st_mode & 0o777, 0o700)
                for path in (settings.document_pdf, settings.document_meta, old_index):
                    self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_faiss_persistence_uses_native_index_and_json_not_pickle(self):
        import faiss
        import numpy as np
        from langchain_community.docstore.in_memory import InMemoryDocstore
        from langchain_community.vectorstores import FAISS
        from langchain_core.documents import Document
        from langchain_core.embeddings import Embeddings

        from backend.rag import RagEngine

        class TestEmbeddings(Embeddings):
            def embed_query(self, text):
                return [1.0, 0.0]

            def embed_documents(self, texts):
                return [[1.0, 0.0] for _ in texts]

        with tempfile.TemporaryDirectory() as raw_dir:
            settings = Settings(data_dir=Path(raw_dir) / "data")
            settings.ensure_dirs()
            docs = {
                "doc-a": Document(page_content="Revenue increased.", metadata={"page": 1}),
                "doc-b": Document(page_content="Margin improved.", metadata={"page": 2}),
            }
            index = faiss.IndexFlatL2(2)
            index.add(np.array([[1.0, 0.0], [0.0, 1.0]], dtype="float32"))
            store = FAISS(
                TestEmbeddings(),
                index,
                InMemoryDocstore(docs),
                {0: "doc-a", 1: "doc-b"},
            )

            RagEngine(TestEmbeddings(), settings)._save_safe_index(store)
            self.assertTrue((settings.vectorstore_dir / "index.faiss").is_file())
            self.assertTrue((settings.vectorstore_dir / "documents.json").is_file())
            self.assertTrue((settings.vectorstore_dir / "manifest.json").is_file())
            self.assertFalse((settings.vectorstore_dir / "index.pkl").exists())

            restored = RagEngine(TestEmbeddings(), settings)
            self.assertTrue(restored.load_from_disk())
            self.assertEqual(
                {doc.page_content for doc in restored.documents},
                {"Revenue increased.", "Margin improved."},
            )

    def test_legacy_pickle_index_is_ignored(self):
        from backend.rag import RagEngine

        with tempfile.TemporaryDirectory() as raw_dir:
            settings = Settings(data_dir=Path(raw_dir) / "data")
            settings.ensure_dirs()
            (settings.vectorstore_dir / "index.pkl").write_bytes(b"untrusted legacy data")
            self.assertFalse(RagEngine(object(), settings).load_from_disk())

    def test_generic_gemini_failure_is_reported_in_ingest_warnings(self):
        import pymupdf as fitz

        from backend.documents import ingest_pdf

        with tempfile.TemporaryDirectory() as raw_dir:
            pdf_path = Path(raw_dir) / "visual.pdf"
            with fitz.open() as pdf:
                page = pdf.new_page()
                page.draw_rect(fitz.Rect(30, 30, 180, 140))
                pdf.save(pdf_path)

            settings = Settings(
                data_dir=Path(raw_dir) / "data",
                gemini_api_key="test-only-not-a-real-key",
                llama_cloud_api_key="",
                groq_api_key="",
                demo_mode=True,
                vision_delay_seconds=0,
            )
            with (
                patch("backend.documents._vision_client", return_value=object()),
                patch("backend.documents.describe_image", side_effect=TimeoutError("provider timed out")),
            ):
                result = ingest_pdf(str(pdf_path), settings)

        self.assertEqual(result.pages[0]["error"], "timeout")
        self.assertTrue(any("Gemini timeout" in warning for warning in result.warnings))

    def test_strict_pipeline_mode_rejects_missing_provider_keys(self):
        settings = Settings(
            gemini_api_key="",
            groq_api_key="",
            llama_cloud_api_key="",
            demo_mode=False,
        )
        with self.assertRaises(PipelineConfigurationError) as caught:
            settings.require_full_pipeline()
        self.assertIn("LLAMA_CLOUD_API_KEY", str(caught.exception))
        self.assertIn("GEMINI_API_KEY", str(caught.exception))
        self.assertIn("GROQ_API_KEY", str(caught.exception))

    def test_remote_binding_requires_strong_auth_token_and_repr_hides_secrets(self):
        loopback = Settings(host="127.0.0.1", api_token="")
        loopback.validate_server_exposure()

        with self.assertRaises(RuntimeError):
            Settings(host="0.0.0.0", api_token="").validate_server_exposure()
        with self.assertRaises(RuntimeError):
            Settings(host="0.0.0.0", api_token="short").validate_server_exposure()

        remote = Settings(host="0.0.0.0", api_token="s" * 32)
        remote.validate_server_exposure()
        safe_repr = repr(remote)
        self.assertNotIn("s" * 32, safe_repr)


if __name__ == "__main__":
    unittest.main()
