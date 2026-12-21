import type { OutboxRepository, WorkflowExecutionRepository } from "@zay/db/internal";
import type {
  OutboxEventDTO,
  RbacServiceLike,
  StaffUserDTO,
  WorkflowExecutionDTO,
} from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { DurableEventBus } from "#events/durable-event-bus";
import { createWorkflowExecutionsAdminRouter } from "#modules/platform/kernel-meta-routes";
import { createUsersAdminRouter } from "#modules/users/users-routes";
import type { UserInviteService } from "#modules/users/users-service";
import { createOutboxAdminRouter } from "#modules/webhooks/webhooks-routes";
import type { ZayHonoEnv } from "#rbac/middleware";

const rbac = { hasPermission: () => true } as unknown as RbacServiceLike;

function createApp(router: Hono<ZayHonoEnv>) {
  const app = new Hono<ZayHonoEnv>();

  app.use("*", async (c, next) => {
    c.set("principal", { id: "staff_1", roles: [] });
    await next();
  });
  app.route("/", router);

  return app;
}

describe("Admin settings list queries", () => {
  it("searches and sorts staff users on the server", async () => {
    const users: StaffUserDTO[] = [
      {
        id: "usr_1",
        name: "Alex Brown",
        email: "alex@example.com",
        role: "admin",
        roles: ["admin"],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "usr_2",
        name: "Alex Young",
        email: "alex2@example.com",
        role: "operator",
        roles: ["operator"],
        createdAt: "2026-02-01T00:00:00.000Z",
      },
      {
        id: "usr_3",
        name: "Sam Green",
        email: "sam@example.com",
        role: "admin",
        roles: ["admin"],
        createdAt: "2026-03-01T00:00:00.000Z",
      },
    ];
    const service = { listUsers: vi.fn().mockResolvedValue(users) } as unknown as UserInviteService;
    const app = createApp(createUsersAdminRouter(service, rbac));

    const response = await app.request("/?q=alex&sort=name&direction=desc");
    const payload = (await response.json()) as { data: { users: StaffUserDTO[]; count: number } };

    expect(response.status).toBe(200);
    expect(payload.data).toEqual({ users: [users[1], users[0]], count: 2 });
  });

  it("filters and sorts workflow executions before applying pagination", async () => {
    const executions: WorkflowExecutionDTO[] = [
      {
        id: "wfe_1",
        workflowName: "complete-cart-alpha",
        status: "completed",
        executedSteps: ["reserve"],
        compensations: [],
        errorMessage: null,
        durationMs: 120,
        metadata: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        finishedAt: "2026-01-01T00:00:01.000Z",
      },
      {
        id: "wfe_2",
        workflowName: "complete-cart-beta",
        status: "completed",
        executedSteps: ["reserve"],
        compensations: [],
        errorMessage: null,
        durationMs: 240,
        metadata: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        finishedAt: "2026-01-02T00:00:01.000Z",
      },
      {
        id: "wfe_3",
        workflowName: "create-product",
        status: "completed",
        executedSteps: ["create"],
        compensations: [],
        errorMessage: null,
        durationMs: 60,
        metadata: null,
        createdAt: "2026-01-03T00:00:00.000Z",
        finishedAt: "2026-01-03T00:00:01.000Z",
      },
    ];
    const workflowRepo = {
      listAll: vi.fn().mockResolvedValue(executions),
    } as unknown as WorkflowExecutionRepository;
    const app = createApp(createWorkflowExecutionsAdminRouter(workflowRepo, rbac));

    const response = await app.request(
      "/?q=complete-cart&sort=workflowName&direction=desc&limit=1&offset=1",
    );
    const payload = (await response.json()) as {
      data: { executions: WorkflowExecutionDTO[]; count: number; limit: number; offset: number };
    };

    expect(response.status).toBe(200);
    expect(payload.data).toEqual({
      executions: [executions[0]],
      count: 2,
      limit: 1,
      offset: 1,
    });
  });

  it("filters outbox status and searches/sorts before pagination", async () => {
    const events: OutboxEventDTO[] = [
      {
        id: "evt_1",
        eventName: "order.placed",
        payload: {},
        status: "pending",
        attempts: 0,
        lastError: null,
        nextRetryAt: "2026-01-01T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
        deliveredAt: null,
      },
      {
        id: "evt_2",
        eventName: "order.refunded",
        payload: {},
        status: "pending",
        attempts: 1,
        lastError: null,
        nextRetryAt: "2026-01-02T00:00:00.000Z",
        createdAt: "2026-01-02T00:00:00.000Z",
        deliveredAt: null,
      },
      {
        id: "evt_3",
        eventName: "order.failed",
        payload: {},
        status: "failed",
        attempts: 5,
        lastError: "timeout",
        nextRetryAt: "2026-01-03T00:00:00.000Z",
        createdAt: "2026-01-03T00:00:00.000Z",
        deliveredAt: null,
      },
    ];
    const listPaginated = vi.fn().mockResolvedValue({
      events: [events[1]],
      count: 2,
    });
    const outboxRepo = { listPaginated } as unknown as OutboxRepository;
    const app = createApp(createOutboxAdminRouter(outboxRepo, {} as DurableEventBus, rbac));

    const response = await app.request(
      "/?status=pending&q=order&sort=eventName&direction=desc&limit=1",
    );
    const payload = (await response.json()) as {
      data: { events: OutboxEventDTO[]; count: number; limit: number; offset: number };
    };

    expect(response.status).toBe(200);
    expect(payload.data).toEqual({
      events: [events[1]],
      count: 2,
      limit: 1,
      offset: 0,
    });
    expect(listPaginated).toHaveBeenCalledWith({
      status: "pending",
      q: "order",
      sort: "eventName",
      direction: "desc",
      limit: 1,
      offset: 0,
    });
  });
});
