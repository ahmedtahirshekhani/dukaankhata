
// src/app/[locale]/api/products/route.ts
import { getCollection, COLLECTIONS, toObjectId, setLastUpdated, updateUserLastActivity } from '@/lib/db/mongodb'
import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth/utils'
import { requirePermission } from "@/lib/auth/rbac";
import { parseSafeOpeningDate } from "@/lib/date-utils";

export async function GET(request: Request) {
  const user = await getCurrentUser() as { id: string } | null
  
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const authCheck = await requirePermission("products.view");
  if (!authCheck.allowed) return authCheck.response!;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const page = parseInt(searchParams.get("page") || "1");
  const limitParam = searchParams.get("limit");
  const limit = limitParam === "-1" ? 0 : parseInt(limitParam || "10");
  const search = searchParams.get("search") || "";
  const skip = limit > 0 ? (page - 1) * limit : 0;

  const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);
  
  const query: any = { user_id: toObjectId(user.id) };
  if (type && type !== 'all') {
    query.type = type;
  }

  if (search) {
    query.$or = [
      { name: { $regex: search, $options: "i" } },
      { sku: { $regex: search, $options: "i" } },
      { description: { $regex: search, $options: "i" } },
      { category: { $regex: search, $options: "i" } },
    ];
  }

  const totalCount = await productsCollection.countDocuments(query);
  const totalPages = limit > 0 ? Math.ceil(totalCount / limit) : 1;

  const data = await productsCollection
    .find(query)
    .sort({ created_at: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();

  // Convert _id to id for consistency
  const products = data.map(product => ({
    ...product,
    id: product._id.toString(),
    _id: undefined,
  }));

  await updateUserLastActivity();
  return NextResponse.json({
    products,
    totalCount,
    totalPages,
    currentPage: page
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser() as { id: string } | null
  
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const authCheck = await requirePermission("products.create");
  if (!authCheck.allowed) return authCheck.response!;

  const newProduct = await request.json();
  const now = new Date();
  const createdAt = newProduct.created_at ? parseSafeOpeningDate(newProduct.created_at) : parseSafeOpeningDate(now);

  const initQty = Number(newProduct.initial_quantity ?? newProduct.opening_stock ?? newProduct.quantity ?? newProduct.in_stock) || 0;
  const initCost = Number(newProduct.initial_cost ?? newProduct.cost_price ?? newProduct.purchase_price) || 0;

  const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);
  const result = await productsCollection.insertOne({
    ...newProduct,
    initial_quantity: initQty,
    opening_stock: initQty,
    initial_cost: initCost,
    user_id: toObjectId(user.id),
    created_at: createdAt,
    updated_at: now,
  });

  if (!result.insertedId) {
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  }

  // Create opening stock batch if initial quantity is present
  if (initQty > 0) {
    try {
      const batchesCollection = await getCollection(COLLECTIONS.INVENTORY_BATCHES);
      await batchesCollection.insertOne({
        user_id: toObjectId(user.id),
        product_id: result.insertedId,
        source_type: "opening_stock",
        source_id: result.insertedId.toString(),
        batch_number: "OPENING",
        initial_quantity: initQty,
        remaining_quantity: initQty,
        cost_price: initCost,
        status: "active",
        batch_date: createdAt,
        created_at: createdAt,
        updated_at: now,
      });
    } catch (bErr) {
      console.error("Failed to create opening stock batch:", bErr);
    }
  }

  // ✅ Update user's last activity
  const usersCollection = await getCollection(COLLECTIONS.USERS);
  await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

  const product = await productsCollection.findOne({ _id: result.insertedId });

  await updateUserLastActivity();
  return NextResponse.json({
    ...product,
    id: product?._id.toString(),
    _id: undefined,
  })
}