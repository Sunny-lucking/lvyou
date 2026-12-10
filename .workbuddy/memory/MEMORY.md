# 项目长期记忆

## 数据层

- 项目已使用 MySQL 持久化业务数据，数据库名默认 `peigexing`，连接配置在 `.env` 的 `MYSQL_*`（`.env` 不入库）。
- 新数据层入口：`server/src/mysql.js`（连接池/建表/事务）、`server/src/db.js`（快照读取与单表写入）、`server/src/migrate.js`（从旧 `db.json` 迁移）。
- 对外 API 仍保持原 JSON 结构，嵌套字段用 MySQL `JSON` 列保存。
- 若需要重置攻略数据用 `npm run seed:force`；历史数据迁移用 `npm run migrate`，可重复执行。
- MySQL 中不要使用保留字 `system` 作列名，用户表对应列是 `is_system`。

## 环境

- 本机 MySQL83 服务运行在 3306；MariaDB 在 3307（GSSAPI 认证，项目未使用）。
