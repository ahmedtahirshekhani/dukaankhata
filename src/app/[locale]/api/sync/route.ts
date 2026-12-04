import { getCollection, COLLECTIONS, toObjectId, isValidObjectId } from '@/lib/db/mongodb';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/utils';

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser() as { id: string } | null;
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const lastSyncStr = searchParams.get('last_sync');
    let query: any = { user_id: toObjectId(user.id) };

    if (lastSyncStr) {
      const lastSyncDate = new Date(lastSyncStr);
      if (!isNaN(lastSyncDate.getTime())) {
         query.updated_at = { $gte: lastSyncDate };
      }
    }

    const mapData = (docs: any[]) => docs.map(d => {
      const mapped = { ...d, id: d._id.toString(), _id: undefined };
      if (mapped.role_id && typeof mapped.role_id === 'object') mapped.role_id = mapped.role_id.toString();
      if (mapped.permission_id && typeof mapped.permission_id === 'object') mapped.permission_id = mapped.permission_id.toString();
      if (mapped.user_id && typeof mapped.user_id === 'object') mapped.user_id = mapped.user_id.toString();
      if (mapped.owner_id && typeof mapped.owner_id === 'object') mapped.owner_id = mapped.owner_id.toString();
      if (mapped.party_id && typeof mapped.party_id === 'object') mapped.party_id = mapped.party_id.toString();
      if (mapped.product_id && typeof mapped.product_id === 'object') mapped.product_id = mapped.product_id.toString();
      if (mapped.source_id && typeof mapped.source_id === 'object') mapped.source_id = mapped.source_id.toString();
      if (mapped.payment_method_id && typeof mapped.payment_method_id === 'object') mapped.payment_method_id = mapped.payment_method_id.toString();
      return mapped;
    });

    const collectionsToFetch = [
      { name: 'products', key: COLLECTIONS.PRODUCTS },
      { name: 'parties', key: COLLECTIONS.PARTIES },
      { name: 'orders', key: COLLECTIONS.ORDERS },
      { name: 'party_transactions', key: COLLECTIONS.PARTY_TRANSACTIONS },
      { name: 'party_ledger_entries', key: COLLECTIONS.PARTY_LEDGER_ENTRIES },
      { name: 'party_balance_state', key: COLLECTIONS.PARTY_BALANCE_STATE },
      { name: 'purchase_bills', key: COLLECTIONS.PURCHASE_BILLS },
      { name: 'expenses', key: COLLECTIONS.EXPENSES },
      { name: 'quotations', key: COLLECTIONS.QUOTATIONS },
      { name: 'categories', key: COLLECTIONS.CATEGORIES },
      { name: 'branches', key: COLLECTIONS.BRANCHES },
      { name: 'payment_methods', key: COLLECTIONS.PAYMENT_METHODS },
      { name: 'vendor_transactions', key: COLLECTIONS.VENDOR_TRANSACTIONS },
      { name: 'sale_return_transactions', key: COLLECTIONS.SALE_RETURN_TRANSACTIONS },
      { name: 'purchase_return_transactions', key: COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS },
      { name: 'transactions', key: COLLECTIONS.TRANSACTIONS },
      { name: 'subscriptions', key: COLLECTIONS.SUBSCRIPTIONS },
      { name: 'configurations', key: COLLECTIONS.CONFIGURATIONS },
      { name: 'inventory_batches', key: COLLECTIONS.INVENTORY_BATCHES },
      { name: 'stock_adjustments', key: COLLECTIONS.STOCK_ADJUSTMENTS },
      { name: 'cash_adjustments', key: COLLECTIONS.CASH_ADJUSTMENTS },
      { name: 'users', key: COLLECTIONS.USERS, scope: 'users_and_staff' },
      { name: 'modules', key: COLLECTIONS.MODULES, scope: 'global_active' },
      { name: 'permissions', key: COLLECTIONS.PERMISSIONS, scope: 'global_active' },
      { name: 'roles', key: COLLECTIONS.ROLES, scope: 'owner_id' },
      { name: 'role_permissions', key: COLLECTIONS.ROLE_PERMISSIONS, scope: 'global' },
      { name: 'user_roles', key: COLLECTIONS.USER_ROLES, scope: 'shop_roles' },
    ];

    const result: Record<string, any[]> = {};
    
    // Pre-fetch shop roles & staff IDs once for efficiency
    const rolesColl = await getCollection(COLLECTIONS.ROLES);
    const userRolesColl = await getCollection(COLLECTIONS.USER_ROLES);
    const shopRoles = await rolesColl.find({ owner_id: toObjectId(user.id) }).toArray();
    const shopRoleIds = shopRoles.map((r: any) => r._id);
    const shopUserRoles = shopRoleIds.length ? await userRolesColl.find({ role_id: { $in: shopRoleIds } }).toArray() : [];
    const staffIds = shopUserRoles.map((ur: any) => ur.user_id);

    // Fetch all collections in parallel via Promise.all
    await Promise.all(
      collectionsToFetch.map(async (col) => {
        const dbCol = await getCollection(col.key);
        
        let currentQuery: any = { ...query };
        if (col.scope === 'global') {
          currentQuery = {};
        } else if (col.scope === 'global_active') {
          currentQuery = { isActive: true };
        } else if (col.scope === 'owner_id') {
          currentQuery = { owner_id: toObjectId(user.id) };
        } else if (col.scope === 'none') {
          currentQuery = { _id: toObjectId(user.id) };
        } else if (col.scope === 'users_and_staff') {
          currentQuery = {
            $or: [
              { _id: toObjectId(user.id) },
              ...(staffIds.length > 0 ? [{ _id: { $in: staffIds } }] : []),
              { owner_id: toObjectId(user.id) }
            ]
          };
        } else if (col.scope === 'shop_roles') {
          currentQuery = { role_id: { $in: shopRoleIds } };
        }
        
        if (query.updated_at && col.scope !== 'global' && col.key !== COLLECTIONS.USER_ROLES && col.key !== COLLECTIONS.ROLE_PERMISSIONS) {
          currentQuery.updated_at = query.updated_at;
        }

        const docs = await dbCol.find(currentQuery).toArray();
        result[col.name] = mapData(docs);
      })
    );

    // Fetch pending invitations for this shop owner and synthesize as pending users and user_roles
    const invColl = await getCollection(COLLECTIONS.INVITATIONS);
    const pendingInvites = await invColl.find({
      owner_id: toObjectId(user.id),
      status: "pending"
    }).toArray();

    const pendingUserDocs: any[] = [];
    const pendingUserRoleDocs: any[] = [];

    pendingInvites.forEach(inv => {
      const invId = `inv-${inv._id.toString()}`;
      pendingUserDocs.push({
        id: invId,
        name: "Pending Invite",
        email: inv.email,
        role: "staff",
        is_pending: true,
        created_at: inv.created_at || new Date(),
        updated_at: inv.last_sent_at || inv.created_at || new Date()
      });

      pendingUserRoleDocs.push({
        id: `ur-${invId}`,
        user_id: invId,
        role_id: inv.role_id ? inv.role_id.toString() : null
      });
    });

    result.users = [...(result.users || []), ...pendingUserDocs];
    result.user_roles = [...(result.user_roles || []), ...pendingUserRoleDocs];

    // Reconcile party balance for parties with 0 active transactions
    if (result.parties && Array.isArray(result.parties)) {
      const activeOrders = (result.orders || []).filter((o: any) => o.status !== "cancelled" && o.status !== "deleted" && o.is_delete !== 1 && o.is_delete !== "1");
      const activePbs = (result.purchase_bills || []).filter((b: any) => b.status !== "cancelled" && b.status !== "deleted" && b.is_delete !== 1 && b.is_delete !== "1");
      const activeSrs = (result.sale_return_transactions || []).filter((r: any) => r.status !== "cancelled" && r.status !== "deleted" && r.is_delete !== 1 && r.is_delete !== "1");
      const activePrs = (result.purchase_return_transactions || []).filter((r: any) => r.status !== "cancelled" && r.status !== "deleted" && r.is_delete !== 1 && r.is_delete !== "1" && r.is_deleted !== true);
      const activePts = (result.party_transactions || []).filter((t: any) => t.status !== "cancelled" && t.status !== "deleted" && t.is_delete !== 1 && t.is_delete !== "1");

      const partiesCol = await getCollection(COLLECTIONS.PARTIES);
      const balanceStateCol = await getCollection(COLLECTIONS.PARTY_BALANCE_STATE);

      for (const p of result.parties) {
        const pId = p.id;
        const hasOrder = activeOrders.some((o: any) => String(o.customer_id || o.customerId || o.party_id || o.partyId || "") === pId);
        const hasPb = activePbs.some((b: any) => String(b.party_id || b.partyId || "") === pId);
        const hasSr = activeSrs.some((r: any) => String(r.customerId || r.customer_id || r.party_id || r.partyId || "") === pId);
        const hasPr = activePrs.some((r: any) => String(r.partyId || r.party_id || "") === pId);
        const hasPt = activePts.some((t: any) => String(t.customerId || t.customer_id || t.party_id || t.partyId || "") === pId);

        if (!hasOrder && !hasPb && !hasSr && !hasPr && !hasPt) {
          const trueBal = Number(p.opening_balance ?? 0);
          if (p.balance !== trueBal) {
            p.balance = trueBal;
            if (pId && isValidObjectId(pId)) {
              await partiesCol.updateOne(
                { _id: toObjectId(pId) },
                { $set: { balance: trueBal, updated_at: new Date() } }
              );
              await balanceStateCol.updateOne(
                { user_id: toObjectId(user.id), party_id: toObjectId(pId) },
                { $set: { current_balance: trueBal, updated_at: new Date() } },
                { upsert: true }
              );
            }
          }
        }
      }
    }

    console.log('SYNC RESULT:', {
      payment_methods: result.payment_methods?.length,
      permissions: result.permissions?.length,
      modules: result.modules?.length,
      users: result.users?.length,
      pending_invites: pendingInvites.length,
    });

    return NextResponse.json({
      data: result,
      server_timestamp: new Date().toISOString()
    });

  } catch (error: any) {
    console.error('Sync error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
