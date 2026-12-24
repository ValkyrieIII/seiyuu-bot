from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]


def test_frontend_unknown_status_is_not_success():
    source = (PROJECT_ROOT / "frontend/src/Dashboard.tsx").read_text(encoding="utf-8")
    label_fn = source.split("function statusShortLabel", 1)[1].split("\n}\n", 1)[0]
    assert "return 'OK'" in label_fn
    assert "return key.slice(0, 4).toUpperCase()" in label_fn
    assert "const ok = l.status === 'success'" in source
