# Error Throwing and Logging Standardization

Authoritative reference for error throwing, HTTP status mapping, and structured logging across ZayJS packages, plugins, and applications.

---

## 1. Error Throwing Standard

### Framework Error Classes

Throw typed framework errors from services and route handlers instead of bare `new Error(...)`:

| Class | HTTP Status | Default Code | Use When |
|---|---|---|---|
| `BadRequestError` | `400` | `BAD_REQUEST` | Malformed request or invalid token |
| `ValidationError` | `400` | `VALIDATION_ERROR` | Domain/input validation failure |
| `UnauthorizedError` | `401` | `UNAUTHORIZED` | Missing or invalid authentication |
| `ForbiddenError` | `403` | `FORBIDDEN` | Authenticated actor lacks permission |
| `NotFoundError` | `404` | `NOT_FOUND` | Requested entity does not exist |
| `ConflictError` | `409` | `CONFLICT` | Duplicate record or invalid state transition |
| `ServiceUnavailableError` | `503` | `SERVICE_UNAVAILABLE` | Upstream dependency or database unavailable |
| `ZayHttpError` | Custom | Custom | Explicit status/code (`410`, `415`, `422`, `429`) |

Internal runtime & loader errors (non-HTTP boot/extension boundaries): `KernelLifecycleError`, `ExtensionCollisionError`, `ExtensionSecurityError`, `ModuleDatabaseIsolationError`, `ModuleMigrationError`, `ModuleResolutionError`, `ProviderRegistryError` (`DuplicateProviderRegistrationError`).

```ts
throw new NotFoundError("Product not found.");
throw new ValidationError("Invalid product data.");
throw new ConflictError("Product already exists.");
```

### Rules

- **User-friendly messages**: Keep messages short, clear, and sentence-cased. Never expose SQL queries, stack traces, file paths, or internal workflow/step names.
- **Preserve original errors**: Pass `{ cause: error }` when wrapping lower-level exceptions so diagnostics and logs keep the root cause.
- **Database errors stay at the persistence boundary**: `@zay/db` maps driver errors into `PersistenceError` subclasses (`UniqueConstraintViolationError`, `ForeignKeyViolationError`, `NotNullViolationError`, `CheckConstraintViolationError`, `SerializationFailureError`, `ConnectionError`), which `handleKernelError` translates to safe HTTP responses (`409`, `422`, `400`, `503`).
- **Workflow error unwrapping**: Use `toWorkflowHttpError(err, fallbackCode)` in routes catching `WorkflowExecutionError` so `ZayHttpError`, `InsufficientInventoryError` (`409`), and `ConnectionError` (`503`) retain their status codes and `cause`.

---

## 2. Logging Standard

### Centralized Logger

- Use `zayLogger` (`ZayLogger`) in `@zay/core` and `apps/server`.
- Use `defaultQueueLogger` (`QueueLogger`) in `@zay/queue-bullmq`.
- Never call raw `console.*` in runtime core/plugin modules outside logger implementations.

### Log Message Format

```text
"[Module] Failed to [action] [resource]"
```

- Use PascalCase module prefixes (`[Http]`, `[Auth]`, `[Payment]`, `[Product]`, `[Order]`, `[Workflow]`, `[Outbox]`, `[Events]`, `[Cron]`, `[Kernel]`, `[Module]`, `[Plugin]`, `[Migrations]`, `[Audit]`, `[Users]`, `[RateLimit]`, `[Redis]`, `[QueueBullMQ]`, `[Database]`, `[Server]`).
- Omit trailing colons.
- Always pass structured context with relevant resource IDs and the original `error` object:

```ts
zayLogger.error("[Product] Failed to index product in search provider", {
  productId,
  error,
});

zayLogger.error("[Payment] Failed to release inventory reservation after webhook", {
  reservationId,
  orderId,
  webhookEvent,
  error,
});

zayLogger.warn("[Users] Failed to send staff invite notification", {
  inviteId,
  error,
});
```

### Log Levels and Hygiene

- `info`: High-level server/plugin lifecycle transitions.
- `warn`: Non-critical side-effect failures (`logNonCriticalError`), degraded fallbacks, skipped webhooks, and rollback warnings.
- `error`: Unhandled request/workflow failures, persistence/queue failures, and fatal boot/shutdown errors.
- **No duplicate logging across layers**: Log at the boundary that handles the error (e.g., `handleKernelError` or a fire-and-forget `.catch(...)`), not on every intermediate rethrow.
- **Sensitive data redaction**: Both `zayLogger` and `defaultQueueLogger` automatically redact keys matching `secret`, `password`, `passwd`, `token`, `apiKey`, `api_key`, `privateKey`, `private_key`, `authorization`, and `cookie`. Never interpolate credentials or tokens into log message strings.
