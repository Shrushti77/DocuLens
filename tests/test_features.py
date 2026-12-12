"""Offline regression tests for citations, extraction, and PDF comparison."""

from __future__ import annotations

import asyncio
import io
import json
import tempfile
import unittest
from pathlib import Path

import pymupdf
from fastapi import UploadFile
from starlette.requests import Request

from backend.config import Settings
from backend.rag import (
    AnswerResult,
    EvidenceCitation,
    ExtractionResult,
    ExtractionRow,
    RagEngine,
    RetrievedChunk,
    _annotate_uncited_lines,
    _canonical_quote,
    build_answer_citations,
)
from backend.request_limits import UploadBodyLimitMiddleware


def make_pdf(path: Path, pages: list[str]) -> None:
    document = pymupdf.open()
    for page_text in pages:
        page = document.new_page()
        page.insert_textbox(pymupdf.Rect(48, 48, 560, 760), page_text, fontsize=12)
    document.save(path)
    document.close()


class UncitedAnnotationTests(unittest.TestCase):
    def test_marks_only_uncited_statement_after_a_supported_claim(self):
        answer, found = _annotate_uncited_lines(
            "Revenue was $438.2 million. [S1] The company was founded in 2000."
        )
        self.assertTrue(found)
        self.assertIn("Revenue was $438.2 million. [S1]", answer)
        self.assertIn("The company was founded in 2000. **[Unverified]**", answer)
        self.assertNotIn("$438.2 million. **[Unverified]**", answer)

    def test_does_not_annotate_explanatory_boilerplate_or_code(self):
        answer = "No answer was generated.\n```text\nraw response\n```"
        annotated, found = _annotate_uncited_lines(answer)
        self.assertFalse(found)
        self.assertEqual(annotated, answer)


class CitationTests(unittest.TestCase):
    def test_claim_citation_contains_an_exact_page_quote(self):
        text = "--- PAGE 3 ---\nRevenue was $438.2 million in 2024, up from $400.0 million."
        chunk = RetrievedChunk(
            index=0, text=text, page=3, visual=False, source_id="S1"
        )
        answer, citations, status, warnings = build_answer_citations(
            "Revenue was $438.2 million in 2024. [S1]", [chunk]
        )

        self.assertEqual(status, "supported")
        self.assertEqual(warnings, [])
        self.assertIn("[S1]", answer)
        self.assertEqual(len(citations), 1)
        self.assertEqual(citations[0].page, 3)
        self.assertEqual(
            citations[0].quote,
            "Revenue was $438.2 million in 2024, up from $400.0 million.",
        )
        self.assertEqual(citations[0].claim, "Revenue was $438.2 million in 2024.")

    def test_unknown_source_is_removed_and_claim_is_marked_unverified(self):
        chunk = RetrievedChunk(
            index=0,
            text="--- PAGE 1 ---\nA long passage that is not cited by the generated answer.",
            page=1,
            visual=False,
            source_id="S1",
        )
        answer, citations, status, warnings = build_answer_citations(
            "The company earned $999 million. [S8]", [chunk]
        )

        self.assertNotIn("[S8]", answer)
        self.assertIn("[Unverified]", answer)
        self.assertEqual(citations, [])
        self.assertEqual(status, "none")
        self.assertTrue(any("invalid source ID" in warning for warning in warnings))

    def test_visual_evidence_is_not_misrepresented_as_a_verbatim_quote(self):
        chunk = RetrievedChunk(
            index=0,
            text="--- PAGE 4 ---\n[VISUAL ANALYSIS OF PAGE 4]\nA blue arrow points toward the centre.",
            page=4,
            visual=True,
            source_id="S1",
        )
        _answer, citations, status, _warnings = build_answer_citations(
            "The diagram has a blue arrow pointing toward the centre. [S1]", [chunk]
        )
        self.assertEqual(status, "supported")
        self.assertIsNone(citations[0].quote)
        self.assertIn("blue arrow", citations[0].excerpt)

    def test_quote_validation_allows_whitespace_only_normalisation(self):
        source = "The effective date is March 31, 2024."
        self.assertEqual(
            _canonical_quote(source, "The  effective date is\nMarch 31, 2024."),
            source,
        )
        self.assertIsNone(_canonical_quote(source, "The effective date is April 1, 2024."))


