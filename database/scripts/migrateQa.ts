if (
  process.env.HABESHA_RUNTIME_MODE?.trim() !== "qa"
  || !process.env.QA_DATABASE_URL?.trim()
  || !process.env.PGPASSWORD
) {
  console.error("QA migrations require process-supplied QA mode, approved QA URL, and password. No environment file was loaded and no database connection was attempted.");
  process.exitCode = 1;
} else {
  const { reportMigrationFailure, runQaMigrationCommand } = await import("./migrate.js");
  runQaMigrationCommand().catch((error: unknown) => {
    reportMigrationFailure(error);
    process.exitCode = 1;
  });
}
