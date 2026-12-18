"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, House, ShieldPlus, Wallet, type LucideIcon } from "lucide-react";
import { cn, initialsFromName } from "@/lib/format";
import type { AuthUser } from "@/lib/types";
import { Logo } from "./logo";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/quote", label: "Cover", icon: ShieldPlus },
  { href: "/policies", label: "Policies", icon: FileText },
  { href: "/wallet", label: "Wallet", icon: Wallet },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function DesktopNavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-semibold transition-colors",
        active ? "bg-[#e9e6dc] text-forest-950" : "text-muted hover:bg-[#eeece4] hover:text-forest-900",
      )}
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
      {item.label}
    </Link>
  );
}

function MobileNavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-1 py-2 text-[9.5px] font-semibold tracking-[0.01em] transition-colors",
        active ? "text-forest-950" : "text-muted",
      )}
    >
      <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.2 : 1.7} />
      {item.label}
      <span
        className={cn(
          "absolute bottom-0.5 h-[3px] w-[3px] rounded-full bg-forest-900 transition-opacity",
          active ? "opacity-100" : "opacity-0",
        )}
      />
    </Link>
  );
}

function UserAvatar({ user, size = "md" }: { user: AuthUser; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-forest-950 font-semibold text-white",
        size === "sm" ? "h-8 w-8 text-[10px]" : "h-9 w-9 text-[11px]",
      )}
    >
      {initialsFromName(user.name)}
    </span>
  );
}

export function SidebarNav({ user }: { user: AuthUser }) {
  const pathname = usePathname();
  const accountActive = pathname === "/account";

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[228px] flex-col border-r border-line bg-[#f8f6f0] px-5 py-6 md:flex">
        <Link href="/" aria-label="MavunoShield home" className="px-2">
          <Logo theme="light" showTagline={false} />
        </Link>

        <nav className="mt-10 space-y-1" aria-label="Primary">
          {NAV.map((item) => (
            <DesktopNavLink key={item.href} item={item} pathname={pathname} />
          ))}
        </nav>

        <Link
          href="/account"
          aria-current={accountActive ? "page" : undefined}
          className={cn(
            "mt-auto flex items-center gap-3 rounded-[13px] p-2 transition-colors",
            accountActive ? "bg-[#e9e6dc]" : "hover:bg-[#eeece4]",
          )}
        >
          <UserAvatar user={user} />
          <span className="min-w-0">
            <span className="block truncate text-[11.5px] font-semibold text-forest-950">{user.name}</span>
            <span className="mt-0.5 block truncate text-[9.5px] text-muted">{user.email}</span>
          </span>
        </Link>
      </aside>

      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-[#f5f3ec]/92 px-5 backdrop-blur-md md:hidden">
        <Link href="/" aria-label="MavunoShield home">
          <Logo theme="light" showTagline={false} size="sm" />
        </Link>
        <Link
          href="/account"
          aria-label={`Account for ${user.name}`}
          aria-current={accountActive ? "page" : undefined}
          className={cn(
            "rounded-full transition-shadow",
            accountActive && "ring-2 ring-forest-300 ring-offset-2 ring-offset-[#f5f3ec]",
          )}
        >
          <UserAvatar user={user} size="sm" />
        </Link>
      </header>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#f8f6f0]/96 px-2 pb-[max(7px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto flex max-w-md items-stretch">
          {NAV.map((item) => (
            <MobileNavLink key={item.href} item={item} pathname={pathname} />
          ))}
        </div>
      </nav>
    </>
  );
}
