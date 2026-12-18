import type { ReactNode } from "react";
import type { AuthUser } from "@/lib/types";
import { SidebarNav } from "./sidebar-nav";

export function AppShell({ user, children }: { user: AuthUser; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <SidebarNav user={user} />
      <main className="min-h-screen pb-24 md:pl-[228px] md:pb-0">
        <div className="mx-auto w-full max-w-[980px] px-5 pt-7 sm:px-7 md:px-10 md:pt-10 lg:px-12">
          {children}
        </div>
      </main>
    </div>
  );
}
