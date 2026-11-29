"""Standalone CLI benchmark runner for LeaseLogic chunking strategies.

Usage:
    python -m eval.run_benchmarks --dataset sample_leases/
"""

from __future__ import annotations

import argparse
import hashlib
import math
import os
import re
import time
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

try:
    from eval.chunkers import (
        bm25_scores,
        clause_boundary_chunker,
        cosine_similarity,
        fixed_size_chunker,
        get_openai_embeddings,
        reciprocal_rank_fusion,
        semantic_chunker,
    )
except ImportError:  # pragma: no cover
    from chunkers import (
        bm25_scores,
        clause_boundary_chunker,
        cosine_similarity,
        fixed_size_chunker,
        get_openai_embeddings,
        reciprocal_rank_fusion,
        semantic_chunker,
    )

TOKEN_RE = re.compile(r"[a-z0-9]+(?:\.[0-9]+)?")

# Canonical commercial lease retrieval queries paired with expected anchor patterns
DEFAULT_QUERY_PROBES: List[Dict[str, str]] = [
    {"query": "Who is the landlord and tenant leasing the premises?", "pattern": r"(?:tenant|landlord)"},
    {"query": "Where is the leased premises building located?", "pattern": r"(?:premises|floor|street|block)"},
    {"query": "What is the commencement date and expiration term of the lease?", "pattern": r"(?:commencing|expiration|term of this lease)"},
    {"query": "How much is the initial annual or monthly rent payment?", "pattern": r"(?:initial rent|per annum|monthly installments)"},
    {"query": "By what percentage does annual rent escalate?", "pattern": r"(?:anniversary|increase by|escalation)"},
    {"query": "Does the tenant have an early termination break clause?", "pattern": r"(?:break|terminate this lease|prior written notice)"},
    {"query": "How much notice is required for lease renewal options?", "pattern": r"(?:renew|renewal|open market value)"},
    {"query": "Who is responsible for structural repairs to the roof?", "pattern": r"(?:structural repairs|roof|tenantable repair)"},
    {"query": "What is the minimum public liability insurance coverage?", "pattern": r"(?:indemnify|public liability insurance)"},
]


def deterministic_mock_embeddings(texts: Sequence[str], dim: int = 256) -> List[List[float]]:
    """Generate deterministic L2-normalized hashed bag-of-ngrams + token embeddings offline."""
    vectors: List[List[float]] = []
    for text in texts:
        vec = [0.0] * dim
        lowered = text.lower()
        tokens = TOKEN_RE.findall(lowered)
        # Weight word unigrams + bigrams for semantic topic clustering
        features: List[Tuple[str, float]] = [(tok, 1.5) for tok in tokens]
        for idx in range(len(tokens) - 1):
            features.append((f"{tokens[idx]}_{tokens[idx + 1]}", 1.2))
        # Add character trigrams for morphological matching (e.g. renew/renewal)
        for tok in tokens:
            if len(tok) >= 4:
                for i in range(len(tok) - 2):
                    features.append((f"tri:{tok[i:i+3]}", 0.4))

        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            bucket = int.from_bytes(digest[:4], "little") % dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[bucket] += sign * weight

        norm = math.sqrt(sum(v * v for v in vec))
        if norm > 0:
            vec = [v / norm for v in vec]
        vectors.append(vec)
    return vectors


def extract_text_from_file(path: Path) -> str:
    """Read lease text from .txt, .md, or .pdf files."""
    suffix = path.suffix.lower()
    if suffix in {".txt", ".md"}:
        return path.read_text(encoding="utf-8", errors="ignore")
    if suffix == ".pdf":
        import pypdf

        reader = pypdf.PdfReader(str(path))
        return "\n".join((page.extract_text() or "") for page in reader.pages)
    return ""


def load_dataset_documents(dataset_path: str | Path) -> List[Tuple[str, str]]:
    """Load all supported lease documents from a directory or single file."""
    target = Path(dataset_path)
    if not target.exists():
        repo_relative = Path(__file__).resolve().parent.parent / dataset_path
        if repo_relative.exists():
            target = repo_relative
        else:
            raise FileNotFoundError(f"Dataset path does not exist: {target}")

    files = [target] if target.is_file() else sorted(
        p for p in target.iterdir() if p.is_file() and p.suffix.lower() in {".pdf", ".txt", ".md"}
    )
    docs: List[Tuple[str, str]] = []
    for fpath in files:
        text = extract_text_from_file(fpath).strip()
        if text:
            docs.append((fpath.name, text))
    if not docs:
        raise ValueError(f"No readable .pdf/.txt/.md documents found in {target}")
    return docs


