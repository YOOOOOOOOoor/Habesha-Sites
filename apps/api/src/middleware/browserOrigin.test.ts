import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response, NextFunction } from "express";
import { createRequireHttps } from "./browserOrigin.js";

test("production authentication requires HTTPS while development permits local HTTP", () => {
  for (const [environment, secure, expectedCode] of [
    ["production", false, "HTTPS_REQUIRED"],
    ["production", true, undefined],
    ["development", false, undefined],
  ] as const) {
    let error: unknown;
    createRequireHttps(environment)(
      { secure } as Request,
      {} as Response,
      ((value?: unknown) => { error = value; }) as NextFunction,
    );
    if (expectedCode) assert.equal((error as { code?: string }).code, expectedCode);
    else assert.equal(error, undefined);
  }
});
