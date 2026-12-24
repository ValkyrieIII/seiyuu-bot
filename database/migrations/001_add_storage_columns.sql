-- Milestone 1: 为 images 表幂等新增对象存储与审核状态字段（兼容 MySQL 8.0）
-- 可安全重复执行，不破坏现有 file_path 字段与历史数据。

DROP PROCEDURE IF EXISTS migrate_v2_m1_images;

DELIMITER $$
CREATE PROCEDURE migrate_v2_m1_images()
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND COLUMN_NAME = 'storage_key'
    ) THEN
        ALTER TABLE images
            ADD COLUMN storage_key VARCHAR(512) NULL COMMENT '对象存储相对路径（不含域名）' AFTER file_path;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND COLUMN_NAME = 'thumb_key'
    ) THEN
        ALTER TABLE images
            ADD COLUMN thumb_key VARCHAR(512) NULL COMMENT '缩略图相对路径（不含域名）' AFTER storage_key;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND COLUMN_NAME = 'status'
    ) THEN
        ALTER TABLE images
            ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT '审核状态（active/pending/rejected）' AFTER is_active;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND COLUMN_NAME = 'uploaded_by'
    ) THEN
        ALTER TABLE images
            ADD COLUMN uploaded_by BIGINT NULL COMMENT '上传者用户ID' AFTER status;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND INDEX_NAME = 'idx_images_status'
    ) THEN
        ALTER TABLE images ADD INDEX idx_images_status (status);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'images'
          AND INDEX_NAME = 'idx_images_storage_key'
    ) THEN
        ALTER TABLE images ADD INDEX idx_images_storage_key (storage_key(255));
    END IF;
END$$
DELIMITER ;

CALL migrate_v2_m1_images();
DROP PROCEDURE IF EXISTS migrate_v2_m1_images;