def evaluate_document(
    doc_name: str,
    text: str,
    embed_fn: Callable[[Sequence[str]], List[List[float]]],
    semantic_threshold: float = 0.25,
) -> List[Dict[str, float | str | int]]:
    """Run fixed, structural, and semantic chunkers on one document and compute Recall@k / MRR."""
    probes = [
        p for p in DEFAULT_QUERY_PROBES if re.search(p["pattern"], text, flags=re.IGNORECASE)
    ]
    if not probes:
        raise ValueError(f"No matching evaluation probes found in document '{doc_name}'.")

    query_texts = [p["query"] for p in probes]
    query_embeddings = embed_fn(query_texts)

    strategies: List[Tuple[str, Callable[[], List[Dict[str, object]]], bool]] = [
        ("Fixed-Size (500/100)", lambda: fixed_size_chunker(text, size=500, overlap=100), False),
        ("Structural (Clause-Boundary)", lambda: clause_boundary_chunker(text), False),
        (
            "Semantic (Cosine Split)",
            lambda: semantic_chunker(text, threshold=semantic_threshold, embed_fn=embed_fn),
            False,
        ),
        ("Hybrid RRF (Clause + BM25/Dense)", lambda: clause_boundary_chunker(text), True),
    ]

    rows: List[Dict[str, float | str | int]] = []
    for strategy_name, chunk_fn, use_hybrid_rrf in strategies:
        t0 = time.perf_counter()
        chunks = chunk_fn()
        chunk_texts = [str(c["text"]) for c in chunks if str(c.get("text", "")).strip()]
        chunk_embeddings = embed_fn(chunk_texts) if chunk_texts else []

        r1 = 0
        r3 = 0
        rr_sum = 0.0
        for q_idx, probe in enumerate(probes):
            q_emb = query_embeddings[q_idx]
            pattern = re.compile(probe["pattern"], flags=re.IGNORECASE)
            if use_hybrid_rrf and chunk_texts:
                dense_ranked = sorted(
                    range(len(chunk_texts)),
                    key=lambda idx: cosine_similarity(q_emb, chunk_embeddings[idx]),
                    reverse=True,
                )
                lexical_scores = bm25_scores(probe["query"], chunk_texts)
                bm25_ranked = sorted(
                    range(len(chunk_texts)),
                    key=lambda idx: lexical_scores[idx],
                    reverse=True,
                )
                fused = reciprocal_rank_fusion([dense_ranked, bm25_ranked], k=60)
                scored = [(score, chunk_texts[idx]) for idx, score in fused]
            else:
                scored = sorted(
                    (
                        (cosine_similarity(q_emb, c_emb), chunk_texts[c_idx])
                        for c_idx, c_emb in enumerate(chunk_embeddings)
                    ),
                    key=lambda item: item[0],
                    reverse=True,
                )
            if scored and pattern.search(scored[0][1]):
                r1 += 1
            if any(pattern.search(item[1]) for item in scored[:3]):
                r3 += 1
            for rank, (_, chunk_txt) in enumerate(scored, start=1):
                if pattern.search(chunk_txt):
                    rr_sum += 1.0 / rank
                    break

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        n = len(probes)
        rows.append(
            {
                "document": doc_name,
                "strategy": strategy_name,
                "chunks": len(chunk_texts),
                "queries": n,
                "recall_at_1": r1 / n,
                "recall_at_3": r3 / n,
                "mrr": rr_sum / n,
                "latency_ms": round(elapsed_ms, 2),
            }
        )
    return rows


