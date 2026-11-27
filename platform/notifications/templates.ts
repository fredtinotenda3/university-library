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
