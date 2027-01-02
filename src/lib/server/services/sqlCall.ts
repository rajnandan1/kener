import Knex, { type Knex as KnexType } from "knex";
import GC from "../../global-constants.js";
import { IsSqlDbType, MysqlURL, SQL_DB_TYPE_RULE } from "../../anywhere.js";
import { GetRequiredSecrets, ReplaceAllOccurrences, SecretEnvName } from "../tool.js";
import { performance } from "node:perf_hooks";
import type { SqlMonitor, MonitoringResult } from "../types/monitor.js";

class SqlCall {
  monitor: SqlMonitor;
  envSecrets: Array<{ find: string; replace: string | undefined }>;

  constructor(monitor: SqlMonitor) {
    this.monitor = monitor;
    this.envSecrets = GetRequiredSecrets(`${monitor.type_data.connectionString}`);
  }

  async execute(): Promise<MonitoringResult> {
    let client = this.monitor.type_data.dbType;
    // A monitor that an older version saved can still have a refused type: a save that keeps the type is accepted.
    if (!IsSqlDbType(client)) {
      return { status: GC.DOWN, latency: null, type: GC.ERROR, error_message: SQL_DB_TYPE_RULE };
    }
    let connection = this.monitor.type_data.connectionString;
    for (let i = 0; i < this.envSecrets.length; i++) {
      const secret = this.envSecrets[i];
      if (secret.replace !== undefined) {
        connection = ReplaceAllOccurrences(connection, secret.find, secret.replace);
      }
    }
    // Knex reads text that is not a URL as a file name and connects to its default server. An unset variable, an empty
    // one and a wrong value all give such text. localhost:5432 parses as a URL with no server, so "://" is needed too.
    // The message takes the name from the stored string, never a value.
    const reference = /^\$(\w+)/.exec(String(this.monitor.type_data.connectionString));
    if (reference && !(connection.includes("://") && URL.canParse(connection))) {
      return {
        status: GC.DOWN,
        latency: null,
        type: GC.ERROR,
        error_message: `The connection string starts with ${reference[0]}, but the environment variable ${SecretEnvName(reference[1])} is not set or does not contain a connection URL`,
      };
    }
    let query = this.monitor.type_data.query;
    let timeout = this.monitor.type_data.timeout || 5000;

    const startTime = performance.now();
    let knexInstance: KnexType | null = null;

    try {
      // Create database configuration
      const config = {
        client: client,
        connection: client === "mysql2" ? MysqlURL(connection) : connection,
        pool: { min: 0, max: 1 },
        acquireConnectionTimeout: timeout,
      };

      // Initialize knex
      knexInstance = Knex(config);

      // Set up a timeout for the query execution
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error("Query timeout")), timeout);
      });

      // Execute query
      const queryPromise = knexInstance.raw(query);

      // Race the promises to handle timeouts
      await Promise.race([queryPromise, timeoutPromise]);

      // Calculate latency
      const latency = Math.round(performance.now() - startTime);

      return {
        status: GC.UP,
        latency: latency,
        type: GC.REALTIME,
      };
    } catch (error: unknown) {
      let errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.length > 200) {
        errorMessage = errorMessage.substring(0, 200) + "...";
      }
      console.log(`Error executing SQL query for monitor with tag ${this.monitor.tag}:`, errorMessage);
      const latency = Math.round(performance.now() - startTime);

      // Handle timeout specifically
      if (error instanceof Error && error.message === "Query timeout") {
        return {
          status: GC.DOWN,
          latency: latency,
          type: GC.TIMEOUT,
          error_message: "Query execution exceeded timeout of " + timeout + "ms",
        };
      }

      // Handle other connection or query errors
      return {
        status: GC.DOWN,
        latency: latency,
        type: GC.ERROR,
        error_message: errorMessage,
      };
    } finally {
      // Destroy knex instance to clean up connections
      if (knexInstance) {
        try {
          await knexInstance.destroy();
        } catch (destroyError) {
          console.error("Error closing database connection:", destroyError);
        }
      }
    }
  }
}

export default SqlCall;