def aggregate_metrics(rows: List[Dict[str, float | str | int]]) -> List[Dict[str, float | str | int]]:
    """Aggregate per-document metrics across the dataset by strategy."""
    grouped: Dict[str, List[Dict[str, float | str | int]]] = {}
    for row in rows:
        grouped.setdefault(str(row["strategy"]), []).append(row)

    summary: List[Dict[str, float | str | int]] = []
    for strategy, items in grouped.items():
        total_chunks = sum(int(i["chunks"]) for i in items)
        total_queries = sum(int(i["queries"]) for i in items)
        avg_r1 = sum(float(i["recall_at_1"]) for i in items) / len(items)
        avg_r3 = sum(float(i["recall_at_3"]) for i in items) / len(items)
        avg_mrr = sum(float(i["mrr"]) for i in items) / len(items)
        total_ms = sum(float(i["latency_ms"]) for i in items)
        summary.append(
            {
                "strategy": strategy,
                "docs": len(items),
                "chunks": total_chunks,
                "queries": total_queries,
                "recall_at_1": avg_r1,
                "recall_at_3": avg_r3,
                "mrr": avg_mrr,
                "latency_ms": round(total_ms, 2),
            }
        )
    return summary


def format_markdown_table(summary: List[Dict[str, float | str | int]]) -> str:
    """Format aggregated benchmark results as a Markdown table."""
    lines = [
        "| Strategy | Docs | Chunks | Queries | Recall@1 | Recall@3 | MRR | Latency (ms) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for row in summary:
        lines.append(
            f"| {row['strategy']} | {row['docs']} | {row['chunks']} | {row['queries']} | "
            f"{float(row['recall_at_1']):.2%} | {float(row['recall_at_3']):.2%} | "
            f"{float(row['mrr']):.3f} | {float(row['latency_ms']):.2f} |"
        )
    return "\n".join(lines)


def format_ascii_table(summary: List[Dict[str, float | str | int]]) -> str:
    """Format aggregated benchmark results as an aligned ASCII table."""
    headers = ["Strategy", "Docs", "Chunks", "Queries", "Recall@1", "Recall@3", "MRR", "Latency(ms)"]
    body = [
        [
            str(r["strategy"]),
            str(r["docs"]),
            str(r["chunks"]),
            str(r["queries"]),
            f"{float(r['recall_at_1']):.2%}",
            f"{float(r['recall_at_3']):.2%}",
            f"{float(r['mrr']):.3f}",
            f"{float(r['latency_ms']):.2f}",
        ]
        for r in summary
    ]
    widths = [max(len(h), *(len(row[idx]) for row in body)) for idx, h in enumerate(headers)]
    sep = "+-" + "-+-".join("-" * w for w in widths) + "-+"
    fmt_row = lambda cols: "| " + " | ".join(col.ljust(widths[i]) if i == 0 else col.rjust(widths[i]) for i, col in enumerate(cols)) + " |"
    return "\n".join([sep, fmt_row(headers), sep, *(fmt_row(r) for r in body), sep])


def run_benchmark_cli(argv: Optional[Sequence[str]] = None) -> List[Dict[str, float | str | int]]:
    parser = argparse.ArgumentParser(description="LeaseLogic Offline/Live Chunking Benchmark Runner")
    parser.add_argument("--dataset", default="sample_leases/", help="Path to directory or file of lease documents")
    parser.add_argument("--format", choices=["markdown", "ascii"], default="markdown", help="Output table format")
    parser.add_argument("--live", action="store_true", help="Use live OpenAI embeddings (requires OPENAI_API_KEY)")
    parser.add_argument("--semantic-threshold", type=float, default=0.25, help="Cosine threshold for semantic splitter")
    args = parser.parse_args(argv)

    if args.live:
        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise ValueError("--live requires OPENAI_API_KEY in environment.")
        embed_fn: Callable[[Sequence[str]], List[List[float]]] = lambda texts: get_openai_embeddings(list(texts), api_key) or []
        mode = "live (text-embedding-3-small)"
    else:
        embed_fn = deterministic_mock_embeddings
        mode = "offline (deterministic hashed n-gram embeddings)"

    docs = load_dataset_documents(args.dataset)
    all_rows: List[Dict[str, float | str | int]] = []
    for doc_name, text in docs:
        all_rows.extend(evaluate_document(doc_name, text, embed_fn=embed_fn, semantic_threshold=args.semantic_threshold))

    summary = aggregate_metrics(all_rows)
    print(f"\nLeaseLogic Chunking Benchmark — Mode: {mode} | Dataset: {args.dataset}\n")
    if args.format == "ascii":
        print(format_ascii_table(summary))
    else:
        print(format_markdown_table(summary))
    return summary


if __name__ == "__main__":  # pragma: no cover
    run_benchmark_cli()
