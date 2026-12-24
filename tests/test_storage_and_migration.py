"""Milestone 1 单元测试：StorageBackend、配置校验、公网 URL 编码及迁移压图逻辑。"""

import io
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import MagicMock

from PIL import Image as PILImage
from pydantic import ValidationError
import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = PROJECT_ROOT / "backend"
SCRIPTS_ROOT = PROJECT_ROOT / "scripts"
sys.path.insert(0, str(BACKEND_ROOT))
sys.path.insert(0, str(SCRIPTS_ROOT))

from bot.config import Settings
from bot.storage import (
    LocalStorage,
    S3Storage,
    build_public_url,
    get_storage,
    normalize_object_key,
    resolve_image_public_url,
    resolve_thumb_public_url,
)
from migrate_images_to_r2 import build_object_keys, prepare_media_bytes


def test_normalize_object_key_and_public_url_encoding():
    assert normalize_object_key("/images\\冈田梦以/001.webp") == "images/冈田梦以/001.webp"

    url = build_public_url("https://pub-demo.r2.dev/", "images/冈田梦以/001.webp")
    assert url.startswith("https://pub-demo.r2.dev/images/")
    assert "冈田梦以" not in url  # 必须已做安全百分号编码
    assert url.endswith("/001.webp")

    with pytest.raises(ValueError):
        normalize_object_key("../secret.txt")


def test_local_storage_roundtrip(tmp_path):
    store = LocalStorage(str(tmp_path), public_base_url="https://cdn.example.com")
    key = store.put_object("images/actor/a.webp", b"hello-webp", "image/webp")
    assert key == "images/actor/a.webp"
    assert store.head_object(key)["content_length"] == 10
    assert store.get_public_url(key) == "https://cdn.example.com/images/actor/a.webp"

    store.delete_object(key)
    assert store.head_object(key) is None


def test_s3_storage_with_mock_client():
    mock_client = MagicMock()
    mock_client.head_object.return_value = {
        "ContentLength": 1234,
        "ContentType": "image/webp",
        "ETag": '"abc123"',
    }
    mock_client.generate_presigned_url.return_value = "https://r2.signed.example/put"

    store = S3Storage(
        endpoint_url="https://acc.r2.cloudflarestorage.com",
        bucket="seiyuu-images",
        access_key_id="ak",
        secret_access_key="sk",
        public_base_url="https://pub-demo.r2.dev",
        client=mock_client,
    )

    store.put_object("images/a.webp", b"payload", "image/webp")
    mock_client.put_object.assert_called_once_with(
        Bucket="seiyuu-images",
        Key="images/a.webp",
        Body=b"payload",
        ContentType="image/webp",
    )

    meta = store.head_object("images/a.webp")
    assert meta == {
        "content_length": 1234,
        "content_type": "image/webp",
        "etag": "abc123",
        "key": "images/a.webp",
    }

    signed = store.generate_presigned_put("images/a.webp", "image/webp", expires_in=300)
    assert signed == "https://r2.signed.example/put"

    store.delete_object("images/a.webp")
    mock_client.delete_object.assert_called_once_with(Bucket="seiyuu-images", Key="images/a.webp")


def test_resolve_image_and_thumb_public_url():
    cfg = Settings(_env_file=None, r2_public_base_url="https://pub-demo.r2.dev")
    img = SimpleNamespace(
        storage_key="images/理名/abc.webp",
        thumb_key="thumbs/理名/abc.webp",
    )
    assert resolve_image_public_url(img, cfg).endswith("/abc.webp")
    assert "/thumbs/" in resolve_thumb_public_url(img, cfg)

    img_no_thumb = SimpleNamespace(storage_key="images/理名/abc.webp", thumb_key=None)
    assert resolve_thumb_public_url(img_no_thumb, cfg) == resolve_image_public_url(img_no_thumb, cfg)

    cfg_empty = Settings(_env_file=None, r2_public_base_url="")
    assert resolve_image_public_url(img, cfg_empty) is None


def test_production_s3_settings_validation():
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            bot_platform="qq_official",
            qq_app_id="12345",
            qq_app_secret="prod-secret",
            db_password="prod-db-password",
            storage_backend="s3",
            r2_endpoint="",
        )

    valid = Settings(
        _env_file=None,
        app_env="production",
        bot_platform="qq_official",
        qq_app_id="12345",
        qq_app_secret="prod-secret",
        db_password="prod-db-password",
        storage_backend="s3",
        r2_endpoint="https://acc.r2.cloudflarestorage.com",
        r2_bucket="seiyuu-images",
        r2_access_key_id="real-ak",
        r2_secret_access_key="real-sk",
        r2_public_base_url="https://pub-demo.r2.dev",
    )
    assert valid.storage_backend == "s3"
    assert isinstance(get_storage(Settings(_env_file=None)), LocalStorage)


def test_prepare_media_bytes_converts_png_and_preserves_gif():
    buf = io.BytesIO()
    PILImage.new("RGB", (1200, 800), color=(120, 180, 220)).save(buf, format="PNG")
    png_bytes = buf.getvalue()

    media = prepare_media_bytes(png_bytes, ".png")
    assert media.main_ext == ".webp"
    assert media.main_content_type == "image/webp"
    assert media.thumb_bytes is not None
    main_key, thumb_key = build_object_keys("冈田梦以", media)
    assert main_key.startswith("images/冈田梦以/") and main_key.endswith(".webp")
    assert thumb_key.startswith("thumbs/冈田梦以/") and thumb_key.endswith(".webp")

    gif_raw = b"GIF89a-dummy-animation"
    gif_media = prepare_media_bytes(gif_raw, ".gif")
    assert gif_media.main_bytes == gif_raw
    assert gif_media.main_ext == ".gif"
    assert gif_media.thumb_bytes is None
