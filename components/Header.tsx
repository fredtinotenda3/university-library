import Link from "next/link";
import Image from "next/image";
import { signOut } from "@/auth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import InstitutionSwitcher from "@/components/InstitutionSwitcher";
import NavLinks from "@/components/NavLinks";
import { navigationLinks } from "@/constants";
import { getInitials } from "@/lib/utils";
import { can } from "@/platform/auth/permissions";
import type { AuthContext } from "@/platform/auth/context";

const Header = ({ ctx, unreadNotices = 0, hasChildren = false }: { ctx: AuthContext; unreadNotices?: number; hasChildren?: boolean }) => {
  const isStaff = can(ctx.role, ctx.status, "admin:access");
  const links = [
    ...navigationLinks,
    ...(can(ctx.role, ctx.status, "academics:read") ? [{ href: "/announcements", label: unreadNotices > 0 ? `Notices (${Math.min(unreadNotices, 99)}${unreadNotices > 99 ? "+" : ""})` : "Notices" }] : []),
    ...(hasChildren ? [{ href: "/family", label: "My Family" }] : []),
    ...(can(ctx.role, ctx.status, "classes:teach") ? [{ href: "/teach", label: "Teaching" }] : []),
    ...(isStaff ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <header className="relative my-6 flex items-center justify-between gap-3 xs:my-8 xl:gap-4 print:hidden">
      <Link href="/" className="flex shrink-0 items-center gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" aria-label={`${ctx.institutionName} home`}>
        <Image src="/icons/logo.svg" alt="" width={40} height={40} />
        <span className="hidden max-w-40 truncate font-semibold text-white sm:block">{ctx.institutionName}</span>
      </Link>

      <div className="xl:min-w-0 xl:flex-1">
        <NavLinks links={links} />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2 xl:ml-0">
        <InstitutionSwitcher ctx={ctx} />
        <Link href="/my-profile" aria-label="My profile" className="rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <Avatar>
            <AvatarFallback className="bg-amber-100">{getInitials(ctx.fullName)}</AvatarFallback>
          </Avatar>
        </Link>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/sign-in" });
          }}
        >
          <button type="submit" className="rounded-md px-3 py-2 text-sm font-medium text-light-100 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            Log out
          </button>
        </form>
      </div>
    </header>
  );
};

export default Header;
