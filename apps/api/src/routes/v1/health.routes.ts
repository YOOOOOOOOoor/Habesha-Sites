import { Router } from "express";
import { makeApiSuccessResponse } from "@habesha/contracts";
import {
  getApiDatabasePool,
  type ManagedDatabasePool,
} from "../../database/pool.js";
import { ApiError } from "../../errors/apiError.js";

export type DatabasePoolProvider = () => ManagedDatabasePool;

export function createHealthRouter(getPool: DatabasePoolProvider = getApiDatabasePool) {
  const router = Router();

  router.get("/health", (_request, response) => {
    response.status(200).json(makeApiSuccessResponse({ status: "ok" }));
  });

  router.get("/health/ready", async (_request, response, next) => {
    let pool: ManagedDatabasePool;
    try {
      pool = getPool();
    } catch (error) {
      next(error);
      return;
    }

    let client;
    try {
      client = await pool.connect();
    } catch (error) {
      next(new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.", { cause: error }));
      return;
    }

    let querySucceeded = false;
    let queryError: unknown;
    try {
      await client.query("SELECT 1");
      querySucceeded = true;
    } catch (error) {
      queryError = error;
      // Do not return a possibly busy/broken connection to the shared pool.
    } finally {
      try {
        client.release(querySucceeded ? undefined : new Error("Readiness query failed."));
      } catch (error) {
        queryError ??= error;
        querySucceeded = false;
      }
    }

    if (!querySucceeded) {
      next(new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.", { cause: queryError }));
      return;
    }

    response.status(200).json(makeApiSuccessResponse({ status: "ready" }));
  });

  return router;
}

export const healthRouter = createHealthRouter();
