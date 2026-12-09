import { randomUUID } from "node:crypto";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  AdminIdentitySchema,
  InitialAdminProfileSchema,
  InitialAdminProvisioningInputSchema,
  type AdminIdentity,
  type InitialAdminProfile,
} from "@habesha/contracts";
import { createDatabasePool, type ManagedDatabasePool } from "../database/pool.js";
import {
  assertConfirmedDatabaseTarget,
  assertProvisioningTargetClass,
  createPoolAfterTargetValidation,
} from "../database/targetAuthorization.js";
import { env } from "../config/env.js";
import { withTransaction } from "../database/transaction.js";
import { hashAdminPassword } from "./passwordHasher.js";

const INITIAL_ADMIN_LOCK_KEYS = [731905, 12012] as const;

export class InitialAdminAlreadyProvisionedError extends Error {
  constructor() {
    super("An administrator account is already provisioned.");
    this.name = "InitialAdminAlreadyProvisionedError";
  }
}

export class InitialAdminEmailAlreadyUsedError extends Error {
  constructor() {
    super("An account already uses that normalized email address.");
    this.name = "InitialAdminEmailAlreadyUsedError";
  }
}

/** Creates the one initial platform administrator inside a serialized transaction. */
export async function provisionInitialAdmin(
  profile: InitialAdminProfile,
  passwordHash: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = createDatabasePool,
): Promise<AdminIdentity> {
  const validatedProfile = InitialAdminProfileSchema.parse(profile);

  return withTransaction(async (transaction) => {
    await transaction.query("SELECT pg_advisory_xact_lock($1, $2)", [...INITIAL_ADMIN_LOCK_KEYS]);

    const adminCheck = await transaction.query<{ already_exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM public.users WHERE platform_role = 'admin') AS already_exists",
    );
    if (adminCheck.rows[0]?.already_exists === true) {
      throw new InitialAdminAlreadyProvisionedError();
    }

    // users.email is case-sensitive in PostgreSQL; check canonicalized values before inserting.
    const emailCheck = await transaction.query<{ already_exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM public.users WHERE lower(btrim(email)) = $1) AS already_exists",
      [validatedProfile.email],
    );
    if (emailCheck.rows[0]?.already_exists === true) {
      throw new InitialAdminEmailAlreadyUsedError();
    }

    const inserted = await transaction.query<{
      id: string;
      email: string;
      display_name: string;
      platform_role: string;
    }>(
      `INSERT INTO public.users
        (id, email, password_hash, display_name, platform_role, is_active)
       VALUES ($1, $2, $3, $4, 'admin', true)
       RETURNING id, email, display_name, platform_role`,
      [randomUUID(), validatedProfile.email, passwordHash, validatedProfile.displayName],
    );
    const row = inserted.rows[0];
    if (!row) throw new Error("Administrator insert did not return the created account.");

    return AdminIdentitySchema.parse({
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      platformRole: row.platform_role,
    });
  }, getPool);
}

type ReadableTerminal = NodeJS.ReadStream & { setRawMode?: (mode: boolean) => ReadableTerminal };

export function readMaskedPassword(
  prompt: string,
  input: ReadableTerminal = process.stdin,
  output: NodeJS.WriteStream = process.stdout,
): Promise<string> {
  if (!input.isTTY || typeof input.setRawMode !== "function" || !output.isTTY) {
    return Promise.reject(new Error("Admin provisioning requires an interactive terminal for masked password entry."));
  }

  emitKeypressEvents(input);
  const wasRaw = Boolean(input.isRaw);

  return new Promise((resolvePassword, rejectPassword) => {
    let password = "";
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      input.off("keypress", onKeypress);
      input.setRawMode?.(wasRaw);
      output.write("\n");
      if (error) rejectPassword(error);
      else resolvePassword(password);
    };

    const onKeypress = (character: string, key: { name?: string; ctrl?: boolean; meta?: boolean }) => {
      if (key.ctrl && (key.name === "c" || key.name === "d")) {
        finish(new Error("Password entry cancelled."));
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        finish();
        return;
      }
      if (key.name === "backspace") {
        const characters = Array.from(password);
        if (characters.length > 0) {
          characters.pop();
          password = characters.join("");
          output.write("\b \b");
        }
        return;
      }
      if (character && !key.ctrl && !key.meta && !/[\r\n\u0000-\u001f\u007f]/u.test(character)) {
        password += character;
        output.write("*".repeat(Array.from(character).length));
      }
    };

    try {
      input.setRawMode!(true);
      input.resume();
      input.on("keypress", onKeypress);
      output.write(prompt);
    } catch {
      finish(new Error("Secure password prompt could not be started."));
    }
  });
}

