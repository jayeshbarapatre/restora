-- Executed once on fresh PostgreSQL volume creation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Ensure strict UTC session defaults
ALTER DATABASE restora_dev SET timezone TO 'UTC';
