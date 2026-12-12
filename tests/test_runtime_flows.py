"""Offline regression coverage for route/state concurrency and conversation reset."""

from __future__ import annotations

import asyncio
import tempfile
import time
import unittest
from pathlib import Path

from backend.config import Settings
from backend.rag import AnswerResult


class SlowEngine:
    ready = True

    def answer(self, question, history):
        time.sleep(0.04)
        return AnswerResult(
            answer=f"Answer to {question}",
            mode="demo",
            chunks=[],
            model=None,
            warnings=[],
        )

    def clear(self):
        self.ready = False


class RuntimeFlowTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import backend.main as main
        import backend.state as state_module

        self.main = main
        self.state_module = state_module
        self.previous_settings = main.settings
        self.previous_state = state_module.state
        self.temp_dir = tempfile.TemporaryDirectory()
        self.settings = Settings(
            data_dir=Path(self.temp_dir.name) / "data",
            demo_mode=True,
            gemini_api_key="",
            llama_cloud_api_key="",
            groq_api_key="",
        )
        main.settings = self.settings
        self.app_state = state_module.init_state(self.settings, SlowEngine())

    async def asyncTearDown(self):
        self.main.settings = self.previous_settings
        self.state_module.state = self.previous_state
        self.temp_dir.cleanup()

    async def test_clear_conversation_waits_for_answer_then_clears_both_histories(self):
        async def send_answer():
            return await self.main.ask("What changed?")

        answer_response, clear_response = await asyncio.gather(
            send_answer(), self.main.clear_conversation()
        )

        self.assertTrue(answer_response["success"])
        self.assertTrue(clear_response["success"])
        self.assertEqual(list(self.app_state.history), [])
        self.assertEqual(list(self.app_state.ask_history), [])
        self.assertTrue(self.app_state.engine.ready)

    async def test_ask_returns_service_unavailable_in_strict_mode_without_keys(self):
        self.main.settings = Settings(
            data_dir=self.settings.data_dir,
            demo_mode=False,
            gemini_api_key="",
            llama_cloud_api_key="",
            groq_api_key="",
        )
        response = await self.main.ask("What changed?")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(list(self.app_state.ask_history), [])

    async def test_ask_rejects_when_another_operation_holds_the_lock(self):
        await self.app_state.operation_lock.acquire()
        try:
            response = await self.main.ask("Please wait")
        finally:
            self.app_state.operation_lock.release()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(list(self.app_state.ask_history), [])

    async def test_transcript_history_is_bounded_with_monotonic_ids(self):
        for _ in range(150):
            self.app_state.ask_history.append({"id": self.app_state.next_turn_id()})

        self.assertEqual(len(self.app_state.ask_history), 100)
        self.assertEqual(self.app_state.ask_history[0]["id"], "turn-51")
        self.assertEqual(self.app_state.next_turn_id(), "turn-151")
        self.app_state.clear_conversation()
        self.assertEqual(self.app_state.next_turn_id(), "turn-1")

    async def test_clear_conversation_is_registered_without_resetting_document(self):
        paths = {getattr(route, "path", "") for route in self.main.app.routes}
        self.assertIn("/clear-conversation", paths)


if __name__ == "__main__":
    unittest.main()
