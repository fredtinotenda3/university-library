/**
 * Builds a realistic fictional school for demonstrations: staff, students, parents, classes, a timetable, a month of attendance,
 * marks, fees and payments, library loans and notices, so that every page and report shows real-looking numbers.
 * Everything goes through the same services the application uses, so the data obeys the same rules.
 *
 * The data is random but repeatable (fixed seed). All names, addresses and numbers are invented.
 */
import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { borrowRecords, memberships, users } from "../../database/schema";
import type { Database } from "../../platform/db/types";
import { withTenant } from "../../platform/db/tenant";
import { createInstitution } from "../../modules/institutions/service";
import { createAcademicYear, createClass, createSubject, enrol } from "../../modules/academics/service";
import { saveAttendance, type Marker } from "../../modules/academics/attendance";
import { createAssessment, saveMarks, setPublished } from "../../modules/academics/grades";
import { addSlot } from "../../modules/academics/timetable";
import { postAnnouncement } from "../../modules/announcements/service";
import { billClass, chargeMember, recordPayment } from "../../modules/fees/service";
import { linkGuardian } from "../../modules/guardians/service";
import { borrowBook, createBook, returnBook } from "../../modules/library/service";
import { addDays, todayIn } from "../../platform/time";

export interface DemoCredential { email: string; password: string; role: string; name: string }
export interface DemoOptions {
  slug: string;
  name?: string;
  hashPassword: (plain: string) => Promise<string>;
  now?: Date;
  log?: (message: string) => void;
}

const TZ = "Africa/Harare";
const FIRST = ["Tinashe", "Nyasha", "Kudzai", "Chipo", "Farai", "Rudo", "Tendai", "Anesu", "Tatenda", "Rufaro", "Simba", "Vimbai", "Takudzwa", "Ruvimbo", "Blessing", "Memory", "Panashe", "Tafadzwa", "Ngoni", "Nokuthula", "Thando", "Sipho", "Lindiwe", "Mthabisi"];
const LAST = ["Moyo", "Dube", "Sibanda", "Ncube", "Mutasa", "Chikwanha", "Banda", "Mlambo", "Chigumba", "Mukoko", "Nkomo", "Gumbo"];
const SUBJECTS = [["MATH", "Mathematics"], ["ENG", "English Language"], ["SCI", "Combined Science"], ["HIST", "History"], ["GEO", "Geography"], ["SHO", "Shona"]] as const;
const BOOKS = [
  ["Things Fall Apart", "Chinua Achebe", "Fiction"], ["Nervous Conditions", "Tsitsi Dangarembga", "Fiction"], ["Waiting for the Rain", "Charles Mungoshi", "Fiction"],
  ["The Famished Road", "Ben Okri", "Fiction"], ["A Brief History of Time", "Stephen Hawking", "Science"], ["Cry, the Beloved Country", "Alan Paton", "Fiction"],
  ["Mathematics Form 1", "Zimbabwe Schools Series", "Textbook"], ["Combined Science Form 2", "Zimbabwe Schools Series", "Textbook"], ["Oxford School Atlas", "Oxford", "Reference"],
  ["The Long Walk to Freedom", "Nelson Mandela", "Biography"], ["Harry Potter and the Philosopher's Stone", "J. K. Rowling", "Fiction"], ["Atomic Habits", "James Clear", "Self-help"],
  ["Introduction to Computer Studies", "Zimbabwe Schools Series", "Textbook"], ["Shona Folktales", "Various", "Folklore"],
] as const;

