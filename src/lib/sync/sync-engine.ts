import { db, SyncOperation } from '../db/offline-db';
import { toast } from 'sonner';

export function getWorkspaceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const infoStr = localStorage.getItem('tenant_info');
    if (infoStr) {
      const info = JSON.parse(infoStr);
      return info.userId || '';
    }
  } catch (e) {}
  return '';
}

export function getSyncTimestampKey(workspaceId?: string): string {
  const id = workspaceId ?? getWorkspaceId();
  return id ? `last_sync_timestamp_${id}` : 'last_sync_timestamp';
}

export function hasCompletedInitialSync(): boolean {
  if (typeof window === 'undefined') return false;
  const key = getSyncTimestampKey();
  return !!(localStorage.getItem(key) || localStorage.getItem('last_sync_timestamp'));
}

function persistSyncTimestamp(serverTimestamp: string, workspaceId?: string) {
  const key = getSyncTimestampKey(workspaceId);
  localStorage.setItem(key, serverTimestamp);
  localStorage.setItem('last_sync_timestamp', serverTimestamp);
}

export type SyncPullPhase = 'core' | 'rest' | 'full';

export class SyncEngine {
  
  private static isPullingData = false;

  static async pullInitialData(force = false, options: { phase?: SyncPullPhase; skipTimestamp?: boolean } = {}) {
    if (this.isPullingData) return true;
    
    try {
      if (typeof window !== 'undefined' && !force) {
        const lastLocalSync = localStorage.getItem('last_local_sync_time');
        if (lastLocalSync) {
          const timeSinceLastSync = Date.now() - parseInt(lastLocalSync);
          // If synced within the last 120 seconds, skip (throttle)
          if (timeSinceLastSync < 120000) {
            console.log(`Skipping sync, last sync was only ${Math.round(timeSinceLastSync/1000)}s ago.`);
            return true;
          }
        }
      }

      this.isPullingData = true;
      if (typeof window !== 'undefined') {
        // Optimistically set the last sync time to avoid duplicate syncs on quick refreshes
        // even if the first sync hasn't completed yet
        localStorage.setItem('last_local_sync_time', Date.now().toString());
      }
      const workspaceId = getWorkspaceId();
      let lastSyncTimestamp = localStorage.getItem(getSyncTimestampKey(workspaceId)) || localStorage.getItem('last_sync_timestamp');
      
      if (lastSyncTimestamp) {
        // If essential RBAC tables are empty, the cache is outdated (prior to RBAC feature).
        // Ignore the timestamp to force a full resync and populate these tables.
        const modulesCount = await db.modules.count();
        if (modulesCount === 0) {
          console.warn("RBAC modules missing in local DB. Forcing full resync to recover from old cache.");
          lastSyncTimestamp = null;
        }
      }

      const params = new URLSearchParams();
      params.set('_t', String(Date.now()));
      if (lastSyncTimestamp && options.phase !== 'rest') {
        params.set('last_sync', lastSyncTimestamp);
      }
      if (options.phase && options.phase !== 'full') {
        params.set('phase', options.phase);
      }
      const url = `/api/sync?${params.toString()}`;
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch initial sync data');
      
      const { data, server_timestamp } = await response.json();
      
      // Save everything to IndexedDB
      await db.transaction('rw', 
        [db.products, db.parties, db.orders, 
        db.party_transactions, db.party_ledger_entries, db.party_balance_state,
        db.purchase_bills, db.expenses, db.quotations, db.categories, db.branches, db.payment_methods,
        db.vendor_transactions, db.sale_return_transactions, db.purchase_return_transactions,
        db.transactions, db.subscriptions, db.configurations,
        db.inventory_batches, db.stock_adjustments, db.cash_adjustments,
        db.users, db.modules, db.permissions, db.roles, db.role_permissions, db.user_roles],
        async () => {
          const promises = [];
          if (data.products?.length) promises.push(db.products.bulkPut(data.products));
          if (data.parties?.length) promises.push(db.parties.bulkPut(data.parties));
          if (data.orders?.length) promises.push(db.orders.bulkPut(data.orders));
          if (data.party_transactions?.length) promises.push(db.party_transactions.bulkPut(data.party_transactions));
          if (data.party_ledger_entries?.length) promises.push(db.party_ledger_entries.bulkPut(data.party_ledger_entries));
          if (data.party_balance_state?.length) promises.push(db.party_balance_state.bulkPut(data.party_balance_state));
          if (data.purchase_bills?.length) promises.push(db.purchase_bills.bulkPut(data.purchase_bills));
          if (data.expenses?.length) promises.push(db.expenses.bulkPut(data.expenses));
          if (data.quotations?.length) promises.push(db.quotations.bulkPut(data.quotations));
          if (data.categories?.length) promises.push(db.categories.bulkPut(data.categories));
          if (data.branches?.length) promises.push(db.branches.bulkPut(data.branches));
          if (data.vendor_transactions?.length) promises.push(db.vendor_transactions.bulkPut(data.vendor_transactions));
          if (data.sale_return_transactions?.length) promises.push(db.sale_return_transactions.bulkPut(data.sale_return_transactions));
          if (data.purchase_return_transactions?.length) {
            const localPrs = await db.purchase_return_transactions.toArray();
            const tempPrs = localPrs.filter((r: any) => r.id && !/^[0-9a-fA-F]{24}$/.test(String(r.id)));
            for (const loc of tempPrs) {
              const locRetNo = loc.return_number || loc.returnNumber;
              const matchedServer = data.purchase_return_transactions.find((srv: any) =>
                (srv.local_id && String(srv.local_id) === String(loc.id)) ||
                (locRetNo && (srv.return_number === locRetNo || srv.returnNumber === locRetNo))
              );
              if (matchedServer) await db.purchase_return_transactions.delete(loc.id);
            }
            promises.push(db.purchase_return_transactions.bulkPut(data.purchase_return_transactions));
          }
          if (data.transactions?.length) promises.push(db.transactions.bulkPut(data.transactions));
          if (data.subscriptions?.length) promises.push(db.subscriptions.bulkPut(data.subscriptions));
          if (data.inventory_batches?.length) {
            const localBatches = await db.inventory_batches.toArray();
            const tempBatches = localBatches.filter((b: any) => b.id && String(b.id).startsWith("local_adj_batch_"));
            for (const loc of tempBatches) {
              const matchedServer = data.inventory_batches.find((srv: any) =>
                srv.source_type === "stock_adjustment" &&
                String(srv.product_id) === String(loc.product_id) &&
                Number(srv.initial_quantity) === Number(loc.initial_quantity)
              );
              if (matchedServer) await db.inventory_batches.delete(loc.id);
            }
            promises.push(db.inventory_batches.bulkPut(data.inventory_batches));
          }
          if (data.stock_adjustments?.length) {
            const localAdjs = await db.stock_adjustments.toArray();
            const tempAdjs = localAdjs.filter((a: any) => a.id && String(a.id).startsWith("adj_"));
            for (const loc of tempAdjs) {
              const matchedServer = data.stock_adjustments.find((srv: any) =>
                (srv.ref_no && loc.ref_no && srv.ref_no === loc.ref_no) ||
                (String(srv.product_id) === String(loc.product_id) &&
                 srv.action_type === loc.action_type &&
                 Number(srv.quantity) === Number(loc.quantity))
              );
              if (matchedServer) await db.stock_adjustments.delete(loc.id);
            }
            promises.push(db.stock_adjustments.bulkPut(data.stock_adjustments));
          }
          if (data.cash_adjustments?.length) {
            const localAdjs = await db.cash_adjustments.toArray();
            const tempAdjs = localAdjs.filter((a: any) => a.id && String(a.id).startsWith("local_cash_adj_"));
            for (const loc of tempAdjs) {
              const matchedServer = data.cash_adjustments.find((srv: any) =>
                (srv.ref_no && loc.ref_no && srv.ref_no === loc.ref_no) ||
                (String(srv.payment_method_id) === String(loc.payment_method_id) &&
                 srv.type === loc.type &&
                 Number(srv.amount) === Number(loc.amount))
              );
              if (matchedServer) await db.cash_adjustments.delete(loc.id);
            }
            promises.push(db.cash_adjustments.bulkPut(data.cash_adjustments));
          }
          if (data.users?.length) promises.push(db.users.bulkPut(data.users));
          if (data.modules?.length) promises.push(db.modules.bulkPut(data.modules));
          
          if (data.payment_methods?.length) {
            promises.push(db.payment_methods.bulkPut(data.payment_methods).catch(err => console.error("Failed to save payment_methods:", err)));
          }
          if (data.permissions?.length) {
            promises.push(db.permissions.bulkPut(data.permissions).catch(err => console.error("Failed to save permissions:", err)));
          }
          
          if (data.roles?.length) promises.push(db.roles.bulkPut(data.roles));
          if (data.role_permissions?.length) promises.push(db.role_permissions.bulkPut(data.role_permissions));
          if (data.user_roles?.length) promises.push(db.user_roles.bulkPut(data.user_roles));
          
          if (data.configurations?.length) {
            promises.push(db.configurations.bulkPut(data.configurations).then(() => {
              const config = data.configurations[0];
              if (config) {
                localStorage.setItem("setting_counterSale", String(config.is_counterSale_enable || false));
                localStorage.setItem("setting_aiChat", String(config.is_AI_Chat_Enable || false));
                localStorage.setItem("setting_wa", String(config.is_Whatsapp_enable || false));
                localStorage.setItem("setting_stockValuationMethod", String(config.stock_valuation_method || "average"));
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new Event("featureSettingsUpdated"));
                  window.dispatchEvent(new Event("stockValuationMethodUpdated"));
                }
              }
            }));
          }
          
          await Promise.all(promises);
        }
      );
      
