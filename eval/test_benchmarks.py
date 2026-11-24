from eval.run_benchmarks import (
    deterministic_mock_embeddings,
    format_ascii_table,
    format_markdown_table,
    run_benchmark_cli,
)


def test_deterministic_mock_embeddings_normalized():
    vecs = deterministic_mock_embeddings(["Tenant shall pay initial rent", "Structural repairs to roof"])
    assert len(vecs) == 2
    assert len(vecs[0]) == 256
    assert abs(sum(x * x for x in vecs[0]) - 1.0) < 1e-6


def test_run_benchmarks_sample_leases_markdown():
    summary = run_benchmark_cli(["--dataset", "sample_leases/", "--format", "markdown"])
    assert len(summary) == 3
    by_name = {s["strategy"]: s for s in summary}
    assert by_name["Structural (Clause-Boundary)"]["docs"] == 3
    for row in summary:
        assert 0.0 <= float(row["recall_at_1"]) <= 1.0
        assert 0.0 <= float(row["recall_at_3"]) <= 1.0
        assert float(row["recall_at_3"]) >= float(row["recall_at_1"])

    md = format_markdown_table(summary)
    assert "| Strategy |" in md
    ascii_tbl = format_ascii_table(summary)
    assert "+-" in ascii_tbl
