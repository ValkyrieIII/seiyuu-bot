"""统一图片对象存储抽象层（支持本地目录与 S3 / Cloudflare R2）。"""

from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import quote

from bot.config import Settings, settings


def normalize_object_key(key: str) -> str:
    """规范化对象相对路径，去除前导斜杠并统一使用正斜杠。"""
    cleaned = str(key or "").replace("\\", "/").strip().lstrip("/")
    if not cleaned:
        raise ValueError("object key cannot be empty")
    parts = [part for part in cleaned.split("/") if part not in ("", ".")]
    if any(part == ".." for part in parts):
        raise ValueError(f"invalid object key: {key}")
    return "/".join(parts)


def build_public_url(base_url: str, key: str) -> str:
    """拼接公网访问 URL，并对非 ASCII 字符（如中文声优名）做安全路径编码。"""
    base = (base_url or "").strip().rstrip("/")
    if not base:
        raise ValueError("public base url is not configured")
    norm_key = normalize_object_key(key)
    encoded_key = quote(norm_key, safe="/-_.~")
    return f"{base}/{encoded_key}"


class StorageBackend(ABC):
    """存储后端统一接口。"""

    @abstractmethod
    def put_object(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        """写入对象并返回规范化后的 object key。"""

    @abstractmethod
    def delete_object(self, key: str) -> None:
        """删除对象（不存在时幂等忽略）。"""

    @abstractmethod
    def head_object(self, key: str) -> Optional[Dict[str, Any]]:
        """查询对象元信息（存在返回 dict，不存在返回 None）。"""

    @abstractmethod
    def get_public_url(self, key: str) -> str:
        """返回对象的公网访问 URL（或本地相对访问路径）。"""

    @abstractmethod
    def generate_presigned_put(
        self,
        key: str,
        content_type: str,
        expires_in: int = 300,
    ) -> str:
        """生成临时直传 PUT URL（仅对象存储后端支持）。"""


class LocalStorage(StorageBackend):
    """开发环境或单机回退使用的本地文件系统存储。"""

    def __init__(self, root_dir: str, public_base_url: str = ""):
        self.root = Path(root_dir)
        self.public_base_url = public_base_url.strip().rstrip("/")

    def _resolve(self, key: str) -> Path:
        norm = normalize_object_key(key)
        return self.root / norm

    def put_object(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        norm = normalize_object_key(key)
        dest = self.root / norm
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return norm

    def delete_object(self, key: str) -> None:
        dest = self._resolve(key)
        if dest.is_file():
            dest.unlink()

    def head_object(self, key: str) -> Optional[Dict[str, Any]]:
        dest = self._resolve(key)
        if not dest.is_file():
            return None
        stat = dest.stat()
        return {"content_length": stat.st_size, "key": normalize_object_key(key)}

    def get_public_url(self, key: str) -> str:
        norm = normalize_object_key(key)
        if self.public_base_url:
            return build_public_url(self.public_base_url, norm)
        return f"/{quote(norm, safe='/-_.~')}"

    def generate_presigned_put(
        self,
        key: str,
        content_type: str,
        expires_in: int = 300,
    ) -> str:
        raise NotImplementedError("LocalStorage does not support presigned PUT URLs")


class S3Storage(StorageBackend):
    """兼容 Cloudflare R2 / AWS S3 / MinIO 的对象存储后端。"""

    def __init__(
        self,
        *,
        endpoint_url: str,
        bucket: str,
        access_key_id: str,
        secret_access_key: str,
        public_base_url: str,
        region_name: str = "auto",
        client: Any = None,
    ):
        self.endpoint_url = endpoint_url.strip()
        self.bucket = bucket.strip()
        self.public_base_url = public_base_url.strip().rstrip("/")
        if client is not None:
            self._client = client
        else:
            import boto3
            from botocore.config import Config

            self._client = boto3.client(
                "s3",
                endpoint_url=self.endpoint_url,
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                region_name=region_name or "auto",
                config=Config(signature_version="s3v4"),
            )

    def put_object(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        norm = normalize_object_key(key)
        self._client.put_object(
            Bucket=self.bucket,
            Key=norm,
            Body=data,
            ContentType=content_type,
        )
        return norm

    def delete_object(self, key: str) -> None:
        norm = normalize_object_key(key)
        self._client.delete_object(Bucket=self.bucket, Key=norm)

    def head_object(self, key: str) -> Optional[Dict[str, Any]]:
        norm = normalize_object_key(key)
        try:
            resp = self._client.head_object(Bucket=self.bucket, Key=norm)
        except Exception as exc:
            response = getattr(exc, "response", None) or {}
            code = str(response.get("Error", {}).get("Code", ""))
            status = response.get("ResponseMetadata", {}).get("HTTPStatusCode")
            if code in {"404", "NoSuchKey", "NotFound"} or status == 404:
                return None
            raise
        return {
            "content_length": resp.get("ContentLength", 0),
            "content_type": resp.get("ContentType", ""),
            "etag": str(resp.get("ETag", "")).strip('"'),
            "key": norm,
        }

    def get_public_url(self, key: str) -> str:
        return build_public_url(self.public_base_url, key)

    def generate_presigned_put(
        self,
        key: str,
        content_type: str,
        expires_in: int = 300,
    ) -> str:
        norm = normalize_object_key(key)
        return self._client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": self.bucket,
                "Key": norm,
                "ContentType": content_type,
            },
            ExpiresIn=expires_in,
        )


def get_storage(cfg: Optional[Settings] = None) -> StorageBackend:
    """根据运行配置创建对应的存储后端实例。"""
    active = cfg or settings
    if active.storage_backend == "s3":
        return S3Storage(
            endpoint_url=active.r2_endpoint,
            bucket=active.r2_bucket,
            access_key_id=active.r2_access_key_id,
            secret_access_key=active.r2_secret_access_key,
            public_base_url=active.r2_public_base_url,
            region_name=active.r2_region,
        )
    return LocalStorage(
        root_dir=active.image_folder,
        public_base_url=active.r2_public_base_url,
    )


def resolve_image_public_url(image: Any, cfg: Optional[Settings] = None) -> Optional[str]:
    """当图片具备 storage_key 且配置了公网图床基址时，返回可直接拉取的 HTTPS URL。"""
    active = cfg or settings
    key = getattr(image, "storage_key", None)
    base = (active.r2_public_base_url or "").strip()
    if not key or not base:
        return None
    return build_public_url(base, key)


def resolve_thumb_public_url(image: Any, cfg: Optional[Settings] = None) -> Optional[str]:
    """优先返回缩略图公网 URL，缺失时回退原图公网 URL。"""
    active = cfg or settings
    base = (active.r2_public_base_url or "").strip()
    if not base:
        return None
    thumb_key = getattr(image, "thumb_key", None)
    if thumb_key:
        return build_public_url(base, thumb_key)
    return resolve_image_public_url(image, active)
