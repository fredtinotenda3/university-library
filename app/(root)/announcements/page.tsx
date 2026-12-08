import type { Metadata } from "next";
import Link from "next/link";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { updateAnnouncementAction } from "@/modules/manage/actions";
import { requirePagePermission } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { inTenant } from "@/modules/library/queries";
import { feed, postableClasses } from "@/modules/announcements/service";
import { archiveAnnouncementAction, markAllReadAction, postAnnouncementAction } from "@/modules/announcements/actions";
import { one } from "@/lib/search-params";
import { formatInZone } from "@/platform/time";

export const metadata: Metadata = { title: "Notices" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = Number(one((await searchParams).page));
  const page = Number.isInteger(raw) && raw >= 1 && raw <= 1000 ? raw : 1;
  const ctx = await requirePagePermission("academics:read", "/");
  const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };
  const canPost = can(ctx.role, ctx.status, "announcements:post");
  const { items, hasMore, targets } = await inTenant(ctx, async (tx) => ({
    ...(await feed(tx, who, page)),
    targets: canPost ? await postableClasses(tx, who) : [],
  }));
  const unread = items.filter((i) => !i.read).length;

  return (
    <section aria-labelledby="notices">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="notices" className="font-bebas-neue text-4xl text-light-100">Notices</h1>
        {unread > 0 && <ActionButton action={markAllReadAction} values={{}} label="Mark all as read" ariaLabel="Mark all notices as read" successMessage="Marked as read" />}
      </div>

      {canPost && (
        <div className="mt-6 rounded-2xl bg-dark-300 p-5">
          <h2 className="text-lg font-semibold text-white">Post a notice</h2>
          <ActionForm action={postAnnouncementAction} tone="dark" submitLabel="Post notice" successMessage="Notice posted" className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field label="To" name="classId">
              <select id="f-classId" name="classId" defaultValue={ctx.role === "ADMIN" ? "" : (targets[0]?.id ?? "")} required={ctx.role !== "ADMIN"} className={selectClass}>
                {ctx.role === "ADMIN" && <option value="">Everyone in {ctx.institutionName}</option>}
                {targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Title" name="title" required />
            <div className="sm:col-span-2">
              <Field label="Notice" name="body" required hint="Plain text, up to 5000 characters">
                <textarea id="f-body" name="body" rows={5} required maxLength={5000} className="book-form_input w-full rounded-md px-4 py-2" />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-light-100 sm:col-span-2">
              <input type="checkbox" name="emailNotice" value="true" className="size-5 accent-primary" /> Also send this by e-mail to everyone it is for
            </label>
          </ActionForm>
          {ctx.role !== "ADMIN" && targets.length === 0 && <p className="mt-2 text-sm text-light-500">You are not assigned to any class yet, so there is nobody to notify.</p>}
        </div>
      )}

      {items.length === 0 ? (
        <p className="mt-8 text-light-100">There are no notices.</p>
      ) : (
        <ul className="mt-8 grid gap-4" aria-label="Notices">
          {items.map((n) => (
            <li key={n.id} className="rounded-2xl bg-dark-300 p-5 text-light-100">
              <article aria-labelledby={`n-${n.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 id={`n-${n.id}`} className="text-lg font-semibold text-white">
                    {!n.read && <span className="mr-2 rounded bg-primary px-2 py-0.5 text-xs font-bold text-dark-100">New</span>}
                    {n.title}
                  </h2>
                  <p className="text-sm text-light-500">{formatInZone(n.createdAt, ctx.timezone)}</p>
                </div>
                <p className="mt-1 text-sm text-light-500">{n.authorName} · {n.className ?? "Everyone"}</p>
                {/* Rendered as text (React escapes it); line breaks are kept. */}
                <p className="mt-3 whitespace-pre-wrap break-words">{n.body}</p>
                {canPost && (ctx.role === "ADMIN" || n.authorMembershipId === ctx.membershipId) && (
                  <div className="mt-3 flex flex-wrap items-start gap-2">
                    <Disclosure label="Edit" tone="dark">
                      <ActionForm action={updateAnnouncementAction} tone="dark" extra={{ id: n.id }} resetOnSuccess={false} submitLabel="Save changes" successMessage="Notice updated" className="grid gap-3">
                        <Field label="Title" name="title" id={`n-title-${n.id}`} defaultValue={n.title} required />
                        <Field label="Notice" name="body" id={`n-body-${n.id}`} required>
                          <textarea id={`n-body-${n.id}`} name="body" rows={5} required defaultValue={n.body} className="book-form_input w-full rounded-md px-4 py-2" />
                        </Field>
                        <p className="text-xs text-light-500">Changing a notice does not re-send any e-mail that already went out.</p>
                      </ActionForm>
                    </Disclosure>
                    <ActionButton action={archiveAnnouncementAction} values={{ id: n.id }} label="Archive" ariaLabel={`Archive notice ${n.title}`} confirm="Archive this notice? People will no longer see it." successMessage="Notice archived" />
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}

      {(page > 1 || hasMore) && (
        <nav aria-label="Pages" className="mt-6 flex gap-4 text-sm font-semibold">
          {page > 1 && <Link href={`/announcements?page=${page - 1}`} className="text-primary hover:underline">← Newer</Link>}
          {hasMore && <Link href={`/announcements?page=${page + 1}`} className="text-primary hover:underline">Older →</Link>}
        </nav>
      )}
    </section>
  );
};
export default Page;
