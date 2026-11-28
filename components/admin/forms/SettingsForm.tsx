"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { INSTITUTION_TYPE_LABEL, INSTITUTION_TYPES, institutionSettingsSchema } from "@/lib/validations";
import { updateInstitutionAction } from "@/modules/institutions/actions";

type Values = z.input<typeof institutionSettingsSchema>;
type Parsed = z.output<typeof institutionSettingsSchema>;

interface Props {
  initial: Parsed;
  timezones: string[];
}

const label = "text-base font-normal text-dark-500";
const control = "book-form_input";

const SettingsForm = ({ initial, timezones }: Props) => {
  const router = useRouter();
  const form = useForm<Values, unknown, Parsed>({
    resolver: zodResolver(institutionSettingsSchema),
    defaultValues: initial,
  });
  const submitting = form.formState.isSubmitting;

  const onSubmit = async (values: Parsed) => {
    const result = await updateInstitutionAction(values);
    if (result.success) {
      const n = result.data.changed.length;
      toast({ title: n ? "Settings saved" : "Nothing to change", description: n ? "The new rules apply immediately." : undefined });
      router.refresh();
    } else {
      toast({ title: "Could not save settings", description: result.error, variant: "destructive" });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8" noValidate>
        <FormField control={form.control} name="name" render={({ field }) => (
          <FormItem className="flex flex-col gap-1">
            <FormLabel className={label}>Institution name</FormLabel>
            <FormControl><Input required autoComplete="organization" {...field} className={control} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <FormField control={form.control} name="type" render={({ field }) => (
          <FormItem className="flex flex-col gap-1">
            <FormLabel className={label}>Type</FormLabel>
            <FormControl>
              <select {...field} className={`${control} w-full rounded-md px-4`}>
                {INSTITUTION_TYPES.map((t) => <option key={t} value={t}>{INSTITUTION_TYPE_LABEL[t]}</option>)}
              </select>
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <FormField control={form.control} name="timezone" render={({ field }) => (
          <FormItem className="flex flex-col gap-1">
            <FormLabel className={label}>Time zone</FormLabel>
            <FormControl>
              <select {...field} className={`${control} w-full rounded-md px-4`}>
                {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </FormControl>
            <FormDescription>Due dates and overdue checks use this zone.</FormDescription>
            <FormMessage />
          </FormItem>
        )} />

        <div className="grid gap-8 sm:grid-cols-2">
          <FormField control={form.control} name="loanDays" render={({ field }) => (
            <FormItem className="flex flex-col gap-1">
              <FormLabel className={label}>Loan period (days)</FormLabel>
              <FormControl><Input type="number" inputMode="numeric" min={1} max={120} required {...field} className={control} /></FormControl>
              <FormDescription>Applies to new loans only.</FormDescription>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="maxActiveLoans" render={({ field }) => (
            <FormItem className="flex flex-col gap-1">
              <FormLabel className={label}>Books per member at once</FormLabel>
              <FormControl><Input type="number" inputMode="numeric" min={1} max={50} required {...field} className={control} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>

        <Button type="submit" className="book-form_btn text-white" disabled={submitting} aria-busy={submitting}>
          {submitting ? "Saving…" : "Save settings"}
        </Button>
      </form>
    </Form>
  );
};
export default SettingsForm;