async function readVisibleLine(prompt: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await terminal.question(prompt);
  } finally {
    terminal.close();
  }
}

export interface ProvisionAdminCommandOptions {
  confirmTarget?: string;
  allowProduction: boolean;
}

export function parseProvisionAdminCommand(args: string[]): ProvisionAdminCommandOptions {
  let confirmTarget: string | undefined;
  let allowProduction = false;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--confirm-target") {
      const value = args[index + 1];
      if (confirmTarget || !value || value.startsWith("--")) {
        throw new Error("--confirm-target must be provided exactly once with HOST:PORT/DATABASE.");
      }
      confirmTarget = value;
      index += 1;
    } else if (args[index] === "--allow-production") {
      if (allowProduction) throw new Error("--allow-production may only be provided once.");
      allowProduction = true;
    } else {
      throw new Error(`Unknown provisioning option: ${args[index]}`);
    }
  }
  if (!confirmTarget) throw new Error("Initial administrator provisioning requires --confirm-target HOST:PORT/DATABASE.");
  return { confirmTarget, allowProduction };
}

export function validateProvisioningTarget(
  connectionString: string,
  options: ProvisionAdminCommandOptions,
  targetClass: string | undefined,
): string {
  return assertConfirmedDatabaseTarget(connectionString, options.confirmTarget, () => {
    assertProvisioningTargetClass(targetClass, options.allowProduction);
  });
}

export function createProvisioningPoolAfterConfirmation<Pool>(
  connectionString: string,
  options: ProvisionAdminCommandOptions,
  targetClass: string | undefined,
  createPool: (connectionString: string) => Pool,
): { target: string; pool: Pool } {
  return createPoolAfterTargetValidation(
    connectionString,
    options.confirmTarget,
    () => assertProvisioningTargetClass(targetClass, options.allowProduction),
    createPool,
  );
}

async function runProvisioningCli(args: string[] = process.argv.slice(2)): Promise<void> {
  const options = parseProvisionAdminCommand(args);
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured; no database connection was attempted.");
  const target = validateProvisioningTarget(env.DATABASE_URL, options, env.DATABASE_TARGET_CLASS);
  console.log(`Database target confirmed: ${target}`);

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Admin provisioning requires an interactive terminal.");
  }

  const email = await readVisibleLine("Admin email: ");
  const displayName = await readVisibleLine("Admin display name: ");
  const password = await readMaskedPassword("Admin password: ");
  const confirmation = await readMaskedPassword("Confirm password: ");
  if (password !== confirmation) throw new Error("The entered passwords do not match.");

  const parsed = InitialAdminProvisioningInputSchema.safeParse({ email, displayName, password });
  if (!parsed.success) {
    throw new Error("Email, display name, or password does not meet the provisioning requirements.");
  }

  const passwordHash = await hashAdminPassword(parsed.data.password);
  const authorizedPool = createProvisioningPoolAfterConfirmation(
    env.DATABASE_URL,
    options,
    env.DATABASE_TARGET_CLASS,
    (connectionString) => createDatabasePool(connectionString),
  );
  const pool = authorizedPool.pool;
  try {
    await provisionInitialAdmin(
      { email: parsed.data.email, displayName: parsed.data.displayName },
      passwordHash,
      () => pool,
    );
    console.log("Initial administrator provisioned.");
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runProvisioningCli().catch((error: unknown) => {
    if (error instanceof InitialAdminAlreadyProvisionedError || error instanceof InitialAdminEmailAlreadyUsedError) {
      console.error(error.message);
    } else if (error instanceof Error && error.message === "The entered passwords do not match.") {
      console.error(error.message);
    } else {
      console.error("Initial administrator provisioning failed. Check the database target and terminal, then retry.");
    }
    process.exitCode = 1;
  });
}
