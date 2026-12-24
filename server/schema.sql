CREATE TABLE IF NOT EXISTS prompt_item (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  platform VARCHAR(32) NOT NULL,
  external_id VARCHAR(128) NOT NULL,
  media_type VARCHAR(16) NOT NULL DEFAULT 'image',
  prompt MEDIUMTEXT NOT NULL,
  negative_prompt MEDIUMTEXT NULL,
  model VARCHAR(128) NULL,
  aspect_ratio VARCHAR(16) NULL,
  duration_seconds DECIMAL(8,2) NULL,
  has_audio TINYINT(1) NULL,
  image_path VARCHAR(512) NULL,
  image_width INT NULL,
  image_height INT NULL,
  image_mime VARCHAR(64) NULL,
  video_path VARCHAR(512) NULL,
  video_mime VARCHAR(64) NULL,
  source_url VARCHAR(1024) NULL,
  title VARCHAR(512) NULL,
  author VARCHAR(255) NULL,
  note MEDIUMTEXT NULL,
  tags JSON NULL,
  favorite TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_platform_external (platform, external_id),
  KEY idx_created (created_at),
  KEY idx_media (media_type),
  KEY idx_model (model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- AI 助手用量：每次调用记一条 token 消耗
CREATE TABLE IF NOT EXISTS ai_usage (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  model VARCHAR(64) NOT NULL,
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  total_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  goal VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
