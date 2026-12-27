---
title: SQL Monitor
description: Monitor database connectivity by running SQL queries
---

SQL monitors connect to a PostgreSQL, MySQL, or MariaDB database, execute your query, and mark status by success/failure.

## Minimum setup {#minimum-setup}

Set:

- `dbType`: `pg` for PostgreSQL, or `mysql2` for MySQL and MariaDB
- `connectionString`
- `query` (default `SELECT 1`)
- `timeout` (default `5000` ms)

## Runtime behavior {#runtime-behavior}

- Successful query within timeout → **UP**
- Query timeout → **DOWN** (`type: TIMEOUT`)
- Connection/query error → **DOWN** (`type: ERROR`)
- Any other `dbType` → **DOWN** (`type: ERROR`). Kener opens no connection and does not run the query.

## Configuration fields {#configuration-fields}

| Field              | Type         | Default    | Notes                                                                   |
| :----------------- | :----------- | :--------- | :---------------------------------------------------------------------- |
| `dbType`           | `pg\|mysql2` | —          | Required. The form selects `pg`. Kener does not accept any other value. |
| `connectionString` | `string`     | —          | Required                                                                |
| `query`            | `string`     | `SELECT 1` | Required                                                                |
| `timeout`          | `number`     | `5000`     | Required                                                                |

> [!IMPORTANT]
> Current monitor form validation requires the connection string to start with `postgresql://` or `mysql://`.

A save that creates or clones an SQL monitor with another `dbType`, or changes to one, returns `400`. A monitor that an older version saved with another `dbType` can still be paused, hidden, and renamed.

## Example {#example}

```json
{
    "monitor_type": "SQL",
    "type_data": {
        "dbType": "pg",
        "connectionString": "postgresql://monitor:$DB_PASSWORD@db.example.com:5432/app",
        "query": "SELECT 1",
        "timeout": 5000
    }
}
```

`$DB_PASSWORD` reads the environment variable `KENER_VAR_DB_PASSWORD`. See [custom variables](/docs/v4/setup/environment-variables#custom-variables).

## Troubleshooting {#troubleshooting}

- **Timeout**: increase timeout or optimize query/network path
- **Auth/connection errors**: verify driver type + connection string + credentials
- **The dbType of an SQL monitor must be…**: the monitor was saved with a database type that Kener does not support. Open the monitor, select PostgreSQL or MySQL, and save. If the database is a different one, pause or delete the monitor
- **Permission errors**: use a monitor user with minimum required read access
