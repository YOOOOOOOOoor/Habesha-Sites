import { Router } from "express";
import { createHealthRouter, type DatabasePoolProvider } from "./health.routes.js";

export function createV1Router(getPool?: DatabasePoolProvider) {
  const router = Router();
  router.use(createHealthRouter(getPool));
  return router;
}

export const v1Router = createV1Router();
