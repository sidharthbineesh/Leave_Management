import logging
import os
import smtplib
from email.message import EmailMessage

logger = logging.getLogger("notice_email")


def send_notice_emails(recipients: list[str], notice: dict) -> None:
    """Send email notifications for Important/Urgent notices without failing requests."""
    unique_recipients = sorted({r.strip().lower() for r in recipients if r and "@" in r})
    if not unique_recipients:
        return

    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_PASSWORD", "").strip()
    smtp_from = os.getenv("SMTP_FROM", smtp_user or "noreply@company.com").strip()
    use_tls = os.getenv("SMTP_USE_TLS", "true").strip().lower() != "false"

    priority = notice.get("priority", "Normal")
    title = notice.get("title", "New Notice")
    category = notice.get("category", "General Announcement")
    created_by = notice.get("createdByName") or notice.get("createdBy", "Management")
    message_body = notice.get("message", "")

    if not smtp_host:
        logger.info(
            "[NOTICE_EMAIL_DRY_RUN] Would send [%s] '%s' to %d recipients",
            priority,
            title,
            len(unique_recipients),
        )
        return

    try:
        msg = EmailMessage()
        msg["Subject"] = f"[{priority.upper()}] {title} ({category})"
        msg["From"] = smtp_from
        msg["To"] = smtp_from
        msg["Bcc"] = ", ".join(unique_recipients)
        msg.set_content(
            f"Priority: {priority}\n"
            f"Category: {category}\n"
            f"Posted by: {created_by}\n\n"
            f"{message_body}\n"
        )

        with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
            if use_tls:
                server.starttls()
            if smtp_user and smtp_password:
                server.login(smtp_user, smtp_password)
            server.send_message(msg)
    except Exception as exc:
        logger.warning("Failed to send notice email for %s: %s", notice.get("noticeId"), exc)