class ExtractionTests(unittest.TestCase):
    def test_offline_extraction_rows_keep_page_and_verbatim_quote(self):
        source = RetrievedChunk(
            index=0,
            text=(
                "--- PAGE 2 ---\n"
                "Effective date: March 31, 2024.\n"
                "Revenue increased 12% to $438.2 million in 2024.\n"
                "The agreement renews automatically every three years."
            ),
            page=2,
            visual=False,
            source_id="S1",
        )
        rows = RagEngine._text_scan_extract(
            ["Dates", "Metrics / results", "Contract terms"], [source]
        )

        self.assertGreaterEqual(len(rows), 3)
        date_row = next(row for row in rows if row.field == "Dates")
        metric_row = next(row for row in rows if row.field == "Metrics / results")
        contract_row = next(row for row in rows if row.field == "Contract terms")
        self.assertEqual(date_row.value, "March 31, 2024")
        self.assertIn("Revenue increased", metric_row.quote)
        self.assertIn("automatically", contract_row.quote)
        self.assertTrue(all(row.page == 2 and row.source_id == "S1" for row in rows))
        self.assertTrue(all(_canonical_quote(source.text, row.quote) for row in rows))

    def test_llm_extraction_rejects_unverifiable_quotes(self):
        engine = RagEngine(embeddings=None, settings=Settings())
        source = RetrievedChunk(
            index=0,
            text="--- PAGE 1 ---\nThe contract term is three years.",
            page=1,
            visual=False,
            source_id="S1",
        )

        class FakeResponse:
            content = json.dumps(
                {
                    "rows": [
                        {
                            "field": "Contract terms",
                            "value": "three years",
                            "source_id": "S1",
                            "quote": "The contract term is three years.",
                        },
                        {
                            "field": "Contract terms",
                            "value": "ten years",
                            "source_id": "S1",
                            "quote": "The contract term is ten years.",
                        },
                        {
                            "field": "Contract terms",
                            "value": "unknown",
                            "source_id": "S99",
                            "quote": "The contract term is three years.",
                        },
                    ]
                }
            )

        engine._llm = type("FakeLLM", (), {"invoke": lambda _self, _prompt: FakeResponse()})()
        rows = engine._llm_extract(["Contract terms"], [source])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].value, "three years")
        self.assertEqual(rows[0].quote, "The contract term is three years.")


class ComparisonTests(unittest.TestCase):
    def test_text_diff_has_source_pages_in_both_documents(self):
        with tempfile.TemporaryDirectory() as raw:
            directory = Path(raw)
            primary = directory / "primary.pdf"
            revised = directory / "revised.pdf"
            make_pdf(
                primary,
                ["Revenue was 438.2 million in 2024.\nMargin was 12 percent.", "Term is three years."],
            )
            make_pdf(
                revised,
                ["Revenue was 492.7 million in 2024.\nMargin was 12 percent.", "Term is five years."],
            )
            from backend.comparison import compare_pdf_text

            result = compare_pdf_text(primary, revised)
            self.assertEqual(result["current_pages"], 2)
            self.assertEqual(result["comparison_pages"], 2)
            self.assertGreaterEqual(result["change_count"], 2)
            self.assertTrue(any(change["current_pages"] == [1] and change["comparison_pages"] == [1] for change in result["changes"]))
            self.assertTrue(any(change["current_pages"] == [2] and change["comparison_pages"] == [2] for change in result["changes"]))

    def test_blank_or_scanned_pages_are_reported_as_a_limitation(self):
        with tempfile.TemporaryDirectory() as raw:
            directory = Path(raw)
            primary = directory / "primary.pdf"
            revised = directory / "revised.pdf"
            make_pdf(primary, [""])
            make_pdf(revised, [""])
            from backend.comparison import compare_pdf_text

            result = compare_pdf_text(primary, revised)
            self.assertEqual(result["changes"], [])
            self.assertTrue(any("OCR is not run" in warning for warning in result["warnings"]))


class FeatureBodyLimitTests(unittest.TestCase):
    def test_comparison_upload_is_bounded_before_multipart_parsing(self):
        async def run():
            sent: list[dict] = []

            async def receive():
                return {"type": "http.request", "body": b"12345678901", "more_body": False}

            async def send(message):
                sent.append(message)

            middleware = UploadBodyLimitMiddleware(
                lambda *_: self.fail("oversize request must not reach FastAPI"),
                max_body_bytes=10,
            )
            scope = {
                "type": "http",
                "method": "POST",
                "path": "/compare-pdf",
                "headers": [(b"content-length", b"11")],
            }
            await middleware(scope, receive, send)
            return sent

        sent = asyncio.run(run())
        self.assertEqual(sent[0]["status"], 413)


class ApiFeatureTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import backend.main as main
        import backend.state as state_module

        self.main = main
        self.state_module = state_module
        self.previous_settings = main.settings
        self.previous_state = state_module.state
        self.temp_dir = tempfile.TemporaryDirectory()
        self.settings = Settings(data_dir=Path(self.temp_dir.name) / "data", demo_mode=True)
        self.settings.ensure_dirs()
        main.settings = self.settings
        self.app_state = state_module.init_state(self.settings, type("ReadyEngine", (), {"ready": True})())

    async def asyncTearDown(self):
        self.app_state.clear_comparison()
        self.main.settings = self.previous_settings
        self.state_module.state = self.previous_state
        self.temp_dir.cleanup()

    async def test_ask_endpoint_returns_source_citations(self):
        source = RetrievedChunk(
            index=0,
            text="--- PAGE 3 ---\nRevenue was $438.2 million in 2024.",
            page=3,
            visual=False,
            source_id="S1",
        )

        class FakeEngine:
            ready = True

            def answer(self, _question, _history):
                return AnswerResult(
                    answer="Revenue was $438.2 million in 2024. [S1]",
                    mode="llm",
                    chunks=[source],
                    model="test-model",
                    warnings=[],
                    citations=[
                        EvidenceCitation(
                            source_id="S1",
                            page=3,
                            quote="Revenue was $438.2 million in 2024.",
                            visual=False,
                            claim="Revenue was $438.2 million in 2024.",
                            excerpt="Revenue was $438.2 million in 2024.",
                        )
                    ],
                    evidence_status="supported",
                )

        self.app_state.engine = FakeEngine()
        response = await self.main.ask("What was revenue?")
        self.assertTrue(response["success"])
        self.assertEqual(response["evidence_status"], "supported")
        self.assertEqual(response["citations"][0]["source_id"], "S1")
        self.assertEqual(response["citations"][0]["page"], 3)
        self.assertEqual(response["citations"][0]["quote"], "Revenue was $438.2 million in 2024.")
        self.assertEqual(self.app_state.ask_history[-1]["citations"], response["citations"])

    async def test_extract_endpoint_returns_reviewable_rows(self):
        class FakeEngine:
            ready = True

            def extract(self, fields):
                return ExtractionResult(
                    mode="text-scan",
                    rows=[ExtractionRow(fields[0], "March 31, 2024", "S1", 2, "Effective date: March 31, 2024.")],
                    warnings=["Review each extracted candidate."],
                )

        self.app_state.engine = FakeEngine()
        body = json.dumps({"fields": ["Dates"]}).encode()
        sent = False

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            return {"type": "http.disconnect"}

        request = Request(
            {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "POST",
                "scheme": "http",
                "path": "/extract",
                "raw_path": b"/extract",
                "query_string": b"",
                "headers": [(b"content-type", b"application/json")],
                "server": ("testserver", 80),
                "client": ("testclient", 50000),
            },
            receive,
        )
        response = await self.main.extract(request)
        self.assertTrue(response["success"])
        self.assertEqual(response["rows"][0]["page"], 2)
        self.assertEqual(response["rows"][0]["quote"], "Effective date: March 31, 2024.")

    async def test_compare_endpoint_keeps_primary_and_serves_second_pdf(self):
        from backend.state import DocumentInfo

        primary = self.settings.document_pdf
        make_pdf(primary, ["Revenue was 438.2 million in 2024."])
        self.app_state.document = DocumentInfo(name="primary.pdf", pages=1, chunks=1)
        revised = Path(self.temp_dir.name) / "revised.pdf"
        make_pdf(revised, ["Revenue was 492.7 million in 2024."])
        upload = UploadFile(file=io.BytesIO(revised.read_bytes()), filename="revised.pdf")

        response = await self.main.compare_pdf(upload)
        self.assertTrue(response["success"])
        self.assertEqual(self.settings.document_pdf.read_bytes(), primary.read_bytes())
        self.assertEqual(response["comparison"]["comparison_name"], "revised.pdf")
        self.assertGreater(response["comparison"]["change_count"], 0)
        self.assertTrue(self.settings.comparison_pdf.exists())
        self.assertTrue(self.settings.comparison_meta.exists())
        indexed_at = self.app_state.document.indexed_at
        self.assertEqual(response["comparison"]["current_indexed_at"], indexed_at)

        self.app_state.comparison = None
        self.assertTrue(self.app_state.restore_comparison_meta())
        self.assertEqual(self.app_state.comparison["current_indexed_at"], indexed_at)

        self.app_state.document.indexed_at += 1
        self.assertFalse(self.app_state.restore_comparison_meta())
        self.assertIsNone(self.app_state.comparison)
        self.assertFalse(self.settings.comparison_pdf.exists())
        self.assertFalse(self.settings.comparison_meta.exists())


if __name__ == "__main__":
    unittest.main()
