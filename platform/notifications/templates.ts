import { escapeHtml } from "./email";

const shell = (title: string, body: string) =>
  `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;padding:24px;color:#16191e">
    <h2 style="margin:0 0 16px">${escapeHtml(title)}</h2>${body}
    <p style="margin-top:32px;color:#8d8d8d;font-size:12px">You received this because you have an account on BookWise.</p>
  </div>`;

export const welcomeEmail = (fullName: string, institution: string) => ({
  subject: `Welcome to ${institution}`,
  html: shell(
    `Welcome, ${fullName}`,
    `<p>Your registration at <strong>${escapeHtml(institution)}</strong> has been received. A librarian will verify your ID and approve your account. You can browse the catalogue in the meantime.</p>`,
  ),
});

export const approvalEmail = (fullName: string, institution: string) => ({
  subject: "Your library account is approved",
  html: shell(
    "You're approved",
    `<p>Hello ${escapeHtml(fullName)}, your account at <strong>${escapeHtml(institution)}</strong> is now approved. You can borrow books.</p>`,
  ),
});

export const rejectionEmail = (fullName: string, institution: string) => ({
  subject: "Your library registration could not be approved",
  html: shell(
    "Registration not approved",
    `<p>Hello ${escapeHtml(fullName)}, we could not verify your registration at <strong>${escapeHtml(institution)}</strong>. Please contact the library desk.</p>`,
  ),
});

export const inactiveEmail = (fullName: string) => ({
  subject: "We miss you at the library",
  html: shell("Are you still there?", `<p>Hello ${escapeHtml(fullName)}, there are new books waiting for you.</p>`),
});

export const activeEmail = (fullName: string) => ({
  subject: "Thanks for being an active reader",
  html: shell("Welcome back", `<p>Hello ${escapeHtml(fullName)}, keep reading!</p>`),
});

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="background:#e7c9a5;color:#16191e;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">${escapeHtml(label)}</a></p>
   <p style="font-size:13px;color:#555">If the button does not work, copy this address into your browser:<br>${escapeHtml(href)}</p>`;

export const inviteEmail = (fullName: string, institution: string, link: string) => ({
  subject: `You have been added to ${institution}`,
  html: shell(
    `Welcome, ${fullName}`,
    `<p><strong>${escapeHtml(institution)}</strong> has created an account for you. Choose a password to start using it. This link works once and expires in 7 days.</p>${button(link, "Set your password")}`,
  ),
});

export const addedEmail = (fullName: string, institution: string) => ({
  subject: `You have been added to ${institution}`,
  html: shell(
    `Hello, ${fullName}`,
    `<p>You have been added to <strong>${escapeHtml(institution)}</strong>. Sign in with your existing account and use the institution switcher to open it.</p>`,
  ),
});

export const resetEmail = (link: string) => ({
  subject: "Reset your password",
  html: shell(
    "Reset your password",
    `<p>Someone asked to reset the password for this account. If it was you, use the button below. This link works once and expires in 1 hour.</p>${button(link, "Choose a new password")}<p>If you did not ask for this, you can ignore this message; your password has not changed.</p>`,
  ),
});

export const guardianInviteEmail = (fullName: string | null, institution: string, studentName: string, link: string, newAccount: boolean) => ({
  subject: `${institution}: invitation to follow ${studentName}'s progress`,
  html: shell(
    fullName ? `Hello, ${fullName}` : "Hello",
    `<p><strong>${escapeHtml(institution)}</strong> has invited you to see <strong>${escapeHtml(studentName)}</strong>'s results, attendance, timetable and fees.</p>
     <p>${newAccount ? "Choose a password first; you will then be asked to accept the invitation." : "Sign in with this e-mail address and accept the invitation."} This link works once and expires in 14 days.</p>${button(link, newAccount ? "Set your password and accept" : "Accept the invitation")}
     <p>If you were not expecting this, ignore this message: nothing is shared until you accept.</p>`,
  ),
});

export const noticeEmail = (institution: string, title: string, body: string, audience: string, link: string) => ({
  subject: `${institution}: ${title}`,
  html: shell(
    title,
    `<p style="color:#6b7280;font-size:13px">${escapeHtml(audience)}</p><p style="white-space:pre-wrap">${escapeHtml(body.length > 1500 ? `${body.slice(0, 1500)}…` : body)}</p>${button(link, "Read it on the site")}`,
  ),
});

export const feeReminderEmail = (institution: string, forName: string, lines: { currency: string; amount: string; overdue: string | null }[], link: string, toParent: boolean) => ({
  subject: `${institution}: fees outstanding${toParent ? ` for ${forName}` : ""}`,
  html: shell(
    "Fees outstanding",
    `<p>${toParent ? `This is a reminder that fees are outstanding for <strong>${escapeHtml(forName)}</strong> at` : "This is a reminder that you have fees outstanding at"} <strong>${escapeHtml(institution)}</strong>:</p>
     <ul>${lines.map((l) => `<li><strong>${escapeHtml(l.amount)}</strong>${l.overdue ? ` (of which ${escapeHtml(l.overdue)} is past its due date)` : ""}</li>`).join("")}</ul>
     ${button(link, "See the fee statement")}
     <p>If you have already paid, thank you; it may not have been recorded yet. Please contact the school office with any question.</p>`,
  ),
});
