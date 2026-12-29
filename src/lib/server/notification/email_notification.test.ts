import { beforeEach, expect, it, vi } from "vitest";

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("./smtps.js", () => ({ default: () => ({ sendMail }) }));
vi.mock("../controllers/emailController.js", () => ({ IsEmailSetup: () => true, IsResendSetup: () => false }));
vi.mock("../controllers/commonController.js", () => ({ GetSMTPFromENV: () => ({ smtp_sender: "kener@example.com" }) }));

import forgotPassword from "../templates/general/forgot_password_template";
import subscriptionUpdate from "../templates/general/subscription_update_template";
import send from "./email_notification";

interface Template {
  template_subject: string;
  template_html_body: string;
  template_text_body: string;
}

async function mailFor(template: Template, variables: Record<string, string>) {
  const { template_html_body, template_subject, template_text_body } = template;
  await send(template_html_body, template_subject, variables, ["ann@example.com"], undefined, template_text_body);
  return sendMail.mock.calls[0][0] as { subject: string; html: string; text: string };
}

beforeEach(() => {
  sendMail.mockReset();
});

it("sends an update as HTML in the HTML part and as Markdown in the text part", async () => {
  const update_text = "Bob's team is **still working**.\n\n- rack 4\n- [plan](https://example.com/?a=1&b=2)";

  const mail = await mailFor(subscriptionUpdate, { update_subject: "Update: Bob's R&D cluster", update_text });

  expect(mail.html).toContain("<strong>still working</strong>");
  expect(mail.html).toContain("<li>rack 4</li>");
  expect(mail.text).toBe(update_text);
  expect(mail.subject).toBe("Update: Bob's R&D cluster");
});

it("keeps the link in the text part of a password reset", async () => {
  const reset_link = "https://status.example.com/account/forgot?view=confirm_token&token=abc";

  const mail = await mailFor(forgotPassword, { site_name: "Bob's site", reset_link });

  expect(mail.text).toContain(reset_link);
  expect(mail.text).toContain("Bob's site");
});

it.each(["maintenance_description", "maintenance_update_text"])(
  "sends %s as HTML in the HTML part and as Markdown in the text part and the subject",
  async (name) => {
    const markdown = "Bob's **read only** mode\n\n- [plan](https://example.com/?a=1&b=2)";
    const template = {
      template_subject: `{{${name}}}`,
      template_html_body: `<div>{{{${name}}}}</div>`,
      template_text_body: `{{${name}}}`,
    };

    const mail = await mailFor(template, { [name]: markdown });

    expect(mail.html).toContain("<strong>read only</strong>");
    expect(mail.html).toContain('<a href="https://example.com/?a=1&b=2"');
    expect(mail.html).not.toContain("**");
    expect(mail.text).toBe(markdown);
    expect(mail.subject).toBe(markdown);
  },
);

it("renders an empty maintenance_description as nothing", async () => {
  const template = {
    template_subject: "s",
    template_html_body: "<p>{{{maintenance_description}}}</p>",
    template_text_body: "",
  };

  const mail = await mailFor(template, { maintenance_description: "" });

  expect(mail.html).toBe("<p></p>");
});

it("still escapes the other variables in the HTML part", async () => {
  const template = { template_subject: "s", template_html_body: "<p>{{title}}</p>", template_text_body: "{{title}}" };

  const mail = await mailFor(template, { title: "<b>R&D</b>" });

  expect(mail.html).toBe("<p>&lt;b&gt;R&amp;D&lt;&#x2F;b&gt;</p>");
  expect(mail.text).toBe("<b>R&D</b>");
});
