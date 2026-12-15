import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ApiKeyDTO,
  ProductCategoryDTO,
  ProductCollectionDTO,
  ProductDTO,
  RoleDefinition,
  StoreSettingsDTO,
} from "@zay/types";
import { describe, expect, it } from "vitest";
import { createTestZayKernel } from "./helpers/test-db.js";

function createTestKernel(storageDir?: string) {
  return createTestZayKernel(
    {
      providerOptions: {
        localStorageDir: storageDir,
      },
    },
    {
      silentNotifications: true,
      authMiddleware: async (c, next) => {
        const role = c.req.header("x-zay-role");

        if (role) {
          c.set("principal", { id: "usr_admin", email: "admin@zay.local", roles: [role] });
        }

        await next();
      },
    },
  );
}

describe("Admin Platform APIs (Store, API Keys, Collections, Categories, Uploads, RBAC)", () => {
  it("manages Collections, Categories, Variant CRUD, Multi-Currency Price editing, and Search/Pagination", async () => {
    const kernel = await createTestKernel();
    const headers = { "Content-Type": "application/json", "x-zay-role": "super_admin" };

    // 1. Collection & Category CRUD
    const colRes = await kernel.app.request("/admin/collections", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Summer Drop" }),
    });
    expect(colRes.status).toBe(201);
    const {
      data: { collection },
    } = (await colRes.json()) as {
      data: { collection: ProductCollectionDTO };
    };
    expect(collection.handle).toBe("summer-drop");

    const catRes = await kernel.app.request("/admin/product-categories", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Outerwear", rank: 1 }),
    });
    expect(catRes.status).toBe(201);
    const {
      data: { product_category },
    } = (await catRes.json()) as {
      data: { product_category: ProductCategoryDTO };
    };
    expect(product_category.handle).toBe("outerwear");

    // 2. Create 2 products, search via ?q= and paginate via ?limit=1
    const p1Res = await kernel.app.request("/admin/products", {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Alpha Jacket",
        status: "published",
        collectionId: collection.id,
        variants: [{ title: "M", sku: "ALP-M", prices: [{ currencyCode: "usd", amount: 5000 }] }],
      }),
    });
    const {
      data: { product: p1 },
    } = (await p1Res.json()) as {
      data: { product: ProductDTO };
    };

    await kernel.app.request("/admin/products", {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Beta Tee",
        status: "draft",
        variants: [{ title: "S", prices: [{ currencyCode: "usd", amount: 2000 }] }],
      }),
    });

    const searchRes = await kernel.app.request("/admin/products?q=alpha&limit=1&offset=0", {
      headers,
    });
    const { data: searchBody } = (await searchRes.json()) as {
      data: {
        products: ProductDTO[];
        count: number;
        limit: number;
      };
    };
    expect(searchBody.count).toBe(1);
    expect(searchBody.products[0]?.title).toBe("Alpha Jacket");

    // 3. Add a second variant + replace its multi-currency prices
    const addVarRes = await kernel.app.request(`/admin/products/${p1.id}/variants`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "L",
        sku: "ALP-L",
        prices: [{ currencyCode: "usd", amount: 5500 }],
      }),
    });
    expect(addVarRes.status).toBe(201);
    const {
      data: { variant: varL },
    } = (await addVarRes.json()) as {
      data: { variant: { id: string } };
    };

    const putPriceRes = await kernel.app.request(
      `/admin/products/${p1.id}/variants/${varL.id}/prices`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          prices: [
            { currencyCode: "usd", amount: 5900 },
            { currencyCode: "mmk", amount: 88000 },
          ],
        }),
      },
    );
    expect(putPriceRes.status).toBe(200);

    const detailRes = await kernel.app.request(`/admin/products/${p1.id}?currency_code=mmk`, {
      headers,
    });
    const {
      data: { product: detail },
    } = (await detailRes.json()) as {
      data: { product: ProductDTO };
    };
    const foundL = detail.variants.find((v) => v.id === varL.id);
    expect(foundL?.calculatedPrice?.calculatedAmount).toBe(88000);

    await kernel.shutdown();
  });

  it("manages Store Settings, API Keys, File Uploads via StorageProvider, and Custom RBAC Roles", async () => {
    const tempUploads = await mkdtemp(join(tmpdir(), "zay-r1-uploads-"));

    try {
      const kernel = await createTestKernel(tempUploads);
      const headers = { "Content-Type": "application/json", "x-zay-role": "super_admin" };

      // Store settings
      const patchStore = await kernel.app.request("/admin/store", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ name: "Zay Flagship Store", defaultCurrencyCode: "mmk" }),
      });
      expect(patchStore.status).toBe(200);
      const {
        data: { store },
      } = (await patchStore.json()) as {
        data: { store: StoreSettingsDTO };
      };
      expect(store.name).toBe("Zay Flagship Store");
      expect(store.defaultCurrencyCode).toBe("mmk");

      // API Keys create + revoke
      const keyRes = await kernel.app.request("/admin/api-keys", {
        method: "POST",
        headers,
        body: JSON.stringify({ title: "Mobile App Key", type: "publishable" }),
      });
      expect(keyRes.status).toBe(201);
      const {
        data: { api_key },
      } = (await keyRes.json()) as {
        data: { api_key: ApiKeyDTO };
      };
      expect(api_key.token.startsWith("pk_zay_")).toBe(true);

      const revRes = await kernel.app.request(`/admin/api-keys/${api_key.id}/revoke`, {
        method: "POST",
        headers,
      });
      expect(revRes.status).toBe(200);
      expect(
        ((await revRes.json()) as { data: { api_key: ApiKeyDTO } }).data.api_key.revokedAt,
      ).not.toBeNull();

      // Upload via StorageProvider (base64 JSON)
      const validPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const upRes = await kernel.app.request("/admin/uploads", {
        method: "POST",
        headers,
        body: JSON.stringify({
          filename: "banner.png",
          mimeType: "image/png",
          contentBase64: validPngBytes.toString("base64"),
        }),
      });
      expect(upRes.status).toBe(201);
      const { data: upBody } = (await upRes.json()) as {
        data: { file: { url: string; key: string } };
      };
      expect(upBody.file.url).toContain("/uploads/");

      // Custom RBAC role CRUD
      const roleRes = await kernel.app.request("/admin/rbac/roles", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Catalog Editor",
          description: "Manages products only",
          permissions: ["products:read", "products:write"],
        }),
      });
      expect(roleRes.status).toBe(201);
      const {
        data: { role },
      } = (await roleRes.json()) as {
        data: { role: RoleDefinition };
      };
      expect(role.id).toBe("catalog_editor");

      // System role deletion rejected cleanly with 400
      const sysDel = await kernel.app.request("/admin/rbac/roles/super_admin", {
        method: "DELETE",
        headers,
      });
      expect(sysDel.status).toBe(400);

      // Custom role deletion succeeds
      const customDel = await kernel.app.request(`/admin/rbac/roles/${role.id}`, {
        method: "DELETE",
        headers,
      });
      expect(customDel.status).toBe(200);

      await kernel.shutdown();
    } finally {
      await rm(tempUploads, { recursive: true, force: true });
    }
  });
});
