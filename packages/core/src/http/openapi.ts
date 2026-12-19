export interface OpenApiBuildMeta {
  version: string;
  serverUrl?: string;
}

export function buildOpenApiSpec(meta: OpenApiBuildMeta) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Zay Commerce Framework API",
      version: meta.version,
      description:
        "Modular headless commerce API with isolated domain modules, Saga workflows, RBAC, idempotency, and signed webhooks.",
    },
    servers: meta.serverUrl ? [{ url: meta.serverUrl }] : [{ url: "/" }],
    components: {
      securitySchemes: {
        SessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
        },
        BearerSecretKey: {
          type: "http",
          scheme: "bearer",
          description: "Admin server-to-server secret API key (sk_zay_*)",
        },
        PublishableApiKey: {
          type: "apiKey",
          in: "header",
          name: "x-publishable-api-key",
          description: "Storefront publishable key (pk_zay_*) scoped to Sales Channels",
        },
      },
      parameters: {
        IdempotencyKey: {
          name: "Idempotency-Key",
          in: "header",
          required: false,
          schema: { type: "string", maxLength: 255 },
          description: "Unique key preventing duplicate processing on retries",
        },
        RequestId: {
          name: "X-Request-Id",
          in: "header",
          required: false,
          schema: { type: "string", maxLength: 128 },
        },
      },
      schemas: {
        ErrorResponse: {
          type: "object",
          required: ["error", "message"],
          properties: {
            error: { type: "string" },
            message: { type: "string" },
            requestId: { type: "string" },
          },
        },
      },
    },
    paths: {
      "/health": {
        get: {
          tags: ["System"],
          summary: "Liveness check",
          responses: { "200": { description: "Kernel liveness status" } },
        },
      },
      "/health/ready": {
        get: {
          tags: ["System"],
          summary: "Readiness probe including database connectivity",
          responses: {
            "200": { description: "Ready" },
            "503": { description: "Dependency unavailable" },
          },
        },
      },
      "/store/store": {
        get: {
          tags: ["Store"],
          summary: "Retrieve public store configuration (name, default currency, default region)",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Public store configuration" } },
        },
      },
      "/store/regions": {
        get: {
          tags: ["Store"],
          summary: "List active storefront regions",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Regions list" } },
        },
      },
      "/store/products": {
        get: {
          tags: ["Store"],
          summary: "List published products with calculated prices",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Paginated products" } },
        },
      },
      "/store/products/{id}": {
        get: {
          tags: ["Store"],
          summary: "Retrieve published product by ID or handle",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Product detail" } },
        },
      },
      "/store/collections": {
        get: {
          tags: ["Store"],
          summary: "List storefront collections",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Collections list" } },
        },
      },
      "/store/product-categories": {
        get: {
          tags: ["Store"],
          summary: "List public active product categories",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Categories list" } },
        },
      },
      "/store/shipping-options": {
        get: {
          tags: ["Store"],
          summary: "Quote shipping options for a region or currency",
          security: [{ PublishableApiKey: [] }],
          responses: { "200": { description: "Shipping quotes" } },
        },
      },
      "/store/carts": {
        post: {
          tags: ["Store"],
          summary: "Create a shopping cart",
          security: [{ PublishableApiKey: [] }],
          responses: { "201": { description: "Created cart" } },
        },
      },
      "/store/carts/{id}/payment-sessions": {
        post: {
          tags: ["Store"],
          summary: "Initialize an authorized payment session for a cart",
          security: [{ PublishableApiKey: [] }],
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "201": { description: "Payment session created" } },
        },
      },
      "/store/carts/{id}/complete": {
        post: {
          tags: ["Store"],
          summary: "Complete cart via completeCart Saga workflow",
          security: [{ PublishableApiKey: [] }],
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: {
            "201": { description: "Order placed" },
            "409": { description: "Insufficient inventory or idempotency conflict" },
          },
        },
      },
      "/store/orders": {
        get: {
          tags: ["Store"],
          summary: "List authenticated customer's order history",
          security: [{ SessionCookie: [] }],
          responses: {
            "200": { description: "Customer orders" },
            "401": { description: "Customer authentication required" },
          },
        },
      },
      "/store/orders/{id}": {
        get: {
          tags: ["Store"],
          summary: "Retrieve order summary by ID",
          responses: { "200": { description: "Order detail" } },
        },
      },
      "/admin/orders": {
        get: {
          tags: ["Admin Orders"],
          summary: "Search & paginate orders (SQL-backed + batched hydration)",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          parameters: [
            {
              name: "customer_id",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Filter orders by customer ID",
            },
          ],
          responses: { "200": { description: "Paginated orders" } },
        },
      },
      "/admin/orders/events": {
        get: {
          tags: ["Admin Orders"],
          summary: "List customer order events with pagination",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          parameters: [
            {
              name: "customer_id",
              in: "query",
              required: true,
              schema: { type: "string" },
              description: "Customer whose order events should be listed",
            },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
            },
            {
              name: "offset",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 0, default: 0 },
            },
          ],
          responses: { "200": { description: "Paginated customer order events" } },
        },
      },
      "/admin/orders/{id}/capture": {
        post: {
          tags: ["Admin Orders"],
          summary: "Capture authorized payment",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "200": { description: "Payment captured" } },
        },
      },
      "/admin/orders/{id}/refund": {
        post: {
          tags: ["Admin Orders"],
          summary: "Refund captured payment via refundPayment workflow",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "200": { description: "Payment refunded" } },
        },
      },
      "/admin/orders/{id}/fulfillments": {
        post: {
          tags: ["Admin Orders"],
          summary: "Create split or full shipment via createFulfillment workflow",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "201": { description: "Fulfillment created" } },
        },
      },
      "/admin/orders/{id}/fulfillments/{fulfillmentId}/ship": {
        post: {
          tags: ["Admin Orders"],
          summary: "Mark fulfillment shipped with tracking number",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Fulfillment marked shipped" } },
        },
      },
      "/admin/orders/{id}/fulfillments/{fulfillmentId}/deliver": {
        post: {
          tags: ["Admin Orders"],
          summary: "Mark fulfillment delivered",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Fulfillment marked delivered" } },
        },
      },
      "/admin/orders/{id}/fulfillments/{fulfillmentId}/cancel": {
        post: {
          tags: ["Admin Orders"],
          summary: "Cancel fulfillment and rollback fulfilled line quantities",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Fulfillment canceled" } },
        },
      },
      "/admin/orders/{id}/events": {
        get: {
          tags: ["Admin Orders"],
          summary: "List order activity timeline events",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Order timeline events" } },
        },
      },
      "/admin/orders/{id}/notes": {
        post: {
          tags: ["Admin Orders"],
          summary: "Add an operator note to the order timeline",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "201": { description: "Note added" } },
        },
      },
      "/admin/api-keys/{id}/sales-channels": {
        post: {
          tags: ["Admin Platform"],
          summary: "Link or unlink Sales Channels for a Publishable API key",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Updated API key channels" } },
        },
      },
      "/admin/workflows/executions": {
        get: {
          tags: ["Admin Platform"],
          summary: "Inspect Saga workflow execution ledger",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Recent workflow executions" } },
        },
      },
      "/admin/webhooks": {
        get: {
          tags: ["Admin Webhooks"],
          summary: "List configured outbound webhook endpoints",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Webhooks list" } },
        },
        post: {
          tags: ["Admin Webhooks"],
          summary: "Register a signed outbound webhook endpoint",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "201": { description: "Webhook created with signing secret" } },
        },
      },
      "/admin/outbox": {
        get: {
          tags: ["Admin Webhooks"],
          summary: "Inspect durable event outbox queue",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Outbox events" } },
        },
      },
      "/admin/outbox/flush": {
        post: {
          tags: ["Admin Webhooks"],
          summary: "Trigger immediate outbox flush",
          security: [{ SessionCookie: [] }, { BearerSecretKey: [] }],
          responses: { "200": { description: "Flush summary" } },
        },
      },
    },
  };
}
