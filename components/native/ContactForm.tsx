"use client";

import { useState } from "react";

type Status = { state: "idle" | "working" | "sent" | "error"; text: string };

/**
 * The contact form on /contact/: the site's own Worker stores the message in its D1 table
 * (POST /api/_site/contact) and the status line says whether it was stored.
 */
export default function ContactForm({ t }: { t: Record<string, string> }) {
  const [status, setStatus] = useState<Status>({ state: "idle", text: "" });

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setStatus({ state: "working", text: t.contactSending });
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
          name: String(data.get("name") ?? ""),
          topic: String(data.get("topic") ?? ""),
        }),
      });
      if (!response.ok) throw new Error(`http_${response.status}`);
      setStatus({ state: "sent", text: t.contactStored });
      form.reset();
    } catch {
      setStatus({ state: "error", text: t.contactFailed });
    }
  }

  return (
    <form className="ss-form" data-shipsite-contact onSubmit={onSubmit} noValidate={false}>
      <div className="ss-field">
        <label className="ss-field-label" htmlFor="contact-topic">
          {t.contactSubject}
        </label>
        <div className="ss-field-control">
          <select id="contact-topic" name="topic" className="ss-input" defaultValue="A result that looks wrong">
            <option>{t.contactSubjectResult}</option>
            <option>{t.contactSubjectFeature}</option>
            <option>{t.contactSubjectBilling}</option>
            <option>{t.contactSubjectPrivacy}</option>
            <option>{t.contactSubjectOther}</option>
          </select>
        </div>
      </div>
      <div className="ss-field">
        <label className="ss-field-label" htmlFor="contact-email">
          {t.contactEmail}
        </label>
        <div className="ss-field-control">
          <input
            id="contact-email"
            className="ss-input"
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
          />
        </div>
      </div>
      <div className="ss-field">
        <label className="ss-field-label" htmlFor="contact-name">
          {t.contactName}
        </label>
        <div className="ss-field-control">
          <input id="contact-name" className="ss-input" type="text" name="name" autoComplete="name" />
        </div>
      </div>
      <div className="ss-field">
        <label className="ss-field-label" htmlFor="contact-message">
          {t.contactMessage}
        </label>
        <div className="ss-field-control">
          <textarea id="contact-message" className="ss-input ss-textarea" name="message" rows={7} required />
        </div>
      </div>
      <div className="ss-action">
        <button className="ss-primary" type="submit" aria-busy={status.state === "working"}>
          {status.state === "working" ? t.contactSending : t.contactSend}
        </button>
      </div>
      <p className="ss-hint" data-shipsite-status role="status" aria-live="polite">
        {status.text}
      </p>
    </form>
  );
}
