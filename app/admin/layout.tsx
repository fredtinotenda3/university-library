import { ReactNode } from "react";
import "@/styles/admin.css";
import Sidebar from "@/components/admin/Sidebar";
import InstitutionSwitcher from "@/components/InstitutionSwitcher";
import { requirePagePermission } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { adminSideBarLinks } from "@/constants";

const Layout = async ({ children }: { children: ReactNode }) => {
  // Authorisation is checked here against the database, not just in middleware.
  const ctx = await requirePagePermission("admin:access", "/");

  // Links the person cannot use are not shown (the pages enforce this too).
  const links = adminSideBarLinks
    .filter((l) => !("permission" in l) || can(ctx.role, ctx.status, l.permission))
    .map(({ img, route, text }) => ({ img, route, text }));

  return (
    <main className="flex min-h-screen w-full flex-row">
      <Sidebar switcher={<InstitutionSwitcher ctx={ctx} tone="light" />} links={links} institutionName={ctx.institutionName} user={{ name: ctx.fullName, email: ctx.email }} />
      <div id="main-content" tabIndex={-1} className="admin-container outline-none">{children}</div>
    </main>
  );
};
export default Layout;
