import { generateEntityId } from "../id.js";
import {
  customerAddresses,
  customerGroupCustomers,
  customerGroups,
  customers,
} from "../schemas/index.js";
import { SEED_CUSTOMER_GROUPS, SEED_CUSTOMERS } from "./fixtures.js";
import type { SeedDb, SeededCustomerSummary } from "./types.js";

export async function seedCustomersAndGroups(db: SeedDb): Promise<SeededCustomerSummary[]> {
  await db
    .insert(customerGroups)
    .values(SEED_CUSTOMER_GROUPS.map((name) => ({ id: generateEntityId("cusgroup"), name })))
    .onConflictDoNothing();

  const [allCustomerGroups, existingCustomers] = await Promise.all([
    db.select().from(customerGroups),
    db.select().from(customers),
  ]);

  if (existingCustomers.length >= SEED_CUSTOMERS.length) {
    return existingCustomers.slice(0, SEED_CUSTOMERS.length).map((customer, customerIndex) => ({
      id: customer.id,
      email: customer.email,
      firstName: customer.firstName ?? "Customer",
      lastName: customer.lastName ?? `${customerIndex + 1}`,
      city: SEED_CUSTOMERS[customerIndex]?.city ?? "Yangon",
      countryCode: SEED_CUSTOMERS[customerIndex]?.countryCode ?? "mm",
    }));
  }

  const existingByEmail = new Map(existingCustomers.map((customer) => [customer.email, customer]));
  const seededCustomers: SeededCustomerSummary[] = [];

  for (let customerIndex = 0; customerIndex < SEED_CUSTOMERS.length; customerIndex++) {
    const customerSeed = SEED_CUSTOMERS[customerIndex]!;
    const existingCustomer = existingByEmail.get(customerSeed.email);

    if (existingCustomer) {
      seededCustomers.push({
        id: existingCustomer.id,
        email: existingCustomer.email,
        firstName: existingCustomer.firstName ?? customerSeed.firstName,
        lastName: existingCustomer.lastName ?? customerSeed.lastName,
        city: customerSeed.city,
        countryCode: customerSeed.countryCode,
      });
      continue;
    }

    const customerId = generateEntityId("cus");
    await db.insert(customers).values({
      id: customerId,
      email: customerSeed.email,
      firstName: customerSeed.firstName,
      lastName: customerSeed.lastName,
      phone: `+959${String(10000000 + customerIndex * 111111).slice(0, 8)}`,
      hasAccount: customerIndex % 2 === 0,
    });
    await db.insert(customerAddresses).values({
      id: generateEntityId("caddr"),
      customerId,
      addressName: "Home",
      isDefaultShipping: true,
      isDefaultBilling: true,
      firstName: customerSeed.firstName,
      lastName: customerSeed.lastName,
      address1: `${10 + customerIndex * 5} Merchant Road`,
      city: customerSeed.city,
      countryCode: customerSeed.countryCode,
      postalCode: `11${100 + customerIndex}`,
    });

    const assignedGroup = allCustomerGroups[customerIndex % allCustomerGroups.length];
    if (assignedGroup) {
      await db
        .insert(customerGroupCustomers)
        .values({ customerId, customerGroupId: assignedGroup.id })
        .onConflictDoNothing();
    }

    seededCustomers.push({ id: customerId, ...customerSeed });
  }

  console.info(
    `[Seed] Ensured ${allCustomerGroups.length} customer groups & ${seededCustomers.length} customers`,
  );
  return seededCustomers;
}
