import type Stripe from "stripe";
import { getStripe, isStripeTestMode } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
export async function reconcileProcessorCost(orderId: string, sellerId: string, actor: string) {
  if (!isStripeTestMode() && process.env.ROUTEFLOW_FINANCE_LIVE_RECONCILIATION !== "enabled")
    throw Error("LIVE_RECONCILIATION_DISABLED");
  const db = getSupabaseAdmin();
  const order = await db
    .from("orders")
    .select("id,amount,currency,payment_status")
    .eq("id", orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (order.error || !order.data || !["SUCCEEDED", "REFUNDED"].includes(order.data.payment_status))
    throw Error("ORDER_UNAVAILABLE");
  const payment = await db
    .from("payments")
    .select("payment_intent_id")
    .eq("order_id", orderId)
    .in("status", ["SUCCEEDED", "REFUNDED"])
    .maybeSingle();
  if (payment.error || !payment.data?.payment_intent_id) throw Error("PAYMENT_UNAVAILABLE");
  const stripe = getStripe();
  const intent = await stripe.paymentIntents.retrieve(payment.data.payment_intent_id, {
    expand: ["latest_charge.balance_transaction"],
  });
  const amount = Math.round(Number(order.data.amount) * 100),
    currency = String(order.data.currency).toLowerCase();
  if (
    intent.metadata.order_id !== orderId ||
    intent.transfer_data ||
    intent.on_behalf_of ||
    intent.currency !== currency ||
    intent.amount_received !== amount
  )
    throw Error("PAYMENT_BINDING_MISMATCH");
  const charge: Stripe.Charge | null =
    typeof intent.latest_charge === "string"
      ? await stripe.charges.retrieve(intent.latest_charge, { expand: ["balance_transaction"] })
      : intent.latest_charge;
  if (
    !charge ||
    !charge.paid ||
    charge.livemode === isStripeTestMode() ||
    charge.currency !== currency ||
    charge.amount !== amount ||
    (typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : charge.payment_intent?.id) !== intent.id
  )
    throw Error("CHARGE_UNAVAILABLE");
  const tx =
    typeof charge.balance_transaction === "string"
      ? await stripe.balanceTransactions.retrieve(charge.balance_transaction)
      : charge.balance_transaction;
  if (
    !tx ||
    tx.currency !== currency ||
    tx.amount !== amount ||
    !Number.isSafeInteger(tx.fee) ||
    tx.fee < 0
  )
    throw Error("PROCESSOR_COST_PENDING");
  const result = await db.from("order_processor_costs").upsert(
    {
      order_id: orderId,
      seller_id: sellerId,
      fee_minor: tx.fee,
      charged_amount_minor: amount,
      currency: currency.toUpperCase(),
      payer: "platform",
      balance_transaction_id: tx.id,
      live_mode: charge.livemode,
      checked_by: actor,
      checked_at: new Date().toISOString(),
    },
    { onConflict: "order_id" },
  );
  if (result.error) throw Error("COST_STORAGE_UNAVAILABLE");
  return {
    fee: tx.fee / 100,
    currency: currency.toUpperCase(),
    payer: "platform" as const,
    testMode: !charge.livemode,
  };
}
