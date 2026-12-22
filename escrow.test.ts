import { test, after } from "node:test";
import assert from "node:assert/strict";
import { db, createOrder, markPaid, release } from "../src/escrow.ts";
after(() => db.$disconnect());

const user = (name: string, available = "0") => db.user.create({ data: {
  email: `${name}-${Date.now()}@demo.test`, passHash: "demo", kyc: "APPROVED",
  wallet: { create: { available } } } });

test("escrow lifecycle blocks wrong actor and double release", async () => {
  const seller = await user("seller", "100"), buyer = await user("buyer");
  const ad = await db.ad.create({ data: { ownerId: seller.id, side: "SELL", price: "90",
    remaining: "100", minInr: "500", maxInr: "9000", methods: ["IMPS"] } });
  const o = await createOrder(buyer.id, ad.id, "900");
  await assert.rejects(release(seller.id, o.id)); // not paid yet
  await markPaid(buyer.id, o.id);
  await assert.rejects(release(buyer.id, o.id));
  const r = await Promise.allSettled([release(seller.id, o.id), release(seller.id, o.id)]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  const w = await db.wallet.findUniqueOrThrow({ where: { userId: buyer.id } });
  assert.equal(w.available.toString(), "10");
});
