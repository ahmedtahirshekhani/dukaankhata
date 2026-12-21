"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { AdminLayout } from "@/components/layout/admin-layout";
import { useSession } from "next-auth/react";
import { SyncEngine, hasCompletedInitialSync } from "@/lib/sync/sync-engine";

export default function Layout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const [isInitialSyncing, setIsInitialSyncing] = useState(false);

  useEffect(() => {
    const checkUser = async () => {
      const user = session?.user as { id: string } | null;
      
      if (status !== "loading" && !user) {
        // Redirect to login with current locale
        const locale = pathname.split('/')[1] || 'en';
        router.push(`/${locale}/login`);
      }
    };
    checkUser();
  }, [router, pathname, session, status]);

  // Initial Sync when user logs in and is authenticated
  useEffect(() => {
    if (status === "authenticated" && session?.user) {
      let cancelled = false;

      const runSync = async () => {
        const alreadySynced = hasCompletedInitialSync();

        if (alreadySynced) {
          SyncEngine.pullInitialData().catch(console.error);
          return;
        }

        setIsInitialSyncing(true);
        try {
          await SyncEngine.pullInitialData(true, { phase: "core", skipTimestamp: true });
          if (!cancelled) setIsInitialSyncing(false);
          await SyncEngine.pullInitialData(true, { phase: "rest" });
        } catch (error) {
          console.error(error);
          if (!cancelled) setIsInitialSyncing(false);
        } finally {
          if (!cancelled) setIsInitialSyncing(false);
        }
      };

      runSync();
      SyncEngine.pushQueue().catch(console.error);
      
      const handleOnline = () => {
        console.log("App is online! Pushing sync queue...");
        SyncEngine.pushQueue().catch(console.error);
      };
      
      window.addEventListener("online", handleOnline);
      return () => {
        cancelled = true;
        window.removeEventListener("online", handleOnline);
      };
    }
  }, [status, session]);

  return <AdminLayout isInitialSyncing={isInitialSyncing}>{children}</AdminLayout>;
}
