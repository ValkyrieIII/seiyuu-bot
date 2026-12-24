#!/usr/bin/env python3
"""存量声优图片压缩并迁移到 Cloudflare R2（幂等、支持断点续传与 --dry-run）。

用法示例：
  # 1. 先演练前 20 张（不上传、不改库）
  python scripts/migrate_images_to_r2.py --dry-run --limit 20

  # 2. 实际迁移前 10 张抽样验收
  python scripts/migrate_images_to_r2.py --limit 10

  # 3. 全量迁移（自动跳过已回写 storage_key 的记录）
  python scripts/migrate_images_to_r2.py
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import hashlib
import io
import mimetypes
from pathlib import Path
import sys
from typing import Optional, Tuple

from PIL import Image as PILImage, ImageOps

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = PROJECT_ROOT / "backend"
for _p in (str(PROJECT_ROOT), str(BACKEND_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from bot.config import settings
from bot.storage import StorageBackend, get_storage

PASSTHROUGH_EXTS = {".gif", ".mp4", ".webm"}
CONVERTIBLE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


@dataclass
class PreparedMedia:
    main_bytes: bytes
    main_ext: str
    main_content_type: str
    thumb_bytes: Optional[bytes]
    thumb_content_type: str
    sha256_hex: str


def prepare_media_bytes(
    raw_bytes: bytes,
    original_ext: str,
    *,
    max_edge: int = 2048,
    quality: int = 85,
    thumb_edge: int = 400,
    thumb_quality: int = 80,
) -> PreparedMedia:
    """将静态图片转为 WebP 原图 + 缩略图；GIF/MP4 原样直传保留动效。"""
    ext = (original_ext or "").lower()
    digest = hashlib.sha256(raw_bytes).hexdigest()

    if ext in PASSTHROUGH_EXTS or ext not in CONVERTIBLE_EXTS:
        ctype = mimetypes.types_map.get(ext, "application/octet-stream")
        return PreparedMedia(
            main_bytes=raw_bytes,
            main_ext=ext or ".bin",
            main_content_type=ctype,
            thumb_bytes=None,
            thumb_content_type="image/webp",
            sha256_hex=digest,
        )

    with PILImage.open(io.BytesIO(raw_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA" if "A" in img.getbands() else "RGB")

        main_img = img.copy()
        main_img.thumbnail((max_edge, max_edge), PILImage.Resampling.LANCZOS)
        main_buf = io.BytesIO()
        main_img.save(main_buf, format="WEBP", quality=quality, method=6)
        main_bytes = main_buf.getvalue()

        thumb_img = img.copy()
        thumb_img.thumbnail((thumb_edge, thumb_edge), PILImage.Resampling.LANCZOS)
        thumb_buf = io.BytesIO()
        thumb_img.save(thumb_buf, format="WEBP", quality=thumb_quality, method=6)
        thumb_bytes = thumb_buf.getvalue()

    return PreparedMedia(
        main_bytes=main_bytes,
        main_ext=".webp",
        main_content_type="image/webp",
        thumb_bytes=thumb_bytes,
        thumb_content_type="image/webp",
        sha256_hex=digest,
    )


def build_object_keys(actor_name: str, media: PreparedMedia) -> Tuple[str, Optional[str]]:
    """生成规范化的原图与缩略图相对 Object Key。"""
    safe_actor = actor_name.strip().replace("\\", "/").strip("/")
    short_hash = media.sha256_hex[:16]
    main_key = f"images/{safe_actor}/{short_hash}{media.main_ext}"
    thumb_key = f"thumbs/{safe_actor}/{short_hash}.webp" if media.thumb_bytes else None
    return main_key, thumb_key


def resolve_local_path(image: object, image_root: Path) -> Path:
    path = Path(image.file_path)
    if path.is_file():
        return path
    if not path.is_absolute():
        if path.parts and path.parts[0] == image_root.name:
            candidate = image_root.joinpath(*path.parts[1:])
        else:
            candidate = image_root / path
        if candidate.is_file():
            return candidate
    # 兜底：按 /app/images/ 之后的相对路径在 image_root 下查找
    raw_norm = str(image.file_path).replace("\\", "/")
    marker = "/images/"
    if marker in raw_norm:
        rel = raw_norm.split(marker, 1)[1]
        candidate = image_root / rel
        if candidate.is_file():
            return candidate
    return path


def migrate(
    *,
    dry_run: bool = False,
    limit: Optional[int] = None,
    force: bool = False,
    workers: int = 1,
    skip_head: bool = False,
    image_root: Optional[Path] = None,
    storage: Optional[StorageBackend] = None,
) -> dict:
    root = image_root or Path(settings.image_folder)
    backend = storage if (storage is not None or dry_run) else get_storage()

    stats = {
        "scanned": 0,
        "skipped_already_migrated": 0,
        "missing_local_file": 0,
        "uploaded": 0,
        "reused_existing_object": 0,
        "failed": 0,
        "raw_bytes": 0,
        "output_bytes": 0,
    }

    from bot.plugins.voice_actor.models import Image, VoiceActor, get_session

    session = get_session()
    try:
        query = (
            session.query(Image.id, Image.file_path, Image.storage_key, VoiceActor.name)
            .join(VoiceActor, VoiceActor.id == Image.voice_actor_id)
            .order_by(Image.id.asc())
        )
        if not force:
            query = query.filter((Image.storage_key.is_(None)) | (Image.storage_key == ""))
        if limit is not None and limit > 0:
            query = query.limit(limit)
        rows = query.all()
    finally:
        session.close()

    total_rows = len(rows)

    def _process_one(row):
        img_id, file_path, existing_key, actor_name = row
        if not force and existing_key:
            return ("skipped", img_id, None)
        local_path = resolve_local_path(argparse.Namespace(file_path=file_path), root)
        if not local_path.is_file():
            return ("missing", img_id, str(local_path))

        raw_bytes = local_path.read_bytes()
        media = prepare_media_bytes(raw_bytes, local_path.suffix)
        main_key, thumb_key = build_object_keys(actor_name, media)
        out_len = len(media.main_bytes) + len(media.thumb_bytes or b"")

        if dry_run:
            return (
                "dry",
                img_id,
                (local_path.name, len(raw_bytes), len(media.main_bytes), out_len, main_key, thumb_key),
            )

        assert backend is not None
        reused = False
        if not skip_head and backend.head_object(main_key) is not None:
            reused = True
        else:
            backend.put_object(main_key, media.main_bytes, content_type=media.main_content_type)

        if thumb_key and media.thumb_bytes:
            if skip_head or backend.head_object(thumb_key) is None:
                backend.put_object(thumb_key, media.thumb_bytes, content_type=media.thumb_content_type)

        size_kb = max(1, len(media.main_bytes) // 1024)
        return (
            "ok",
            img_id,
            (reused, len(raw_bytes), out_len, main_key, thumb_key, size_kb),
        )

    def _apply_result(kind, img_id, payload):
        stats["scanned"] += 1
        if kind == "skipped":
            stats["skipped_already_migrated"] += 1
        elif kind == "missing":
            stats["missing_local_file"] += 1
            print(f"[MISSING] id={img_id} path={payload}", flush=True)
        elif kind == "dry":
            fname, raw_len, main_len, out_len, main_key, _ = payload
            stats["raw_bytes"] += raw_len
            stats["output_bytes"] += out_len
            stats["uploaded"] += 1
            print(f"[DRY-RUN] id={img_id} {fname} ({raw_len//1024}KB -> {main_len//1024}KB) => {main_key}", flush=True)
        elif kind == "ok":
            reused, raw_len, out_len, main_key, thumb_key, size_kb = payload
            stats["raw_bytes"] += raw_len
            stats["output_bytes"] += out_len
            if reused:
                stats["reused_existing_object"] += 1
            else:
                stats["uploaded"] += 1
            s = get_session()
            try:
                s.query(Image).filter(Image.id == img_id).update(
                    {"storage_key": main_key, "thumb_key": thumb_key, "size_kb": size_kb}
                )
                s.commit()
            finally:
                s.close()

        if stats["scanned"] % 50 == 0 or stats["scanned"] == total_rows:
            print(
                f"[PROGRESS] {stats['scanned']}/{total_rows} uploaded={stats['uploaded']} "
                f"reused={stats['reused_existing_object']} missing={stats['missing_local_file']} "
                f"failed={stats['failed']}",
                flush=True,
            )

    if workers <= 1:
        for row in rows:
            try:
                kind, img_id, payload = _process_one(row)
                _apply_result(kind, img_id, payload)
            except Exception as exc:
                stats["scanned"] += 1
                stats["failed"] += 1
                print(f"[ERROR] id={row[0]}: {exc}", flush=True)
    else:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            future_map = {pool.submit(_process_one, row): row[0] for row in rows}
            for fut in as_completed(future_map):
                img_id = future_map[fut]
                try:
                    kind, rid, payload = fut.result()
                    _apply_result(kind, rid, payload)
                except Exception as exc:
                    stats["scanned"] += 1
                    stats["failed"] += 1
                    print(f"[ERROR] id={img_id}: {exc}", flush=True)

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="将存量声优图片压缩并迁移至 Cloudflare R2")
    parser.add_argument("--dry-run", action="store_true", help="仅统计压缩效果与目标 key，不上传也不改库")
    parser.add_argument("--limit", type=int, default=None, help="最多处理前 N 条记录（便于抽样测试）")
    parser.add_argument("--force", action="store_true", help="强制重新处理已有 storage_key 的记录")
    parser.add_argument("--workers", type=int, default=6, help="并发压图与上传线程数（默认 6）")
    parser.add_argument("--skip-head", action="store_true", help="跳过上传前 head_object 检查以提速（适合首次全量迁移）")
    parser.add_argument("--image-root", type=str, default=None, help="覆盖本地图片根目录")
    args = parser.parse_args()

    stats = migrate(
        dry_run=args.dry_run,
        limit=args.limit,
        force=args.force,
        workers=max(1, args.workers),
        skip_head=args.skip_head,
        image_root=Path(args.image_root) if args.image_root else None,
    )
    raw_mb = stats["raw_bytes"] / (1024 * 1024)
    out_mb = stats["output_bytes"] / (1024 * 1024)
    saved_pct = (1 - out_mb / raw_mb) * 100 if raw_mb > 0 else 0.0
    print(
        f"\n迁移完成: scanned={stats['scanned']} uploaded={stats['uploaded']} "
        f"reused={stats['reused_existing_object']} missing={stats['missing_local_file']} "
        f"failed={stats['failed']} | 体积: {raw_mb:.2f}MB -> {out_mb:.2f}MB (节省 {saved_pct:.1f}%)"
    )
    return 1 if stats["failed"] > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