      if (!options.skipTimestamp) {
        persistSyncTimestamp(server_timestamp, workspaceId);
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem('last_local_sync_time', Date.now().toString());
      }
      return true;
    } catch (error) {
      console.error('Initial sync failed:', error);
      // If it fails, remove the optimistic throttle so they can try again if they want
      if (typeof window !== 'undefined') {
        localStorage.removeItem('last_local_sync_time');
      }
      return false;
    } finally {
      this.isPullingData = false;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('initialSyncComplete'));
      }
    }
  }
  static async clearCacheAndResync() {
    try {
      // Clear all tables instead of dropping the DB to keep dexie hooks alive
      await Promise.all(db.tables.map(table => table.clear()));
      
      if (typeof window !== 'undefined') {
        try {
          const infoStr = localStorage.getItem('tenant_info');
          if (infoStr) {
            const info = JSON.parse(infoStr);
            if (info.userId) {
              localStorage.removeItem(`last_sync_timestamp_${info.userId}`);
            }
          }
        } catch(e) {}
        localStorage.removeItem('last_sync_timestamp');
        
        // Fetch fresh data seamlessly without page reload
        const success = await this.pullInitialData(true);
        return success;
      }
      return true;
    } catch (err) {
      console.error("Failed to clear cache:", err);
      return false;
    }
  }

  private static isSyncing = false;

  static async pushQueue() {
    if (!navigator.onLine) return false;
    if (this.isSyncing) return false;
    
    this.isSyncing = true;
    try {
      // Reset any orphaned 'processing' ops from previous interrupted sessions to 'pending'
      await db.syncQueue.where('status').equals('processing').modify({ status: 'pending' });

      let successCount = 0;
      
      while (true) {
        // Query ONLY pending operations to prevent concurrent duplicate processing
        const pendingOps = await db.syncQueue.where('status').equals('pending').toArray();
        if (pendingOps.length === 0) break;
        
        for (const originalOp of pendingOps) {
      try {
        // Re-fetch to ensure we have latest data (e.g. ID replacements from earlier ops in this sync loop)
        const op = await db.syncQueue.get(originalOp.id!);
        if (!op) continue;

        await db.syncQueue.update(op.id!, { status: 'processing' });
        
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout for cloud DB operations

        const isBodyAllowed = op.data !== null && op.data !== undefined;
        const response = await fetch(op.url, {
          method: op.method,
          headers: isBodyAllowed ? { 'Content-Type': 'application/json' } : {},
          body: isBodyAllowed ? JSON.stringify(op.data) : undefined,
          signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        
        if (response.ok || (response.status === 404 && op.method === 'DELETE')) {
          // Dispatch a custom event instead of native 'online' to avoid unwanted reloads/refetches from external libs
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('syncComplete', { detail: { collection: op.collection } }));
          }
          
          let result: any = {};
          if (response.ok) {
            result = await response.json().catch(() => ({})); // Parse JSON safely
          }
          
          const newId =
            result.id ||
            result._id ||
            result.adjustment?.id ||
            result.adjustment?._id ||
            result.data?.id ||
            result.data?._id;
          // If this was a POST and the server returned a new ID, update the local record
          if (op.method === 'POST' && newId && op.localId && newId !== op.localId) {
            const collectionName = op.collection as keyof typeof db;
            const table = db[collectionName] as any; // Cast to bypass strict typings for dynamic access
            
            if (table && typeof table.get === 'function') {
              const item = await table.get(op.localId);
              if (item) {
                item.id = newId;
                if (result.refNo || result.ref_no) {
                  item.ref_no = result.refNo || result.ref_no;
                }
                await table.put(item);
                await table.delete(op.localId);

                if (op.collection === 'stock_adjustments') {
                  const batches = await db.inventory_batches.filter((b: any) => b.source_id === op.localId).toArray();
                  for (const b of batches) {
                    b.source_id = newId;
                    await db.inventory_batches.put(b);
                  }
                }
                
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('localIdReplaced', { 
                    detail: { collection: op.collection, oldId: op.localId, newId: newId } 
                  }));
                }
              }
            }

            // Fix foreign keys in other pending operations
            const otherPendingOps = await db.syncQueue.where('status').equals('pending').toArray();
            for (const otherOp of otherPendingOps) {
              let modified = false;
              
              if (otherOp.data) {
                const dataStr = JSON.stringify(otherOp.data);
                if (dataStr.includes(op.localId)) {
                  otherOp.data = JSON.parse(dataStr.replaceAll(op.localId, newId));
                  modified = true;
                }
              }
              
              if (otherOp.url && otherOp.url.includes(op.localId)) {
                otherOp.url = otherOp.url.replaceAll(op.localId, newId);
                modified = true;
              }
              
              if (modified) {
                await db.syncQueue.put(otherOp);
              }
            }

            // Fix foreign keys in local Dexie tables specifically for users/user_roles
            if (op.collection === 'users' && op.localId) {
              const userRoles = await db.user_roles.where('user_id').equals(op.localId).toArray();
              for (const ur of userRoles) {
                ur.user_id = newId;
                await db.user_roles.put(ur);
              }
            }
          }

          // Special handling for offline quotation conversion orders
          if (op.method === 'POST' && op.url.includes('/convert') && result.orderId && op.localId) {
            const dummyOrder = await db.orders.filter((o: any) => o.quotation_id === op.localId).first();
            if (dummyOrder && dummyOrder.id !== result.orderId) {
              const oldId = dummyOrder.id;
              dummyOrder.id = result.orderId;
              await db.orders.put(dummyOrder);
              if (oldId !== result.orderId) {
                await db.orders.delete(oldId);
              }
            }
          }
          
          await db.syncQueue.delete(op.id!);
          successCount++;
          
          // Show success toast for data addition if we're in the browser
          if (typeof window !== 'undefined' && op.method === 'POST') {
            // toast.success('Data successfully synced to server');
          }
        } else {
          const errorText = await response.text();
          let errorMessage = response.statusText;
          try {
            const errorData = JSON.parse(errorText);
            errorMessage = errorData.error || errorData.message || errorMessage;
          } catch (e) {}

          await db.syncQueue.update(op.id!, { status: 'failed', error: errorText });
          
          if (typeof window !== 'undefined') {
            try {
              toast.error(`Failed to sync ${op.collection}: ${errorMessage}`);
            } catch (_) {}
          }
        }
      } catch (error: any) {
        console.error(`Sync error on ${originalOp.collection}:`, error);
        if (typeof window !== 'undefined' && error.name !== 'AbortError') {
          try {
            toast.error(`Sync error: ${error.message || 'Unknown error'}`);
          } catch (_) {}
        }
        await db.syncQueue.update(originalOp.id!, { status: 'failed', error: error.message });
      }
    }
    
    // Check again to see if more items were added during the sync
    }
    
    return true;
    } finally {
      this.isSyncing = false;
    }
  }

  static async queueOperation(collection: string, method: 'POST'|'PUT'|'DELETE', url: string, data: any, localId?: string) {
    await db.syncQueue.add({
      collection,
      method,
      url,
      data,
      localId,
      timestamp: new Date().toISOString(),
      status: 'pending'
    });
    
    // Attempt immediate sync
    if (navigator.onLine) {
      this.pushQueue();
    }
  }
}
