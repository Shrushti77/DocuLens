"""Retrieval + answer generation.

Preserved from the original project:

* Embeddings: ``sentence-transformers/all-MiniLM-L6-v2`` (HuggingFaceEmbeddings)
* Vector store: FAISS (persisted under ``data/vectorstore``)
* Keyword store: BM25Retriever (k=6) rebuilt from the FAISS docstore
* Hybrid: EnsembleRetriever(weights=[0.5, 0.5])
* LLM: ChatGroq ``openai/gpt-oss-20b``, temperature 0.1
* Prompt: the original "expert Business and Financial Analyst" template,
  including the 5-message history window and brace sanitisation.

Documented additions:

* When ``GROQ_API_KEY`` is absent, DocuLens answers with a transparent
  *extractive* fallback (no LLM): the highest-ranked chunks are returned with
  provenance so the UI can show them as retrieved passages. Responses are
  tagged ``mode: "demo"`` and the UI never presents them as model output.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from langchain_core.documents import Document
from langchain_core.prompts import PromptTemplate

from .config import Settings
from .logging_setup import get_logger

logger = get_logger("doculens.rag")

PROMPT_TEMPLATE = """
    You are an expert Business and Financial Analyst.

    # CHAT HISTORY:
    {history}

    # CONTEXT:
    {context}

    # USER QUESTION:
    {input}

    # INSTRUCTIONS:
    0. Answer from the provided context. If the topic is partially covered, share what IS available and note it may be incomplete. Only refuse if the topic is completely absent.

    1. Figures & Diagrams: When the question refers to a figure, diagram, model, or visual element, give PRIORITY to the [VISUAL ANALYSIS OF PAGE X] sections. These contain the definitive spatial description.

    2. Spatial / Position Questions: If asked about the centre, middle, top, bottom, left, or right of a diagram, answer STRICTLY from the [VISUAL ANALYSIS] block. Do NOT infer from surrounding text.

    3. Figure Identification: If asked about a specific figure number, find the matching [VISUAL ANALYSIS] block and describe all labeled elements, positions, arrows, and connections.

    4. Charts & Graphs: Use [VISUAL ANALYSIS] sections for chart values, trends, axis labels, and legend meanings.

    5. Exact Numbers: Use EXACT numbers from the context. Do not approximate.

    6. Tables: Read column headers carefully. Do not confuse years or column values.

    Answer:
    """


@dataclass
class RetrievedChunk:
    index: int
    text: str
    page: int | None
    visual: bool


@dataclass
class AnswerResult:
    answer: str
    mode: str  # "llm" | "demo"
    chunks: list[RetrievedChunk]
    model: str | None
    warnings: list[str]


_PAGE_RE = re.compile(r"---\s*PAGE\s+(\d+)\s*---", re.IGNORECASE)
_VISUAL_RE = re.compile(r"\[VISUAL ANALYSIS OF PAGE (\d+)\]", re.IGNORECASE)

STOPWORDS = {
    "the", "a", "an", "of", "in", "on", "for", "and", "or", "to", "is", "are", "was",
    "were", "what", "which", "who", "how", "does", "do", "did", "with", "by", "at",
    "from", "as", "that", "this", "it", "its", "be", "been", "about", "into", "than",
    "there", "their", "can", "could", "would", "should", "show", "shows", "explain",
    "tell", "me", "please", "according", "document", "pdf", "page",
}


def detect_page(text: str) -> int | None:
    """Best-effort page attribution for a chunk (text markers win over visuals)."""
    match = _PAGE_RE.search(text) or _VISUAL_RE.search(text)
    return int(match.group(1)) if match else None


class RagEngine:
    """Holds the single shared document index for this process (as original)."""

    def __init__(self, embeddings: Any, settings: Settings):
        self.embeddings = embeddings
        self.settings = settings
        self.faiss = None
        self.bm25 = None
        self.documents: list[Document] = []
        self._llm = None

    # -- lifecycle -------------------------------------------------------
    @property
    def ready(self) -> bool:
        return self.faiss is not None

    def index(self, documents: list[Document]) -> None:
        from langchain_community.retrievers import BM25Retriever
        from langchain_community.vectorstores import FAISS

        if not documents:
            raise ValueError("No text could be extracted from this document.")

        self.faiss = FAISS.from_documents(documents, self.embeddings)
        self.faiss.save_local(str(self.settings.vectorstore_dir))

        self.documents = list(documents)
        self.bm25 = BM25Retriever.from_documents(self.documents)
        self.bm25.k = self.settings.retrieval_k
        logger.info("Indexed %s chunks (FAISS + BM25).", len(documents))

    def load_from_disk(self) -> bool:
        from langchain_community.retrievers import BM25Retriever
        from langchain_community.vectorstores import FAISS

        path = self.settings.vectorstore_dir
        if not path.exists():
            return False
        try:
            self.faiss = FAISS.load_local(str(path), self.embeddings, allow_dangerous_deserialization=True)
            docs = list(self.faiss.docstore._dict.values())  # noqa: SLF001 - original approach
            if docs:
                self.documents = docs
                self.bm25 = BM25Retriever.from_documents(docs)
                self.bm25.k = self.settings.retrieval_k
            logger.info("Loaded persisted index with %s chunks.", len(docs))
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not load persisted index: %s", exc)
            self.faiss = None
            return False

    def clear(self) -> None:
        self.faiss = None
        self.bm25 = None
        self.documents = []

    # -- retrieval -------------------------------------------------------
    def retrieve(self, query: str, k: int | None = None) -> list[Document]:
        k = k or self.settings.retrieval_k
        if self.faiss is None:
            return []
        faiss_retriever = self.faiss.as_retriever(search_kwargs={"k": k})
        if self.bm25 is None:
            return list(faiss_retriever.invoke(query))

        from langchain_classic.retrievers import EnsembleRetriever

        ensemble = EnsembleRetriever(
            retrievers=[faiss_retriever, self.bm25],
            weights=[self.settings.faiss_weight, self.settings.bm25_weight],
        )
        results = list(ensemble.invoke(query))
        # EnsembleRetriever can return duplicates when both rankers agree.
        seen: set[str] = set()
        unique: list[Document] = []
        for doc in results:
            key = doc.page_content[:180]
            if key not in seen:
                seen.add(key)
                unique.append(doc)
        return unique[:k]

    # -- generation ------------------------------------------------------
    def _get_llm(self):
        if self._llm is None:
            from langchain_groq import ChatGroq

            self._llm = ChatGroq(
                model=self.settings.answer_model,
                temperature=self.settings.answer_temperature,
                api_key=self.settings.groq_api_key,
            )
        return self._llm

    def _format_history(self, history: list[dict]) -> str:
        lines = []
        for msg in history[-self.settings.history_turns * 2:]:
            role = "User" if msg.get("role") == "user" else "AI"
            content = str(msg.get("content", "")).replace("{", "(").replace("}", ")")
            lines.append(f"{role}: {content}")
        return "\n".join(lines)

    def answer(self, question: str, history: list[dict]) -> AnswerResult:
        if not self.ready:
            raise RuntimeError("No document is indexed yet.")

        docs = self.retrieve(question)
        chunks = [
            RetrievedChunk(
                index=i,
                text=d.page_content,
                page=detect_page(d.page_content),
                visual=bool(_VISUAL_RE.search(d.page_content)),
            )
            for i, d in enumerate(docs)
        ]

        if not self.settings.has_answer_key:
            return AnswerResult(
                answer=self._extractive_answer(question, chunks),
                mode="demo",
                chunks=chunks,
                model=None,
                warnings=["GROQ_API_KEY not set — returned retrieved passages instead of a generated answer."],
            )

        from langchain_classic.chains import create_retrieval_chain
        from langchain_classic.chains.combine_documents import create_stuff_documents_chain

        prompt = PromptTemplate(
            input_variables=["context", "input"],
            template=PROMPT_TEMPLATE,
            partial_variables={"history": self._format_history(history)},
        )
        chain = create_retrieval_chain(
            self._retriever(), create_stuff_documents_chain(self._get_llm(), prompt)
        )
        response = chain.invoke({"input": question})
        return AnswerResult(
            answer=response["answer"],
            mode="llm",
            chunks=chunks,
            model=self.settings.answer_model,
            warnings=[],
        )

    def _retriever(self):
        from langchain_classic.retrievers import EnsembleRetriever

        faiss_retriever = self.faiss.as_retriever(search_kwargs={"k": self.settings.retrieval_k})
        if self.bm25 is None:
            return faiss_retriever
        return EnsembleRetriever(
            retrievers=[faiss_retriever, self.bm25],
            weights=[self.settings.faiss_weight, self.settings.bm25_weight],
        )

    # -- transparent offline fallback ------------------------------------
    @staticmethod
    def _extractive_answer(question: str, chunks: list[RetrievedChunk]) -> str:
        """No-LLM fallback: returns the most relevant sentences, clearly labelled."""
        if not chunks:
            return (
                "**No matching passages were found for this question.**\n\n"
                "> Demo mode is active because no `GROQ_API_KEY` is configured, so the "
                "assistant is showing retrieved passages rather than generating an answer."
            )

        terms = [t for t in re.findall(r"[a-zA-Z0-9%$.]+", question.lower()) if t not in STOPWORDS and len(t) > 2]
        scored: list[tuple[float, str]] = []
        for chunk in chunks[:4]:
            for sentence in re.split(r"(?<=[.!?])\s+", chunk.text.replace("\n", " ")):
                sentence = sentence.strip()
                if len(sentence) < 40:
                    continue
                score = sum(sentence.lower().count(term) for term in terms)
                if score:
                    scored.append((score, sentence))
        scored.sort(key=lambda s: s[0], reverse=True)
        best = [s for _, s in scored[:6]]

        lines = ["**Retrieved passages (offline demo mode)**", ""]
        if best:
            lines.append("The most relevant sentences from your document:")
            lines.append("")
            lines.extend(f"- {s}" for s in best)
            lines.append("")
        lines.append("> No answer was generated: `GROQ_API_KEY` is not configured. "
                     "Add your keys to `.env` to enable Groq-generated, document-grounded answers.")
        return "\n".join(lines)


def build_embeddings(settings: Settings):
    import os

    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    from langchain_huggingface import HuggingFaceEmbeddings

    logger.info("Loading embedding model %s …", settings.embedding_model)
    embeddings = HuggingFaceEmbeddings(model_name=settings.embedding_model)
    logger.info("Embedding model ready.")
    return embeddings
