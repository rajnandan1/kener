import { GetRequiredSecrets, ReplaceAllOccurrences } from "../tool.js";
import Mustache from "mustache";
import { load } from "cheerio/slim";
import { Resend, type CreateEmailOptions } from "resend";
import type { SMTPConfiguration } from "./types.js";
import getSMTPTransport from "./smtps.js";
import { GetSMTPFromENV, GetMailKiteFromENV } from "../controllers/commonController.js";
import { IsEmailSetup, IsResendSetup, IsMailKiteSetup } from "../controllers/emailController.js";
import mdToHTML from "../../marked.js";

const markdownVariables = ["update_text", "maintenance_description", "maintenance_update_text"];

function htmlToText(html: string): string {
  const $ = load(html);
  $("title, style, script").remove();
  $("br, p, div, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote").before("\n").after("\n");
  const lines = $.root().text().split("\n");
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

export default async function send(
  emailBody: string,
  emailSubject: string,
  variables: Record<string, string | number | boolean>,
  to: string[],
  from?: string,
  emailTextBody?: string,
) {
  // Implementation for sending email notification using the provided triggerRecord, variables, and template

  let envSecretsTemplate = GetRequiredSecrets(emailBody + emailSubject + (emailTextBody || ""));

  for (let i = 0; i < envSecretsTemplate.length; i++) {
    const secret = envSecretsTemplate[i];
    if (secret.replace !== undefined) {
      emailBody = ReplaceAllOccurrences(emailBody, secret.find, secret.replace);
      emailSubject = ReplaceAllOccurrences(emailSubject, secret.find, secret.replace);
      if (emailTextBody !== undefined) {
        emailTextBody = ReplaceAllOccurrences(emailTextBody, secret.find, secret.replace);
      }
    }
  }

  // The subject and the text part are not HTML: escaping would break their links and quotes.
  const renderText = (template: string) => Mustache.render(template, variables, {}, { escape: String });
  // update_text is Markdown. The HTML part needs it as HTML, and the text part is readable as it is.
  const htmlVariables = { ...variables };
  for (const name of markdownVariables) {
    if (variables[name] !== undefined) {
      htmlVariables[name] = mdToHTML(String(variables[name]));
    }
  }

  const subject = renderText(emailSubject);
  const htmlBody = Mustache.render(emailBody, htmlVariables);
  const textBody = emailTextBody ? renderText(emailTextBody) : htmlToText(htmlBody);

  try {
    let isEmailSetupDone = IsEmailSetup();
    if (!isEmailSetupDone) {
      throw new Error("Email not configured properly. Please check SMTP, Resend or MailKite configuration.");
    }
    let isResend = IsResendSetup();
    let isMailKite = IsMailKiteSetup();
    let mailKiteData = GetMailKiteFromENV();
    let mySMTPData = GetSMTPFromENV();
    if (isResend) {
      //check if triggerRecord is of type ResendAPIConfiguration
      const resend = new Resend(process.env.RESEND_API_KEY || "");
      const emailBody: CreateEmailOptions = {
        from: from || process.env.RESEND_SENDER_EMAIL || "",
        to: to,
        subject: subject,
        html: htmlBody,
        text: textBody,
      };
      let resp = await resend.emails.send(emailBody);
      if (!!resp.error) {
        throw new Error(`Resend API error: ${resp.error.message}`);
      }
      return resp;
    } else if (mySMTPData) {
      // SMTP Configuration
      const transport = getSMTPTransport(mySMTPData as SMTPConfiguration);
      const mailOptions = {
        from: from || mySMTPData.smtp_sender, // sender address
        to: to, // recipient address(es)
        subject: subject, // email subject
        text: textBody, // plain text body
        html: htmlBody, // HTML body (if any)
      };
      return await transport.sendMail(mailOptions);
    } else if (isMailKite && mailKiteData) {
      const response = await fetch("https://api.mailkite.dev/v1/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mailKiteData.mailkite_api_key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: from || mailKiteData.mailkite_sender_email,
          to: to,
          subject: subject,
          html: htmlBody,
          text: textBody,
        }),
      });
      if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        throw new Error(`MailKite API error: ${response.status}${errorBody ? ` ${errorBody}` : ""}`);
      }
      return await response.json();
    } else {
      throw new Error("No valid email configuration found. Please check your SMTP, Resend or MailKite settings.");
    }
  } catch (error) {
    console.error("Error sending email", error);
    throw error;
  }
}