/** Small deterministic generator so every run produces the same school. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomPassword(): string {
  const sets = ["abcdefghjkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%^*-_=+"];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]!);
  while (chars.length < 18) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

export async function seedDemo(db: Database, opts: DemoOptions) {
  const log = opts.log ?? (() => undefined);
  const now = opts.now ?? new Date();
  const today = todayIn(TZ, now);
  const year = Number(today.slice(0, 4));
  const rand = rng(20261208);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const domain = `${opts.slug}.test`;

  const inst = await createInstitution(db, { slug: opts.slug, name: opts.name ?? "Greenfield High School (demo)", type: "HIGH_SCHOOL", timezone: TZ, loanDays: 14, maxActiveLoans: 5, gradeScale: undefined } as never);
  const instId = inst.id;
  const credentials: DemoCredential[] = [];

  /* ----------------------------------- people ----------------------------------- */
  type P = { userId: string; membershipId: string; name: string; email: string };
  const makePerson = async (local: string, name: string, role: "ADMIN" | "TEACHER" | "LIBRARIAN" | "BURSAR" | "MEMBER", number: string, keepPassword: boolean): Promise<P> => {
    const email = `${local}@${domain}`;
    const password = randomPassword();
    const [u] = await db.insert(users).values({ fullName: name, email, password: await opts.hashPassword(password) }).returning({ id: users.id });
    const [m] = await withTenant(db, { institutionId: instId, userId: u!.id }, (tx) =>
      tx.insert(memberships).values({ userId: u!.id, institutionId: instId, role, status: "APPROVED", memberNumber: number, reviewedAt: new Date() }).returning({ id: memberships.id }),
    );
    if (keepPassword) credentials.push({ email, password, role, name });
    return { userId: u!.id, membershipId: m!.id, name, email };
  };

  const admin = await makePerson("admin", "Mrs Rutendo Gumbo", "ADMIN", "GF-ADM-01", true);
  await makePerson("bursar", "Mr Blessing Chigumba", "BURSAR", "GF-BUR-01", true);
  await makePerson("librarian", "Mrs Memory Nkomo", "LIBRARIAN", "GF-LIB-01", true);
  const teacherNames = ["Mr Tendai Moyo", "Mrs Rudo Chikwanha", "Mr Simba Dube", "Ms Vimbai Sibanda", "Mr Ngoni Mutasa", "Mrs Thando Ncube"];
  const teachers: P[] = [];
  for (const [i, n] of teacherNames.entries()) teachers.push(await makePerson(`teacher${i + 1}`, n, "TEACHER", `GF-TCH-${String(i + 1).padStart(2, "0")}`, i < 2));

  const students: (P & { form: number })[] = [];
  for (let i = 0; i < 48; i++) {
    const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / 4) % LAST.length]}`;
    const s = await makePerson(`student${i + 1}`, name, "MEMBER", `GF-${String(1000 + i + 1)}`, i < 2);
    students.push({ ...s, form: Math.floor(i / 16) + 1 });
  }
  const parents: P[] = [];
  for (let i = 0; i < 12; i++) {
    parents.push(await makePerson(`parent${i + 1}`, `${i % 2 ? "Mrs" : "Mr"} ${pick(FIRST)} ${students[i * 2]!.name.split(" ")[1]}`, "MEMBER", `GF-PAR-${String(i + 1).padStart(2, "0")}`, i < 2));
  }
  log(`people: ${3 + teachers.length + students.length + parents.length}`);

  const actor = { institutionId: instId, actorUserId: admin.userId };
  const marker: Marker = { institutionId: instId, userId: admin.userId, membershipId: admin.membershipId, role: "ADMIN" };
  const inAdmin = <T,>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(db, { institutionId: instId, userId: admin.userId }, fn);

  /* ---------------------------- classes and timetable --------------------------- */
  const classes = await inAdmin(async (tx) => {
    const y = await createAcademicYear(tx, actor, { name: String(year), startDate: `${year}-01-01`, endDate: `${year}-12-31`, isCurrent: true });
    const subj = new Map<string, string>();
    for (const [code, name] of SUBJECTS) subj.set(code, (await createSubject(tx, actor, { code, name })).id);
    const plan = [[1, "MATH", "ENG"], [2, "SCI", "MATH"], [3, "HIST", "GEO"]] as const;
    const out: { id: string; form: number; name: string }[] = [];
    let t = 0;
    for (const [form, a, b] of plan) {
      for (const [k, code] of [a, b].entries()) {
        const name = `Form ${form}A ${SUBJECTS.find((s) => s[0] === code)![1]}`;
        const c = await createClass(tx, actor, { name, academicYearId: y.id, subjectId: subj.get(code)!, teacherMembershipId: teachers[t++]!.membershipId, capacity: 25 });
        out.push({ id: c.id, form, name });
        // Three sessions a week; the two subjects of a form never share a period.
        for (const day of [1 + k, 3 + (k === 0 ? 0 : 1), 5]) {
          const hour = 8 + (k === 0 ? 0 : 1) + (day === 5 ? 2 : 0);
          await addSlot(tx, actor, { classId: c.id, weekday: day, startTime: `${String(hour).padStart(2, "0")}:00`, endTime: `${String(hour).padStart(2, "0")}:40`, room: `Room ${out.length}` });
        }
      }
    }
    for (const s of students) for (const c of out.filter((x) => x.form === s.form)) await enrol(tx, actor, { classId: c.id, membershipId: s.membershipId });
    return out;
  });
  log(`classes: ${classes.length}`);

  /* --------------------------------- attendance --------------------------------- */
  const days: string[] = [];
  for (let d = 0; d < 28; d++) {
    const iso = addDays(today, -d);
    const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) days.push(iso);
  }
  const base: Record<number, number> = { 1: 0.93, 2: 0.88, 3: 0.82 };
  for (const c of classes) {
    const kids = students.filter((s) => s.form === c.form);
    for (const date of days.reverse().slice(0)) {
      const entries = kids.map((s) => {
        const r = rand();
        const p = base[c.form]!;
        return { membershipId: s.membershipId, status: (r < p ? "PRESENT" : r < p + 0.03 ? "LATE" : r < p + 0.045 ? "EXCUSED" : "ABSENT") as "PRESENT" | "LATE" | "EXCUSED" | "ABSENT" };
      });
      await inAdmin((tx) => saveAttendance(tx, marker, { classId: c.id, date, today, entries }));
    }
    days.reverse();
  }
  log("attendance recorded");

  /* ------------------------------------ marks ------------------------------------ */
  const ability = new Map(students.map((s) => [s.membershipId, 48 + rand() * 38]));
  for (const c of classes) {
    const kids = students.filter((s) => s.form === c.form);
    const sets = [["Test 1", "TEST", 50, 20, -50, true], ["Mid-term exam", "EXAM", 100, 50, -28, true], ["Assignment 1", "ASSIGNMENT", 20, 10, -9, false]] as const;
    for (const [title, kind, max, weight, offset, publish] of sets) {
      await inAdmin(async (tx) => {
        const a = await createAssessment(tx, marker, { classId: c.id, title, kind, maxScore: max, weight, heldOn: addDays(today, offset) });
        const entries = kids
          .filter(() => rand() > 0.04)
          .map((s) => ({ membershipId: s.membershipId, score: Math.max(0, Math.min(max, Math.round(((ability.get(s.membershipId)! + (rand() - 0.5) * 24) / 100) * max))) }));
        await saveMarks(tx, marker, { assessmentId: a.id, entries });
        if (publish) await setPublished(tx, marker, a.id, true);
      });
    }
  }
  log("marks recorded");

  /* ------------------------------------- fees ------------------------------------ */
  const payDate = (daysAgo: number) => addDays(today, -daysAgo);
  const methods = ["ECOCASH", "ECOCASH", "BANK", "CASH", "CARD"] as const;
  await inAdmin(async (tx) => {
    for (const c of classes.filter((x) => x.name.includes("Mathematics") || x.name.includes("Science") || x.name.includes("History"))) {
      await billClass(tx, actor, { classId: c.id, title: `Term 2 tuition ${year}`, currency: "USD", amountCents: 18000, dueDate: payDate(95) });
      await billClass(tx, actor, { classId: c.id, title: `Term 3 tuition ${year}`, currency: "USD", amountCents: 18000, dueDate: payDate(12) });
      await billClass(tx, actor, { classId: c.id, title: `Sports levy ${year}`, currency: "USD", amountCents: 2500, dueDate: addDays(today, 20) });
    }
    for (const s of students) {
      if (rand() < 0.9) await recordPayment(tx, actor, { membershipId: s.membershipId, currency: "USD", amountCents: 18000, method: pick(methods), receivedOn: payDate(70 + Math.floor(rand() * 40)), today });
      const r = rand();
      if (r < 0.6) await recordPayment(tx, actor, { membershipId: s.membershipId, currency: "USD", amountCents: 18000, method: pick(methods), receivedOn: payDate(Math.floor(rand() * 40)), today });
      else if (r < 0.8) await recordPayment(tx, actor, { membershipId: s.membershipId, currency: "USD", amountCents: 9000, method: pick(methods), receivedOn: payDate(Math.floor(rand() * 20)), today });
    }
    // A few students are billed in ZWG as well, to show that currencies stay separate.
    for (const s of students.slice(0, 6)) await chargeMember(tx, actor, { membershipId: s.membershipId, title: "Uniform", currency: "ZWG", amountCents: 120000, dueDate: payDate(5) });
  });
  log("fees recorded");

  /* ------------------------------------ parents ----------------------------------- */
  await inAdmin(async (tx) => {
    for (const [i, p] of parents.entries()) {
      await linkGuardian(tx, actor, { guardianMembershipId: p.membershipId, studentMembershipId: students[i * 2]!.membershipId, relationship: i % 2 ? "MOTHER" : "FATHER" });
      if (i < 4) await linkGuardian(tx, actor, { guardianMembershipId: p.membershipId, studentMembershipId: students[i * 2 + 1]!.membershipId, relationship: i % 2 ? "MOTHER" : "FATHER" });
    }
  });

  /* ------------------------------------ library ----------------------------------- */
  const stored = await inAdmin(async (tx) => {
    const out: { id: string }[] = [];
    for (const [i, [title, author, genre]] of BOOKS.entries()) {
      out.push(await createBook(tx, { institutionId: instId, actorUserId: admin.userId, input: { title, author, genre, rating: 3 + (i % 3), coverUrl: "https://placehold.co/400x600/1a2238/e7c9a9?text=" + encodeURIComponent(title.slice(0, 18)), coverColor: ["#1a2238", "#3a1c1c", "#14352a", "#2a1f3d"][i % 4]!, description: `${title} by ${author}.`, totalCopies: 2 + (i % 4), videoUrl: "https://placehold.co/640x360?text=Trailer", summary: `${title} is a popular ${genre.toLowerCase()} title in the school library.` } }));
    }
    return out;
  });
  const borrowers = students.slice(0, 30);
  const loan = async (userId: string, bookId: string, daysAgo: number, returnAfter: number | null) => {
    const at = new Date(now.getTime() - daysAgo * 86400000);
    await withTenant(db, { institutionId: instId, userId: admin.userId }, async (tx) => {
      const rec = await borrowBook(tx, { institutionId: instId, userId, bookId, now: at });
      await tx.update(borrowRecords).set({ borrowDate: at }).where(and(eq(borrowRecords.institutionId, instId), eq(borrowRecords.id, rec.recordId)));
      if (returnAfter !== null) await returnBook(tx, { institutionId: instId, recordId: rec.recordId, actorUserId: admin.userId, timezone: TZ, now: new Date(at.getTime() + returnAfter * 86400000) });
    });
  };
  for (let i = 0; i < 26; i++) await loan(borrowers[i % borrowers.length]!.userId, stored[i % stored.length]!.id, 20 + Math.floor(rand() * 140), 4 + Math.floor(rand() * 10));
  for (let i = 0; i < 4; i++) await loan(borrowers[i + 10]!.userId, stored[(i * 3) % stored.length]!.id, 22 + i * 3, null); // overdue
  for (let i = 0; i < 5; i++) await loan(borrowers[i + 16]!.userId, stored[(i * 2 + 1) % stored.length]!.id, 1 + i, null); // current
  log("library recorded");

  /* ------------------------------------ notices ----------------------------------- */
  await inAdmin(async (tx) => {
    await postAnnouncement(tx, marker, { title: "Term 3 examination timetable", body: "The end-of-term examinations start on Monday. Timetables are on the notice board and on the Timetable page. Bring your own pens and calculators." });
    await postAnnouncement(tx, marker, { title: "Fees reminder", body: "Term 3 fees were due 12 days ago. Please pay at the bursar's office or by EcoCash, and keep your receipt." });
    await postAnnouncement(tx, marker, { classId: classes[0]!.id, title: "Mathematics test on Friday", body: "Chapters 4 to 6. Revise the practice questions from last week." });
  });
  log("notices posted");

  return { institution: inst, credentials };
}
