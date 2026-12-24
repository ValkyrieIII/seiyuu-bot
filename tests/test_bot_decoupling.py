import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import Mock

import pytest


BOT = Path(__file__).resolve().parents[1] / "backend" / "bot"


def load_module(monkeypatch, name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, name, module)
    spec.loader.exec_module(module)
    return module


def test_bot_entrypoint_leaves_admin_routes_to_go():
    source = (BOT / "main.py").read_text(encoding="utf-8")
    assert "bot.admin" not in source
    assert "register_admin_routes" not in source
    assert "register_health_route(driver)" in source
    assert "register_observability_hooks(driver)" in source


@pytest.mark.parametrize("env, storage, enabled", [
    ("development", "local", True),
    ("test", "s3", False),
    ("production", "local", False),
    ("production", "s3", False),
])
def test_voice_actor_scan_and_watcher(monkeypatch, env, storage, enabled):
    settings = SimpleNamespace(app_env=env, storage_backend=storage)
    monkeypatch.setitem(sys.modules, "bot.config", SimpleNamespace(settings=settings))
    monitor = Mock()
    utils = Mock()
    monkeypatch.setitem(sys.modules, "bot.monitor", monitor)
    monkeypatch.setitem(sys.modules, "isolated_voice.models", Mock())
    monkeypatch.setitem(sys.modules, "isolated_voice.utils", utils)
    monkeypatch.setitem(sys.modules, "isolated_voice.handlers", Mock())
    # 同步执行线程目标，避免断言与后台任务竞争。
    thread = Mock(side_effect=lambda target, **kwargs: SimpleNamespace(start=target))
    monkeypatch.setattr("threading.Thread", thread)
    load_module(monkeypatch, "isolated_voice", BOT / "plugins/voice_actor/__init__.py")

    assert thread.call_count == int(enabled)
    assert utils.scan_image_records.call_count == int(enabled)
    assert monitor.start_image_watcher.call_count == int(enabled)


@pytest.mark.parametrize("plugin", ["voice_actor", "mention_command"])
@pytest.mark.parametrize("env", ["production", "development", "test"])
def test_schema_creation(monkeypatch, plugin, env):
    settings = SimpleNamespace(app_env=env, db_url="mysql+pymysql://localhost/test")
    monkeypatch.setitem(sys.modules, "bot.config", SimpleNamespace(settings=settings))
    models = load_module(monkeypatch, "isolated_models", BOT / "plugins" / plugin / "models.py")
    create_all = Mock()
    monkeypatch.setattr(models.Base.metadata, "create_all", create_all)
    if plugin == "voice_actor":
        monkeypatch.setattr(models, "get_session", Mock())

    models.init_db()
    if env == "production":
        create_all.assert_not_called()
    else:
        create_all.assert_called_once_with(bind=models.engine)
