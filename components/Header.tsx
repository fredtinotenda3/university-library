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
    <header className="my-6 print:hidden flex flex-wrap items-center justify-between gap-4 xs:my-10">
      <Link href="/" className="flex items-center gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" aria-label={`${ctx.institutionName} home`}>
        <Image src="/icons/logo.svg" alt="" width={40} height={40} />
        <span className="hidden font-semibold text-white sm:block">{ctx.institutionName}</span>
      </Link>

      <nav aria-label="Main" className="order-3 w-full xs:order-none xs:w-auto">
        <NavLinks links={links} />
      </nav>

      <div className="flex flex-wrap items-center gap-3">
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
