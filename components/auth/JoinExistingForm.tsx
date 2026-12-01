"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import FileUpload from "@/components/FileUpload";
import { toast } from "@/hooks/use-toast";
import { requestMembershipSchema } from "@/lib/validations";
import { requestMembershipAction, switchInstitutionAction } from "@/modules/members/actions";

type Values = { memberNumber: string; idDocumentPath: string };
const schema = requestMembershipSchema.omit({ institutionSlug: true });

/** For a signed-in person who wants to join another institution with the same account. */
export default function JoinExistingForm({ slug, institutionName }: { slug: string; institutionName: string }) {
  const router = useRouter();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { memberNumber: "", idDocumentPath: "" },
  });
  const submitting = form.formState.isSubmitting;

  const onSubmit = async (values: Values) => {
    const result = await requestMembershipAction({ ...values, institutionSlug: slug });
    if (!result.success) {
      toast({ title: "Could not send your request", description: result.error, variant: "destructive" });
      return;
    }
    toast({ title: "Request sent", description: `${institutionName} will verify your ID, then you can borrow.` });
    // Land inside the new institution so the person sees their pending status.
    await switchInstitutionAction({ institutionId: result.data.institutionId });
    router.push("/");
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-white">Join {institutionName}</h1>
      <p className="text-light-100">
        You are already signed in. Enter your ID number for {institutionName} and upload your ID. Staff there will verify it.
      </p>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="w-full space-y-6" noValidate>
          <FormField control={form.control} name="memberNumber" render={({ field }) => (
            <FormItem>
              <FormLabel>Student / staff ID number</FormLabel>
              <FormControl><Input required autoComplete="off" {...field} className="form-input" /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="idDocumentPath" render={({ field }) => (
            <FormItem>
              <FormLabel>Upload ID card</FormLabel>
              <FormControl>
                <FileUpload type="image" accept="image/*" placeholder="Upload a photo of your ID card" folder="/ids" variant="dark" isPrivateFile onFileChange={field.onChange} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <Button type="submit" className="form-btn" disabled={submitting} aria-busy={submitting}>
            {submitting ? "Sending…" : `Request to join ${institutionName}`}
          </Button>
        </form>
      </Form>
    </div>
  );
}
