// src/app/[locale]/api/orders/route.ts
import {
  getCollection,
  COLLECTIONS,
  toObjectId,
  isValidObjectId,
  setLastUpdated,
  updateUserLastActivity,
} from "@/lib/db/mongodb";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { requirePermission } from "@/lib/auth/rbac";
import { appendCustomerLedgerEntry, reconcilePartyBalanceServer } from "@/lib/ledger/customer-ledger";
import { parseSafeDate } from "@/lib/date-utils";
import {
  buildStoredOrderPayment,
  getPaymentSplits,
} from "@/lib/payment-methods/payment-splits";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  
  const authCheck = await requirePermission("sales.view_invoice");
  if (!authCheck.allowed) return authCheck.response!;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") || "1");
  const limitParam = searchParams.get("limit");
  const limit = limitParam === "-1" ? 0 : parseInt(limitParam || "10");
  const search = searchParams.get("search") || "";
  const status = searchParams.get("status") || "all";
  const skip = limit > 0 ? (page - 1) * limit : 0;

  const ordersCollection = await getCollection(COLLECTIONS.ORDERS);
  const customersCollection = await getCollection(COLLECTIONS.CUSTOMERS);

  // Build query
  const query: any = { user_id: toObjectId(user.id) };
  if (search) {
    query.invoice_no = { $regex: search, $options: "i" };
  }
  if (status !== "all") {
    query.status = status;
  }

  // Get total count
  const totalCount = await ordersCollection.countDocuments(query);
  const totalPages = limit > 0 ? Math.ceil(totalCount / limit) : 1;

  // Get orders for the user
  const orders = await ordersCollection
    .find(query)
    .sort({ sale_date: -1, created_at: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();

  // Get customer data for each order
  const ordersWithCustomers = await Promise.all(
    orders.map(async (order) => {
      const customer = await customersCollection.findOne(
        { _id: order.customer_id },
        { projection: { name: 1, email: 1, phone: 1 } },
      );

      return {
        id: order._id.toString(),
        customer_id: order.customer_id.toString(),
        total_amount: order.total_amount,
        subtotal: order.subtotal || order.total_amount,
        user_id: order.user_id.toString(),
        status: order.status,
        created_at: order.created_at,
        sale_date: order.sale_date || order.created_at,
        due_date: order.due_date || null,
        invoice_no: order.invoice_no || null,
        items: order.items || [],
        charges: order.charges || [],
        overallDiscount: order.overallDiscount || 0,
        shippingCharges: order.shippingCharges || 0,
        customer: customer
          ? {
              name: customer.name,
              email: customer.email,
              phone: customer.phone,
            }
          : null,
        payment: order.payment || null,
        notes: order.customer_notes || "",
        customer_notes: order.customer_notes || "",
      };
    }),
  );

  await updateUserLastActivity();
  return NextResponse.json({
    orders: ordersWithCustomers,
    totalCount,
    totalPages,
    currentPage: page
  });
}

export async function POST(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authCheck = await requirePermission("sales.create_invoice");
  if (!authCheck.allowed) return authCheck.response!;

  const {
    customerId,
    paymentMethodId,
    products,
    total,
    noPaymentAtAll,
    paidAmount,
    invoiceNo,
    saleDate,
    dueDate,
    subtotal,
    charges,
    overallDiscount,
    shippingCharges,
    paymentDate,
    payment,
    quotationId,
    customerNotes,
  } = await request.json();

  try {
    const ordersCollection = await getCollection(COLLECTIONS.ORDERS);
    const transactionsCollection = await getCollection(
      COLLECTIONS.TRANSACTIONS,
    );
    const paymentMethodCollection = await getCollection(
      COLLECTIONS.PAYMENT_METHODS,
    );
    const customersCollection = await getCollection(COLLECTIONS.CUSTOMERS);
    const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);

    // Idempotency check: prevent duplicate order creation for the same invoice_no
    if (invoiceNo && typeof invoiceNo === "string") {
      const existingOrder = await ordersCollection.findOne({
        user_id: toObjectId(user.id),
        invoice_no: invoiceNo,
      });
      if (existingOrder) {
        const customer = await customersCollection.findOne(
          { _id: existingOrder.customer_id },
          { projection: { name: 1 } },
        );
        await updateUserLastActivity(user.id);
        return NextResponse.json({
          id: existingOrder._id.toString(),
          customer_id: existingOrder.customer_id.toString(),
          total_amount: existingOrder.total_amount,
          user_id: existingOrder.user_id.toString(),
          status: existingOrder.status,
          created_at: existingOrder.created_at,
          customer: customer ? { name: customer.name } : null,
        });
      }
    }
    
    const resolvePaymentMethodId = async (
      rawValue: unknown,
    ): Promise<string | null> => {
      if (typeof rawValue !== "string") return null;
      const value = rawValue.trim();
      if (!value) return null;

      const lower = value.toLowerCase();
      if (lower === "cash" || lower === "cheque") {
        return lower;
      }
      if (isValidObjectId(value)) {
        return value;
      }

      const methodDoc = await paymentMethodCollection.findOne(
        {
          user_id: toObjectId(user.id),
          bank_name: { $regex: new RegExp(`^${escapeRegex(value)}$`, "i") },
        },
        { projection: { _id: 1 } },
      );

      return methodDoc?._id
        ? (methodDoc._id as { toString: () => string }).toString()
        : null;
    };
    const resolvedPaymentMethodId = await resolvePaymentMethodId(
      payment?.method ?? paymentMethodId,
    );
    const incomingSplits = getPaymentSplits({
      payment: {
        ...(payment || {}),
        paid_amount: payment?.paidAmount ?? paidAmount,
        no_payment_at_all: payment?.noPaymentAtAll ?? noPaymentAtAll,
        method: payment?.method ?? paymentMethodId,
      },
    });
    const resolvedSplits: { method: string; amount: number }[] = [];
    for (const split of incomingSplits) {
      const method = await resolvePaymentMethodId(split.method);
      if (method && split.amount > 0) {
        resolvedSplits.push({ method, amount: split.amount });
      }
    }
    const storedPayment = buildStoredOrderPayment({
      splits: resolvedSplits,
      method: resolvedPaymentMethodId,
      paidAmount: payment?.paidAmount ?? paidAmount ?? 0,
      paidDate: payment?.paidDate ?? paymentDate ?? null,
      noPaymentAtAll: payment?.noPaymentAtAll ?? noPaymentAtAll ?? false,
    });

    // Build order items array - fetch product names from DB when needed
    const orderItems = await Promise.all(
      products.map(
        async (product: {
          id: string;
          name?: string;
          description?: string;
          quantity: number;
          quantity_str?: string;
          quantityType?: "prime" | "damaged";
          price: number;
          discount?: number;
          discountType?: "value" | "percentage";
          unit_of_measurement?: string;
          cost_price?: number;
        }) => {
          let productName = product.name;
          let productDescription = product.description;
          let productUom = product.unit_of_measurement;
          let productCostPrice = product.cost_price || 0;
          const productId = isValidObjectId(product.id)
            ? toObjectId(product.id)
            : null;

          if (
            productId &&
            (!productName || !productDescription || !productUom || !productCostPrice)
          ) {
            const productDoc = await productsCollection.findOne(
              { _id: productId },
              {
                projection: { name: 1, description: 1, unit_of_measurement: 1, cost_price: 1, purchase_price: 1 },
              },
            );
            if (productDoc) {
              productName = productName || productDoc.name;
              productDescription = productDescription || productDoc.description;
              productUom = productUom || productDoc.unit_of_measurement;
              productCostPrice = productCostPrice || Number(productDoc.cost_price) || Number(productDoc.purchase_price) || 0;
            }
          }

          return {
            product_id: productId,
            name: productName,
            description: productDescription,
            quantity: product.quantity,
            quantity_str: product.quantity_str || String(product.quantity),
            quantityType: product.quantityType || "prime",
            price: product.price,
            discount: product.discount || 0,
            discountType: product.discountType || "value",
            unit_of_measurement: productUom,
            cost_price: productCostPrice,
          };
        },
      ),
    );

    const now = new Date();
    // Insert the order with embedded items and updated_at
    const orderResult = await ordersCollection.insertOne({
      customer_id: toObjectId(customerId),
      total_amount: total,
      subtotal: typeof subtotal === "number" ? subtotal : total,
      invoice_no: invoiceNo ?? null,
      sale_date: parseSafeDate(saleDate || now),
      due_date: dueDate ? parseSafeDate(dueDate) : null,
      charges: Array.isArray(charges) ? charges : [],
      overallDiscount: typeof overallDiscount === "number" ? overallDiscount : 0,
      shippingCharges: typeof shippingCharges === "number" ? shippingCharges : 0,
      customer_notes: customerNotes || null,
      items: orderItems,
      payment: storedPayment
        ? {
            ...storedPayment,
            paid_date: storedPayment.paid_date
              ? parseSafeDate(storedPayment.paid_date)
              : null,
          }
        : null,
      user_id: toObjectId(user.id),
      status: "completed",
      created_at: now,
      updated_at: now, // ✅ added updated_at
    });

    if (!orderResult.insertedId) {
      throw new Error("Failed to create order");
    }

    const orderId = orderResult.insertedId;

    // Update quotation status if conversion
    if (quotationId && isValidObjectId(quotationId)) {
      const quotationsCollection = await getCollection(COLLECTIONS.QUOTATIONS);
      await setLastUpdated(quotationsCollection, {
        _id: toObjectId(quotationId),
        user_id: toObjectId(user.id)
      }, {
        status: "converted",
        converted_to_invoice_id: orderId
      });
    }

    // Insert the transaction record (optional)
    const paymentInfo = storedPayment || {
      method: null,
      paid_amount: paidAmount,
      paid_date: paymentDate,
      no_payment_at_all: noPaymentAtAll,
    };

    if (
      !paymentInfo.no_payment_at_all &&
      (typeof paymentInfo.paid_amount === "number"
        ? paymentInfo.paid_amount > 0
        : true)
    ) {
      const splitsToRecord =
        resolvedSplits.length > 0
          ? resolvedSplits
          : [
              {
                method: resolvedPaymentMethodId,
                amount:
                  typeof paymentInfo.paid_amount === "number"
                    ? paymentInfo.paid_amount
                    : total,
              },
            ];

      for (const split of splitsToRecord) {
        const transactionDoc: any = {
          order_id: orderId,
          amount: split.amount,
          user_id: toObjectId(user.id),
          status: "completed",
          category: "selling",
          type: "income",
          description: `Payment for order #${orderId.toString()}`,
          payment_date: paymentInfo.paid_date
            ? parseSafeDate(paymentInfo.paid_date)
            : paymentDate
              ? parseSafeDate(paymentDate)
              : now,
          created_at: now,
        };
        if (split.method === "cash" || split.method === "cheque") {
          transactionDoc.payment_method_id = split.method;
        } else {
          transactionDoc.payment_method_id =
            split.method && isValidObjectId(split.method)
              ? toObjectId(split.method)
              : null;
        }
        const transactionResult =
          await transactionsCollection.insertOne(transactionDoc);

        if (!transactionResult.acknowledged) {
          await ordersCollection.deleteOne({ _id: orderId });
          throw new Error("Failed to create transaction");
        }
      }
    }

    // Deduct stock from products (only for goods type)
    for (const item of orderItems) {
      if (!item.product_id || !isValidObjectId(item.product_id.toString())) {
        continue;
      }
      const productDoc = await productsCollection.findOne(
        { _id: item.product_id },
        {
          projection: {
            type: 1,
            quantity: 1,
            in_stock: 1,
            damaged_quantity: 1,
            cost_price: 1,
            cost_price_str: 1,
            purchase_price: 1,
          },
        },
      );
      if (!productDoc) continue;

      const productType = (productDoc as { type?: string }).type;
      const isGoods =
        !productType || productType === "goods" || productType === "good";
      if (!isGoods) continue;

      const orderQty = item.quantity || 0;
      if (orderQty <= 0) continue;

      const quantityType =
        (item as { quantityType?: string }).quantityType || "prime";
      const isDamaged = quantityType === "damaged";

      if (isDamaged) {
        const currentQty = parseFloat(productDoc.damaged_quantity?.toString() || "0");
        const newQty = Math.round((currentQty - parseFloat(orderQty.toString())) * 100000) / 100000;
        await productsCollection.updateOne(
          { _id: item.product_id },
          { $set: { damaged_quantity: newQty } },
        );
      } else {
        const { adjustStock } = await import('@/lib/db/stock-manager');
        await adjustStock(item.product_id.toString(), user.id, -orderQty);

        // FIFO Batch consumption & COGS tracking
        try {
          const { getValuationMethod, consumeBatchesOnSaleServer } = await import('@/lib/inventory/valuation-engine');
          const valuationMethod = await getValuationMethod(user.id);
          const rawCost = (productDoc as any).cost_price ?? (productDoc as any).purchase_price ?? item.cost_price;
          const fallbackCost = Number(rawCost) || 0;

          if (valuationMethod === "fifo") {
            const consumption = await consumeBatchesOnSaleServer({
              userId: user.id,
              productId: item.product_id.toString(),
              saleQty: orderQty,
              orderId: orderId.toString(),
              fallbackCostPrice: fallbackCost,
            });

            item.batch_splits = consumption.consumed_batches;
            item.cost_price = consumption.effective_unit_cost;
            item.total_cogs = consumption.total_cogs;
            item.unfulfilled_quantity = consumption.remaining_unfulfilled_qty;
            item.unfulfilled_cost_price = consumption.remaining_unfulfilled_qty > 0 ? consumption.unfulfilled_cost_price : 0;
            item.is_oversold = consumption.remaining_unfulfilled_qty > 0;
          } else {
            const curStock = parseFloat((productDoc as any).quantity?.toString() || (productDoc as any).in_stock?.toString() || "0");
            const isDeficit = (curStock < orderQty) || fallbackCost <= 0;
            item.cost_price = fallbackCost;
            item.total_cogs = Math.round(orderQty * fallbackCost * 100) / 100;
            item.unfulfilled_quantity = isDeficit ? Math.max(0, orderQty - Math.max(0, curStock)) : 0;
            item.is_oversold = isDeficit;
          }
        } catch (fifoErr) {
          console.error("Error consuming FIFO batches on sale:", fifoErr);
        }
      }

      // Update product master with latest selling price used during sale
      if (item.price !== undefined && item.price !== null && Number(item.price) > 0) {
        const salePriceNum = Number(item.price);
        await productsCollection.updateOne(
          { _id: item.product_id },
          {
            $set: {
              sell_price: salePriceNum,
              sell_price_str: salePriceNum.toString(),
              price: salePriceNum,
              updated_at: new Date(),
            },
          }
        );
      }
    }

    // Persist enriched items (with batch_splits and COGS) on the order document
    await ordersCollection.updateOne(
      { _id: orderId },
      { $set: { items: orderItems } }
    );

    // Ledger event: order increases balance (customer owes more)
    await appendCustomerLedgerEntry({
      userId: user.id,
      customerId,
      eventKey: `order_debit:${orderId.toString()}`,
      eventType: "order_debit",
      eventSource: "order",
      eventSourceId: orderId.toString(),
      amountDelta: total,
      effectiveAt: parseSafeDate(saleDate || now),
      metadata: {
        invoice_no: invoiceNo || null,
        total_amount: total,
      },
    });

    // If payment was made at order time, deduct from balance
    const paidAtOrder = storedPayment?.paid_amount || 0;
    if (storedPayment && !storedPayment.no_payment_at_all && paidAtOrder > 0) {
      await appendCustomerLedgerEntry({
        userId: user.id,
        customerId,
        eventKey: `order_payment_credit:${orderId.toString()}`,
        eventType: "order_payment_credit",
        eventSource: "order",
        eventSourceId: orderId.toString(),
        amountDelta: -paidAtOrder,
        effectiveAt: parseSafeDate(
          storedPayment.paid_date || saleDate || paymentDate || now
        ),
        metadata: {
          invoice_no: invoiceNo || null,
          paid_amount: paidAtOrder,
        },
      });
    }

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    // Get customer data
    const customer = await customersCollection.findOne(
      { _id: toObjectId(customerId) },
      { projection: { name: 1 } },
    );

    const orderData = await ordersCollection.findOne({ _id: orderId });

    await updateUserLastActivity();
    return NextResponse.json({
      id: orderData?._id.toString(),
      customer_id: orderData?.customer_id.toString(),
      total_amount: orderData?.total_amount,
      user_id: orderData?.user_id.toString(),
      status: orderData?.status,
      created_at: orderData?.created_at,
      customer: customer ? { name: customer.name } : null,
    });
  } catch (error) {
    console.error("Order creation error:", error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id || !isValidObjectId(id)) {
    return NextResponse.json({ success: true, message: "Local order ignored" });
  }

  try {
    const ordersCollection = await getCollection(COLLECTIONS.ORDERS);
    const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);
    const orderId = toObjectId(id);

    // Find the order first to get items and customer info
    const order = await ordersCollection.findOne({
      _id: orderId,
      user_id: toObjectId(user.id),
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // 1. Revert stock deduction
    if (order.items && Array.isArray(order.items)) {
      await Promise.all(
        order.items.map(async (item: any) => {
          if (!item.product_id || !isValidObjectId(item.product_id.toString())) {
            return;
          }

          const productDoc = await productsCollection.findOne(
            { _id: toObjectId(item.product_id.toString()) },
            { projection: { type: 1, quantity: 1, in_stock: 1, damaged_quantity: 1 } }
          );

          if (!productDoc) return;

          const productType = (productDoc as { type?: string }).type;
          const isGoods = !productType || productType === "goods" || productType === "good";
          if (!isGoods) return;

          const orderQty = item.quantity || 0;
          if (orderQty <= 0) return;

          const quantityType = (item as { quantityType?: string }).quantityType || "prime";
          const isDamaged = quantityType === "damaged";

          let stockField: string;
          if (isDamaged) {
            stockField = "damaged_quantity";
          } else {
            const productQuantity = (productDoc as { quantity?: number }).quantity;
            const productInStock = (productDoc as { in_stock?: number }).in_stock;
            stockField = productQuantity !== undefined && productQuantity !== null
              ? "quantity"
              : productInStock !== undefined && productInStock !== null
                ? "in_stock"
                : "quantity";
          }

          // Increment stock back
          await productsCollection.updateOne(
            { _id: toObjectId(item.product_id.toString()) },
            { $inc: { [stockField]: orderQty } }
          );

          // Restore consumed FIFO batches if present
          if (!isDamaged && item.batch_splits && Array.isArray(item.batch_splits) && item.batch_splits.length > 0) {
            try {
              const { restoreBatchesOnSaleRevertServer } = await import('@/lib/inventory/valuation-engine');
              await restoreBatchesOnSaleRevertServer({
                userId: user.id,
                consumedBatches: item.batch_splits,
              });
            } catch (batchErr) {
              console.error("Error restoring batch splits on order delete:", batchErr);
            }
          }
        })
      );
    }

    // 2. Remove associated ledger entries and update balance
    const ledgerCollection = await getCollection(COLLECTIONS.CUSTOMER_LEDGER_ENTRIES);
    const eventSourceObjId = isValidObjectId(id) ? toObjectId(id) : null;
    const ledgerQuery = {
      user_id: toObjectId(user.id),
      $or: eventSourceObjId
        ? [{ event_source_id: eventSourceObjId }, { event_source_id: id }]
        : [{ event_source_id: id }]
    };
    const ledgerEntries = await ledgerCollection.find(ledgerQuery).toArray();

    const totalDelta = ledgerEntries.reduce((sum, entry) => sum + (entry.amount_delta || 0), 0);

    await ledgerCollection.deleteMany(ledgerQuery);

    if (totalDelta !== 0 && order.customer_id) {
      const balanceStateCollection = await getCollection(COLLECTIONS.PARTY_BALANCE_STATE);
      const partiesCollection = await getCollection(COLLECTIONS.PARTIES);
      
      await balanceStateCollection.updateOne(
        { user_id: toObjectId(user.id), party_id: toObjectId(order.customer_id.toString()) },
        { $inc: { current_balance: -totalDelta } }
      );

      await partiesCollection.updateOne(
        { _id: toObjectId(order.customer_id.toString()), user_id: toObjectId(user.id) },
        { $inc: { balance: -totalDelta } }
      );
    }

    // 3. Remove associated transactions
    const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
    await transactionsCollection.deleteMany({
      user_id: toObjectId(user.id),
      $or: eventSourceObjId
        ? [{ order_id: eventSourceObjId }, { order_id: id }]
        : [{ order_id: id }]
    });

    // 4. Delete the order itself
    const result = await ordersCollection.deleteOne({
      _id: orderId,
      user_id: toObjectId(user.id),
    });

    if (result.deletedCount === 0) {
      throw new Error("Failed to delete order");
    }

    if (order.customer_id) {
      try {
        await reconcilePartyBalanceServer(user.id, order.customer_id.toString());
      } catch (recErr) {
        console.error("Error reconciling party balance on order delete:", recErr);
      }
    }

    // Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({ success: true, message: "Order deleted successfully" });
  } catch (error) {
    console.error("Order deletion error:", error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}

  