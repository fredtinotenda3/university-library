import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import MarksForm from "@/components/teach/MarksForm";
import { ActionButton } from "@/components/admin/ActionForm";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { getMarkSheet } from "@/modules/academics/grades";
import { setPublishedAction } from "@/modules/academics/actions";
import { DomainError } from "@/platform/errors";

export const metadata: Metadata = { title: "Enter marks" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("grades:record", "/");
  const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };

  let sheet;
  try {
    sheet = await inTenant(ctx, (tx) => getMarkSheet(tx, who, id.data));
  } catch (e) {
    if (e instanceof DomainError) {
      if (e.code === "NOT_YOUR_CLASS") redirect("/teach");
      if (e.code === "NOT_FOUND") notFound();
    }
    throw e;
  }
  const { assessment: a, className, rows } = sheet;

  return (
    <>
      <p className="mb-4"><Link href={`/teach/classes/${a.classId}/grades`} className="text-sm font-semibold text-primary hover:underline">← {className}: grades</Link></p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-bebas-neue text-4xl text-light-100">{a.title} <span className="text-light-500">/ {a.maxScore}</span></h1>
        <div className="flex items-center gap-3">
          <Badge tone={a.isPublished ? "green" : "amber"}>{a.isPublished ? "published" : "hidden from students"}</Badge>
          <ActionButton
            action={setPublishedAction}
            values={{ assessmentId: a.id, published: !a.isPublished }}
            label={a.isPublished ? "Hide from students" : "Publish to students"}
            ariaLabel={a.isPublished ? `Hide ${a.title} results from students` : `Publish ${a.title} results to students`}
            confirm={a.isPublished ? undefined : "Students will be able to see their marks for this assessment. Publish?"}
            successMessage={a.isPublished ? "Hidden from students" : "Published"}
          />
        </div>
      </div>
      <p className="mt-2 text-sm text-light-500">Leave a box empty for &ldquo;no mark&rdquo;. Marks stay hidden from students until you publish.</p>
      <div className="mt-6"><MarksForm assessmentId={a.id} max={a.maxScore} rows={rows} /></div>
    </>
  );
};
export default Page;
