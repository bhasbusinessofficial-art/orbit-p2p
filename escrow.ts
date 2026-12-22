import { Prisma, PrismaClient, OrderStatus } from "@prisma/client";
export const db = new PrismaClient();
type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal;

function must(ok: unknown, msg: string): asserts ok { if (!ok) throw new Error(msg); }
const log = (tx: Tx, orderId: string, actorId: string, action: string) =>
  tx.auditLog.create({ data: { orderId, actorId, action } });

// Actor ids must come from a verified server session, never from the request body.
export function createOrder(takerId: string, adId: string, inrText: string) {
  return db.$transaction(async (tx) => {
    const ad = await tx.ad.findUniqueOrThrow({ where: { id: adId } });
    const inr = new D(inrText);
    must(ad.active && ad.ownerId !== takerId, "Ad unavailable");
    must(inr.decimalPlaces() <= 2 && inr.gte(ad.minInr) && inr.lte(ad.maxInr), "Amount outside limits");
    const users = await tx.user.count({
      where: { id: { in: [takerId, ad.ownerId] }, kyc: "APPROVED", frozen: false } });
    must(users === 2, "Both users need approved KYC");
    const usdt = inr.div(ad.price).toDecimalPlaces(6, D.ROUND_DOWN);
    const [sellerId, buyerId] = ad.side === "SELL" ? [ad.ownerId, takerId] : [takerId, ad.ownerId];

    // Conditional updates stop two orders spending the same balance.
    const a = await tx.ad.updateMany({ where: { id: adId, active: true, remaining: { gte: usdt } },
      data: { remaining: { decrement: usdt } } });
    const w = await tx.wallet.updateMany({ where: { userId: sellerId, available: { gte: usdt } },
      data: { available: { decrement: usdt }, locked: { increment: usdt } } });
    must(a.count === 1 && w.count === 1, "Insufficient USDT");

    const order = await tx.order.create({ data: { adId, buyerId, sellerId, usdt, inr, price: ad.price,
      expiresAt: new Date(Date.now() + ad.payMinutes * 60_000) } });
    await log(tx, order.id, takerId, "ESCROW_LOCKED");
    return order;
  });
}

// Changes status only if it is still what we expect, so nothing runs twice.
async function move(tx: Tx, id: string, from: OrderStatus, to: OrderStatus, actor: string) {
  const r = await tx.order.updateMany({ where: { id, status: from }, data: { status: to } });
  must(r.count === 1, `Order is not ${from}`);
  await log(tx, id, actor, to);
  return tx.order.findUniqueOrThrow({ where: { id } });
}

async function settle(tx: Tx, o: { adId: string; buyerId: string; sellerId: string; usdt: Prisma.Decimal }, release: boolean) {
  await tx.wallet.update({ where: { userId: o.sellerId }, data: {
    locked: { decrement: o.usdt }, ...(release ? {} : { available: { increment: o.usdt } }) } });
  if (release) await tx.wallet.upsert({ where: { userId: o.buyerId },
    create: { userId: o.buyerId, available: o.usdt }, update: { available: { increment: o.usdt } } });
  else await tx.ad.update({ where: { id: o.adId }, data: { remaining: { increment: o.usdt } } });
}

export const markPaid = (user: string, id: string) => db.$transaction(async (tx) => {
  const o = await tx.order.findUniqueOrThrow({ where: { id } });
  must(o.buyerId === user && o.expiresAt > new Date(), "Not allowed");
  return move(tx, id, "PENDING_PAYMENT", "PAID", user);
});

// Only the seller releases, after checking their own bank account. Screenshots never trigger this.
export const release = (user: string, id: string) => db.$transaction(async (tx) => {
  const o = await tx.order.findUniqueOrThrow({ where: { id } });
  must(o.sellerId === user, "Not allowed");
  const done = await move(tx, id, "PAID", "RELEASED", user);
  await settle(tx, done, true);
  return done;
});

export const cancel = (user: string, id: string) => db.$transaction(async (tx) => {
  const o = await tx.order.findUniqueOrThrow({ where: { id } });
  must(o.buyerId === user, "Only the buyer can cancel");
  const done = await move(tx, id, "PENDING_PAYMENT", "CANCELLED", user);
  await settle(tx, done, false);
  return done;
});

export async function expireOrders() { // run every minute
  const due = await db.order.findMany({ where: { status: "PENDING_PAYMENT", expiresAt: { lt: new Date() } } });
  for (const o of due) await db.$transaction(async (tx) => {
    await settle(tx, await move(tx, o.id, "PENDING_PAYMENT", "EXPIRED", "system"), false);
  }).catch(console.error);
}

export const openDispute = (user: string, id: string, reason: string) => db.$transaction(async (tx) => {
  const o = await tx.order.findUniqueOrThrow({ where: { id } });
  must([o.buyerId, o.sellerId].includes(user), "Not allowed");
  await move(tx, id, "PAID", "DISPUTED", user);
  return tx.dispute.create({ data: { orderId: id, openedBy: user, reason } });
});

async function staff(tx: Tx, id: string, orderId: string) {
  const u = await tx.user.findUniqueOrThrow({ where: { id } });
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  must(!u.frozen && (u.role === "ADMIN" || u.role === "MODERATOR"), "Staff only");
  must(![o.buyerId, o.sellerId].includes(id), "Conflict of interest");
  return u;
}

// Two-person rule: one staff member proposes, a different admin approves.
export const propose = (actor: string, orderId: string, proposal: "RELEASE" | "REFUND") =>
  db.$transaction(async (tx) => {
    await staff(tx, actor, orderId);
    await tx.dispute.update({ where: { orderId }, data: { proposedBy: actor, proposal } });
    await log(tx, orderId, actor, `PROPOSED_${proposal}`);
  });

export const approve = (actor: string, orderId: string) => db.$transaction(async (tx) => {
  must((await staff(tx, actor, orderId)).role === "ADMIN", "Admin only");
  const d = await tx.dispute.findUniqueOrThrow({ where: { orderId } });
  must(d.proposedBy && d.proposedBy !== actor, "Needs a second person");
  const ok = d.proposal === "RELEASE";
  const o = await move(tx, orderId, "DISPUTED", ok ? "RELEASED" : "CANCELLED", actor);
  await settle(tx, o, ok);
  await tx.dispute.update({ where: { orderId }, data: { resolvedBy: actor, resolvedAt: new Date() } });
});
