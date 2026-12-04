import { ReactNode } from "react";
import { after } from "next/server";
import { sql, eq, and } from "drizzle-orm";
import Header from "@/components/Header";
import StatusBanner from "@/components/StatusBanner";
import { users } from "@/database/schema";
import { requireContext } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { inTenant } from "@/modules/library/queries";
import { unreadCount } from "@/modules/announcements/service";
import { myChildren } from "@/modules/guardians/service";
import { getDb } from "@/platform/db/client";
import { signOut } from "@/auth";

const Layout = async ({ children }: { children: ReactNode }) => {
  const ctx = await requireContext();

  // One conditional UPDATE, no read-modify-write, and only when the day changed.
  after(async () => {
    try {
      await getDb()
        .update(users)
        .set({ lastActivityDate: sql`current_date` })
        .where(and(eq(users.id, ctx.userId), sql`${users.lastActivityDate} is distinct from current_date`));
    } catch (error) {
      console.error("[activity] failed to record activity", error);
    }
  });

  if (ctx.status === "REJECTED") {
    return (
      <main className="root-container items-center justify-center text-center">
        <h1 className="font-bebas-neue text-5xl text-light-100">Registration not approved</h1>
        <p className="mt-4 max-w-md text-light-100">
          We could not verify your registration at {ctx.institutionName}. Please contact the library desk for help.
        </p>
        <form
          className="mt-8"
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/sign-in" });
          }}
        >
          <button type="submit" className="min-h-12 rounded-md bg-primary px-6 font-bold text-dark-100">Log out</button>
        </form>
      </main>
    );
  }

  // The unread badge is a convenience: if it cannot be loaded the page still renders.
  let unreadNotices = 0;
  let hasChildren = false;
  if (can(ctx.role, ctx.status, "academics:read")) {
    try {
      const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };
      [unreadNotices, hasChildren] = await inTenant(ctx, async (tx) => [await unreadCount(tx, who), (await myChildren(tx, ctx.institutionId, ctx.membershipId)).length > 0] as const);
    } catch (error) {
      console.error("[notices] unread count failed", error);
    }
  }

  return (
    <main className="root-container">
      <div className="mx-auto w-full max-w-7xl">
        <Header ctx={ctx} unreadNotices={unreadNotices} hasChildren={hasChildren} />
        <div id="main-content" tabIndex={-1} className="mt-10 pb-20 outline-none">
          <StatusBanner status={ctx.status} />
          {children}
        </div>
      </div>
    </main>
  );
};

export default Layout;
