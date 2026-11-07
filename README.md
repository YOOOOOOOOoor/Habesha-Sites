# Habesha Sites

Habesha Sites is an under-development managed website platform for Ethiopian businesses. The intended MVP lets a platform administrator create and manage cafe/restaurant websites, edit structured content, preview it, and publish it at `/site/:slug`. Authentication and the core website-management workflow are not implemented yet.

## Architecture

The project is a modular-monolith npm workspaces repository: a React/Vite web app, an Express API, shared Zod contracts, and explicit PostgreSQL SQL migrations. Express owns API/business and database behavior; public HTML is rendered by the React SSR build using data supplied by the API.

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | React/Vite frontend, admin shell foundation, public page renderer |
| `apps/api` | Express API, PostgreSQL access, public site delivery foundation |
| `packages/contracts` | Shared request/response and public content validation contracts |
| `database/migrations` | Ordered PostgreSQL schema migrations |
| `database/scripts` | Explicit migration runner and fake-client tests |

## Prerequisites

Install Node.js and npm, Git, and PostgreSQL for database-dependent development. No project-specific minimum Node/npm versions are declared; check installed versions with `node --version` and `npm --version`. VS Code is optional.

## Quick setup

From the repository root:

```sh
npm install
```

Copy `.env.example` to `.env` for local configuration. Keep database credentials in the ignored `.env`; do not commit it. Frontend development can start with `npm run dev`. Start the API separately with `npm run dev:api`; database configuration is optional for liveness, while readiness requires PostgreSQL. No command starts both servers together.

See [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md) for environment variables, commands, testing, and migration safety.

## Architecture and development documents

- [Technical Blueprint](TECHNICAL_BLUEPRINT.md) — product scope and high-level technical decisions.
- [Database Design](DATABASE_DESIGN.md) — domain model and approved nine-table schema.
- [Project Structure](PROJECT_STRUCTURE.md) — code organization and boundaries.
- [API Architecture](API_ARCHITECTURE.md) — API conventions, contracts, and server boundaries.
- [Security Architecture](SECURITY_ARCHITECTURE.md) — approved security architecture, including controls that remain unimplemented and open decisions.
- [Development Guide](DEVELOPMENT_GUIDE.md) — practical setup and contributor handbook.

The architecture documents guide future work; approval of an architecture does not itself authorize implementation of every planned feature. Review and agree the relevant roadmap step before implementation.
