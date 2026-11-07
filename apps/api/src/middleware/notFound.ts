import type { RequestHandler } from "express";
import { makeApiErrorResponse } from "@habesha/contracts";

export const notFound: RequestHandler = (_request, response) => {
  response.status(404).json(
    makeApiErrorResponse({
      code: "NOT_FOUND",
      message: "The requested resource was not found.",
      requestId: response.locals.requestId,
    }),
  );
};
